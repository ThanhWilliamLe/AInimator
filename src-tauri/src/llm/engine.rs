use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::Mutex;

use crate::models::*;
use crate::validation::pipeline;
use crate::version::undo::UndoBuffer;

use super::backend::*;
use super::claude_api::ClaudeApiBackend;
use super::cli_backend::CliLlmBackend;
use super::ollama_backend::OllamaBackend;
use super::prompt::{self, PromptContext};
use super::retry;
use super::session_mgr::SessionManager;
use super::token;

// ---------------------------------------------------------------------------
// Engine configuration
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub max_retries: u32,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self { max_retries: 3 }
    }
}

// ---------------------------------------------------------------------------
// Engine events (emitted to frontend via Tauri)
// ---------------------------------------------------------------------------

/// Events the engine wants to emit. The IPC layer translates these to Tauri events.
#[derive(Debug, Clone)]
#[allow(clippy::large_enum_variant)]
pub enum EngineEvent {
    Complete {
        clip_id: ClipId,
        result: AnimationResult,
    },
    Error {
        clip_id: ClipId,
        error: String,
        retries_exhausted: bool,
        attempt: u32,
        max_attempts: u32,
    },
    Retrying {
        clip_id: ClipId,
        attempt: u32,
        max_attempts: u32,
        error_summary: String,
    },
    StreamingChunk {
        clip_id: ClipId,
        partial_text: String,
    },
    CliStatusChanged {
        backend: String,
        status: String,
        message: Option<String>,
    },
}

// ---------------------------------------------------------------------------
// Animation Engine
// ---------------------------------------------------------------------------

/// The top-level orchestrator for LLM-powered animation generation.
///
/// Coordinates: prompt assembly → backend dispatch → validation → retry loop
///              → session persistence → version push → event emission.
pub struct AnimationEngine {
    config: EngineConfig,
    project_path: PathBuf,
    session_mgr: SessionManager,
    /// The currently active backend.
    active_backend: Arc<Mutex<ActiveBackend>>,
}

enum ActiveBackend {
    ClaudeApi(ClaudeApiBackend),
    ClaudeCodeCli(CliLlmBackend),
    GeminiCli(CliLlmBackend),
    Ollama(OllamaBackend),
    LmStudio(OllamaBackend),
}

impl ActiveBackend {
    #[allow(dead_code)]
    fn backend_type(&self) -> BackendType {
        match self {
            ActiveBackend::ClaudeApi(b) => b.backend_type(),
            ActiveBackend::ClaudeCodeCli(b) => b.backend_type(),
            ActiveBackend::GeminiCli(b) => b.backend_type(),
            ActiveBackend::Ollama(b) => b.backend_type(),
            ActiveBackend::LmStudio(b) => b.backend_type(),
        }
    }

    fn estimated_context_limit(&self) -> usize {
        match self {
            ActiveBackend::ClaudeApi(b) => b.estimated_context_limit(),
            ActiveBackend::ClaudeCodeCli(b) => b.estimated_context_limit(),
            ActiveBackend::GeminiCli(b) => b.estimated_context_limit(),
            ActiveBackend::Ollama(b) => b.estimated_context_limit(),
            ActiveBackend::LmStudio(b) => b.estimated_context_limit(),
        }
    }

    async fn send_request(&self, request: LlmRequest) -> Result<LlmRawResponse, LlmBackendError> {
        match self {
            ActiveBackend::ClaudeApi(b) => b.send_request(request).await,
            ActiveBackend::ClaudeCodeCli(b) => b.send_request(request).await,
            ActiveBackend::GeminiCli(b) => b.send_request(request).await,
            ActiveBackend::Ollama(b) => b.send_request(request).await,
            ActiveBackend::LmStudio(b) => b.send_request(request).await,
        }
    }

    /// Send a request with streaming support. For CLI backends, emits each
    /// raw output line via the `on_chunk` callback. For API backends, falls
    /// back to non-streaming (the callback is not invoked).
    async fn send_request_streaming<F>(
        &self,
        request: LlmRequest,
        on_chunk: F,
    ) -> Result<LlmRawResponse, LlmBackendError>
    where
        F: Fn(&str) + Send + 'static,
    {
        match self {
            // CLI backends support line-by-line streaming
            ActiveBackend::ClaudeCodeCli(b) => b.send_request_streaming(request, on_chunk).await,
            ActiveBackend::GeminiCli(b) => b.send_request_streaming(request, on_chunk).await,
            // API backends: fall back to non-streaming
            ActiveBackend::ClaudeApi(b) => b.send_request(request).await,
            ActiveBackend::Ollama(b) => b.send_request(request).await,
            ActiveBackend::LmStudio(b) => b.send_request(request).await,
        }
    }
}

impl AnimationEngine {
    /// Create a new engine with a Claude API backend.
    pub fn with_claude_api(
        project_path: PathBuf,
        api_key: String,
        config: EngineConfig,
    ) -> Self {
        let session_mgr = SessionManager::new(project_path.clone());
        Self {
            config,
            project_path,
            session_mgr,
            active_backend: Arc::new(Mutex::new(ActiveBackend::ClaudeApi(
                ClaudeApiBackend::new(api_key),
            ))),
        }
    }

    /// Create a new engine with a CLI backend.
    ///
    /// Returns an error if `backend_type` is not a CLI type.
    pub fn with_cli_backend(
        project_path: PathBuf,
        cli_backend: CliLlmBackend,
        backend_type: BackendType,
        config: EngineConfig,
    ) -> Result<Self, String> {
        let session_mgr = SessionManager::new(project_path.clone());
        let active = match backend_type {
            BackendType::ClaudeCodeCli => ActiveBackend::ClaudeCodeCli(cli_backend),
            BackendType::GeminiCli => ActiveBackend::GeminiCli(cli_backend),
            _ => {
                return Err(format!("{:?} cannot be used with with_cli_backend", backend_type));
            }
        };
        Ok(Self {
            config,
            project_path,
            session_mgr,
            active_backend: Arc::new(Mutex::new(active)),
        })
    }

    /// Create a new engine with an Ollama or LM Studio backend.
    pub fn with_ollama_backend(
        project_path: PathBuf,
        ollama_backend: OllamaBackend,
        backend_type: BackendType,
        config: EngineConfig,
    ) -> Self {
        let session_mgr = SessionManager::new(project_path.clone());
        let active = match backend_type {
            BackendType::LmStudio => ActiveBackend::LmStudio(ollama_backend),
            _ => ActiveBackend::Ollama(ollama_backend),
        };
        Self {
            config,
            project_path,
            session_mgr,
            active_backend: Arc::new(Mutex::new(active)),
        }
    }

    /// Create a streaming event sink that can be passed to generate/tweak/vary
    /// methods. Returns a (sender, receiver) pair. The sender is passed to engine
    /// methods; the receiver is drained by the IPC layer to emit events to the
    /// frontend in real time.
    pub fn create_streaming_sink() -> (
        tokio::sync::mpsc::UnboundedSender<EngineEvent>,
        tokio::sync::mpsc::UnboundedReceiver<EngineEvent>,
    ) {
        tokio::sync::mpsc::unbounded_channel()
    }

    /// Generate a new animation clip.
    #[allow(clippy::too_many_arguments)]
    pub async fn generate(
        &self,
        request_id: &str,
        clip_id: &str,
        clip_name: &str,
        user_prompt: &str,
        skeleton: &Skeleton,
        style_profile: Option<&StyleProfile>,
        session_history: Option<&SessionHistory>,
        referenced_clip: Option<&AnimationClip>,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        self.generate_streaming(
            request_id, clip_id, clip_name, user_prompt, skeleton,
            style_profile, session_history, referenced_clip, None,
        ).await
    }

    /// Generate a new animation clip with optional streaming event sink.
    #[allow(clippy::too_many_arguments)]
    pub async fn generate_streaming(
        &self,
        request_id: &str,
        clip_id: &str,
        clip_name: &str,
        user_prompt: &str,
        skeleton: &Skeleton,
        style_profile: Option<&StyleProfile>,
        session_history: Option<&SessionHistory>,
        referenced_clip: Option<&AnimationClip>,
        streaming_sink: Option<tokio::sync::mpsc::UnboundedSender<EngineEvent>>,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        let backend = self.active_backend.lock().await;

        let ctx = PromptContext {
            request_type: RequestType::Generate,
            user_message: user_prompt.to_string(),
            skeleton: Some(skeleton.clone()),
            style_profile: style_profile.cloned(),
            current_clip: None,
            referenced_clip: referenced_clip.cloned(),
            session_history: session_history.cloned(),
            analysis_clips: vec![],
            correction: None,
            budget: token::available_prompt_budget(backend.estimated_context_limit()),
        };

        let result = self.execute_with_retry_streaming(
            request_id,
            clip_id,
            clip_name,
            &ctx,
            &skeleton.valid_paths,
            &backend,
            streaming_sink,
        ).await?;

        // Record session turns
        if let Err(e) = self.session_mgr.record_user_turn(clip_id, clip_name, user_prompt) {
            eprintln!("Warning: failed to record user turn for {}: {}", clip_id, e);
        }
        if let Err(e) = self.session_mgr.record_assistant_turn(
            clip_id, clip_name, "generate", &result.clip.id, &result.clip.metadata.description,
        ) {
            eprintln!("Warning: failed to record assistant turn for {}: {}", clip_id, e);
        }

        // Push undo state
        self.push_undo(clip_id, &result.clip, &result.clip.metadata.description);

        Ok(result)
    }

    /// Tweak an existing animation clip.
    #[allow(clippy::too_many_arguments)]
    pub async fn tweak(
        &self,
        request_id: &str,
        clip_id: &str,
        user_prompt: &str,
        current_clip: &AnimationClip,
        skeleton: &Skeleton,
        style_profile: Option<&StyleProfile>,
        session_history: Option<&SessionHistory>,
        referenced_clip: Option<&AnimationClip>,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        self.tweak_streaming(
            request_id, clip_id, user_prompt, current_clip, skeleton,
            style_profile, session_history, referenced_clip, None,
        ).await
    }

    /// Tweak an existing animation clip with optional streaming event sink.
    #[allow(clippy::too_many_arguments)]
    pub async fn tweak_streaming(
        &self,
        request_id: &str,
        clip_id: &str,
        user_prompt: &str,
        current_clip: &AnimationClip,
        skeleton: &Skeleton,
        style_profile: Option<&StyleProfile>,
        session_history: Option<&SessionHistory>,
        referenced_clip: Option<&AnimationClip>,
        streaming_sink: Option<tokio::sync::mpsc::UnboundedSender<EngineEvent>>,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        let backend = self.active_backend.lock().await;

        let ctx = PromptContext {
            request_type: RequestType::Tweak,
            user_message: user_prompt.to_string(),
            skeleton: Some(skeleton.clone()),
            style_profile: style_profile.cloned(),
            current_clip: Some(current_clip.clone()),
            referenced_clip: referenced_clip.cloned(),
            session_history: session_history.cloned(),
            analysis_clips: vec![],
            correction: None,
            budget: token::available_prompt_budget(backend.estimated_context_limit()),
        };

        let result = self.execute_with_retry_streaming(
            request_id,
            clip_id,
            &current_clip.name,
            &ctx,
            &skeleton.valid_paths,
            &backend,
            streaming_sink,
        ).await?;

        if let Err(e) = self.session_mgr.record_user_turn(clip_id, &current_clip.name, user_prompt) {
            eprintln!("Warning: failed to record user turn for {}: {}", clip_id, e);
        }
        if let Err(e) = self.session_mgr.record_assistant_turn(
            clip_id, &current_clip.name, "tweak", &result.clip.id, &result.clip.metadata.description,
        ) {
            eprintln!("Warning: failed to record assistant turn for {}: {}", clip_id, e);
        }

        // Push undo state (for tweak, push the resulting clip)
        if !result.clip.id.is_empty() {
            self.push_undo(clip_id, &result.clip, &result.clip.metadata.description);
        }

        Ok(result)
    }

    /// Generate a variation of an existing clip.
    #[allow(clippy::too_many_arguments)]
    pub async fn vary(
        &self,
        request_id: &str,
        source_clip_id: &str,
        user_prompt: &str,
        new_clip_name: &str,
        source_clip: &AnimationClip,
        skeleton: &Skeleton,
        style_profile: Option<&StyleProfile>,
        session_history: Option<&SessionHistory>,
        referenced_clip: Option<&AnimationClip>,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        let backend = self.active_backend.lock().await;

        let ctx = PromptContext {
            request_type: RequestType::Vary,
            user_message: user_prompt.to_string(),
            skeleton: Some(skeleton.clone()),
            style_profile: style_profile.cloned(),
            current_clip: Some(source_clip.clone()),
            referenced_clip: referenced_clip.cloned(),
            session_history: session_history.cloned(),
            analysis_clips: vec![],
            correction: None,
            budget: token::available_prompt_budget(backend.estimated_context_limit()),
        };

        let result = self.execute_with_retry(
            request_id,
            source_clip_id,
            new_clip_name,
            &ctx,
            &skeleton.valid_paths,
            &backend,
        ).await?;

        if let Err(e) = self.session_mgr.record_user_turn(source_clip_id, &source_clip.name, user_prompt) {
            eprintln!("Warning: failed to record user turn for {}: {}", source_clip_id, e);
        }
        if let Err(e) = self.session_mgr.record_assistant_turn(
            source_clip_id, &source_clip.name, "vary", &result.clip.id, &result.clip.metadata.description,
        ) {
            eprintln!("Warning: failed to record assistant turn for {}: {}", source_clip_id, e);
        }

        // Push undo state for the new variation clip
        self.push_undo(&result.clip.id, &result.clip, &result.clip.metadata.description);

        Ok(result)
    }

    /// Analyze context from reference clips.
    pub async fn analyze_context(
        &self,
        request_id: &str,
        analysis_clips: Vec<AnimationClip>,
        skeleton: &Skeleton,
        correction: Option<&str>,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        let backend = self.active_backend.lock().await;

        let ctx = PromptContext {
            request_type: RequestType::AnalyzeContext,
            user_message: String::new(), // auto-generated
            skeleton: Some(skeleton.clone()),
            style_profile: None,
            current_clip: None,
            referenced_clip: None,
            session_history: None,
            analysis_clips,
            correction: correction.map(|s| s.to_string()),
            budget: token::available_prompt_budget(backend.estimated_context_limit()),
        };

        let is_correction = correction.is_some();

        let mut result = self.execute_with_retry(
            request_id,
            "context",
            "context-analysis",
            &ctx,
            &skeleton.valid_paths,
            &backend,
        ).await?;

        // Set is_correction flag for correction iterations
        result.is_correction = is_correction;

        Ok(result)
    }

    /// Clear session for a clip (kills CLI process + deletes session file).
    pub async fn clear_session(&self, clip_id: &str) -> Result<(), String> {
        // Kill CLI process if any
        let backend = self.active_backend.lock().await;
        match &*backend {
            ActiveBackend::ClaudeApi(b) => {
                b.clear_conversation(clip_id).await;
            }
            ActiveBackend::ClaudeCodeCli(b) => {
                b.kill_process(clip_id).await;
            }
            ActiveBackend::GeminiCli(b) => {
                b.kill_process(clip_id).await;
            }
            ActiveBackend::Ollama(b) => {
                b.clear_conversation(clip_id).await;
            }
            ActiveBackend::LmStudio(b) => {
                b.clear_conversation(clip_id).await;
            }
        }
        drop(backend);

        self.session_mgr.clear_session(clip_id)
    }

    pub fn session_manager(&self) -> &SessionManager {
        &self.session_mgr
    }

    pub fn project_path(&self) -> &PathBuf {
        &self.project_path
    }

    /// Push undo state after a successful generation/tweak/vary.
    fn push_undo(&self, clip_id: &str, clip: &AnimationClip, description: &str) {
        let undo_buffer = UndoBuffer::new(&self.project_path, clip_id);
        if let Err(e) = undo_buffer.push(clip, description) {
            // Non-fatal: log but don't fail the generation
            eprintln!("Warning: failed to push undo state for {}: {}", clip_id, e);
        }
    }

    // -----------------------------------------------------------------------
    // Internal: retry loop
    // -----------------------------------------------------------------------

    async fn execute_with_retry(
        &self,
        request_id: &str,
        clip_id: &str,
        _clip_name: &str,
        ctx: &PromptContext,
        valid_paths: &[String],
        backend: &ActiveBackend,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        self.execute_with_retry_streaming(
            request_id, clip_id, _clip_name, ctx, valid_paths, backend, None,
        ).await
    }

    async fn execute_with_retry_streaming(
        &self,
        request_id: &str,
        clip_id: &str,
        _clip_name: &str,
        ctx: &PromptContext,
        valid_paths: &[String],
        backend: &ActiveBackend,
        streaming_sink: Option<tokio::sync::mpsc::UnboundedSender<EngineEvent>>,
    ) -> Result<AnimationResult, Vec<EngineEvent>> {
        // Build valid clip IDs for patch validation. Include the clip_id we
        // track internally, plus the current clip's own ID if different (the
        // LLM sees the clip's ID via L4 and may reference it in targetClip).
        let mut valid_clip_ids = vec![clip_id.to_string()];
        if let Some(current) = &ctx.current_clip {
            if current.id != clip_id && !current.id.is_empty() {
                valid_clip_ids.push(current.id.clone());
            }
        }
        let max_attempts = self.config.max_retries + 1;
        let mut events = Vec::new();

        // Assemble prompt
        let assembled = prompt::assemble_prompt(ctx).map_err(|e| {
            vec![EngineEvent::Error {
                clip_id: clip_id.to_string(),
                error: e,
                retries_exhausted: true,
                attempt: 0,
                max_attempts,
            }]
        })?;

        let mut current_prompt = assembled.text.clone();
        let system_prompt = assembled.system_prompt.clone();
        let mut current_user_prompt = assembled.user_prompt.clone();

        for attempt in 1..=max_attempts {
            let llm_request = LlmRequest {
                request_id: request_id.to_string(),
                clip_id: clip_id.to_string(),
                request_type: ctx.request_type.clone(),
                prompt: current_prompt.clone(),
                system_prompt: Some(system_prompt.clone()),
                user_prompt: Some(current_user_prompt.clone()),
                is_retry: attempt > 1,
                attempt,
            };

            // Send to backend — use streaming if a sink is provided
            let raw_response = if let Some(ref sink) = streaming_sink {
                let sink_clone = sink.clone();
                let cid = clip_id.to_string();
                match backend.send_request_streaming(llm_request, move |chunk| {
                    let _ = sink_clone.send(EngineEvent::StreamingChunk {
                        clip_id: cid.clone(),
                        partial_text: chunk.to_string(),
                    });
                }).await {
                    Ok(resp) => Ok(resp),
                    Err(e) => Err(e),
                }
            } else {
                backend.send_request(llm_request).await
            };
            let raw_response = match raw_response {
                Ok(resp) => resp,
                Err(e) => {
                    if retry::is_retryable(&e) && attempt < max_attempts {
                        // Rate limit: wait before retrying
                        if let LlmBackendError::RateLimited { retry_after_secs } = &e {
                            let wait = retry::rate_limit_backoff(*retry_after_secs, attempt);
                            tokio::time::sleep(wait).await;
                        }

                        events.push(EngineEvent::Retrying {
                            clip_id: clip_id.to_string(),
                            attempt,
                            max_attempts,
                            error_summary: e.to_string(),
                        });

                        // For crash/timeout, rebuild prompt with recovery context
                        current_prompt = retry::build_recovery_retry_prompt(
                            &assembled.text,
                            &e,
                        );
                        current_user_prompt = retry::build_recovery_retry_prompt(
                            &assembled.user_prompt,
                            &e,
                        );
                        continue;
                    }

                    events.push(EngineEvent::Error {
                        clip_id: clip_id.to_string(),
                        error: e.to_string(),
                        retries_exhausted: attempt >= max_attempts,
                        attempt,
                        max_attempts,
                    });
                    return Err(events);
                }
            };

            // Validate the response
            let validation_result = self.validate_response(
                &raw_response.text,
                &ctx.request_type,
                clip_id,
                valid_paths,
                &valid_clip_ids,
            );

            match validation_result {
                Ok(result) => return Ok(result),
                Err(validation_errors) => {
                    if attempt < max_attempts {
                        events.push(EngineEvent::Retrying {
                            clip_id: clip_id.to_string(),
                            attempt,
                            max_attempts,
                            error_summary: format!(
                                "Validation failed: {}",
                                validation_errors.iter().map(|e| e.to_string()).collect::<Vec<_>>().join("; ")
                            ),
                        });

                        current_prompt = retry::build_validation_retry_prompt(
                            &assembled.text,
                            &validation_errors,
                            attempt,
                            max_attempts,
                        );
                        current_user_prompt = retry::build_validation_retry_prompt(
                            &assembled.user_prompt,
                            &validation_errors,
                            attempt,
                            max_attempts,
                        );
                        continue;
                    }

                    let error_msg = validation_errors
                        .iter()
                        .map(|e| e.to_string())
                        .collect::<Vec<_>>()
                        .join("; ");

                    events.push(EngineEvent::Error {
                        clip_id: clip_id.to_string(),
                        error: format!("Validation failed after {} attempts: {}", max_attempts, error_msg),
                        retries_exhausted: true,
                        attempt,
                        max_attempts,
                    });
                    return Err(events);
                }
            }
        }

        // Should not reach here
        Err(events)
    }

    fn validate_response(
        &self,
        raw_text: &str,
        request_type: &RequestType,
        clip_id: &str,
        valid_paths: &[String],
        valid_clip_ids: &[String],
    ) -> Result<AnimationResult, Vec<pipeline::ValidationError>> {
        // First, parse JSON to determine schema
        let json_value = pipeline::parse_json_from_response(raw_text).map_err(|e| vec![e])?;

        let schema = json_value
            .get("schema")
            .and_then(|s| s.as_str())
            .unwrap_or("");

        match schema {
            "ai-animator-clip-v1" => {
                let clip = pipeline::validate_clip(raw_text, valid_paths)?;
                Ok(AnimationResult {
                    request_id: String::new(), // filled by caller
                    schema: "ai-animator-clip-v1".to_string(),
                    clip,
                    patch: None,
                    style_profile: None,
                    is_new_clip: matches!(request_type, RequestType::Generate | RequestType::Vary),
                    is_correction: false,
                })
            }
            "ai-animator-patch-v1" => {
                let patch = pipeline::validate_patch(raw_text, valid_paths, valid_clip_ids)?;

                // For patch responses, we return the patch data.
                // The IPC layer will merge it with the existing clip.
                // For now, create a placeholder clip — the IPC command handler
                // does the actual merge.
                //
                // NOTE: `validate_patch_duration` is not called here because
                // `validate_response` does not have access to the target clip's
                // duration. Duration-based validation should be performed by
                // the merge layer (JS `mergePatch`) which has the target clip.
                Ok(AnimationResult {
                    request_id: String::new(),
                    schema: "ai-animator-patch-v1".to_string(),
                    clip: AnimationClip {
                        schema: "ai-animator-clip-v1".to_string(),
                        id: clip_id.to_string(),
                        name: String::new(),
                        duration: 0.0,
                        fps: 30,
                        is_loop: false,
                        rotation_order: "ZXY".to_string(),
                        curves: vec![],
                        events: vec![],
                        _passthrough: None,
                        metadata: patch.metadata.clone(),
                    },
                    patch: Some(patch),
                    style_profile: None,
                    is_new_clip: false,
                    is_correction: false,
                })
            }
            "ai-animator-style-v1" => {
                // Parse style profile
                let profile: StyleProfile = serde_json::from_value(json_value.clone())
                    .map_err(|e| vec![pipeline::ValidationError {
                        step: 2,
                        message: format!("Style profile parse error: {}", e),
                    }])?;

                // Validate required fields
                let mut errors = Vec::new();
                if profile.summary.trim().is_empty() {
                    errors.push(pipeline::ValidationError {
                        step: 2,
                        message: "Style profile 'summary' must not be empty.".to_string(),
                    });
                }
                if profile.tags.is_empty() {
                    errors.push(pipeline::ValidationError {
                        step: 2,
                        message: "Style profile 'tags' must contain at least one tag.".to_string(),
                    });
                }
                if profile.tags.len() > 20 {
                    errors.push(pipeline::ValidationError {
                        step: 2,
                        message: format!("Style profile has {} tags (max 20).", profile.tags.len()),
                    });
                }
                if profile.summary.len() > 2000 {
                    errors.push(pipeline::ValidationError {
                        step: 2,
                        message: format!("Style profile summary is {} chars (max 2000).", profile.summary.len()),
                    });
                }
                if !errors.is_empty() {
                    return Err(errors);
                }

                Ok(AnimationResult {
                    request_id: String::new(),
                    schema: "ai-animator-style-v1".to_string(),
                    clip: AnimationClip {
                        schema: "ai-animator-clip-v1".to_string(),
                        id: String::new(),
                        name: String::new(),
                        duration: 0.0,
                        fps: 30,
                        is_loop: false,
                        rotation_order: "ZXY".to_string(),
                        curves: vec![],
                        events: vec![],
                        _passthrough: None,
                        metadata: ClipMetadata {
                            description: String::new(),
                            created_by: CreatedBy::Generate,
                            source_prompt: None,
                            parent_clip: None,
                            created_at: String::new(),
                            backend: None,
                        },
                    },
                    patch: None,
                    style_profile: Some(profile),
                    is_new_clip: false,
                    is_correction: false,
                })
            }
            _ => {
                Err(vec![pipeline::ValidationError {
                    step: 2,
                    message: format!(
                        "Unknown schema '{}'. Expected 'ai-animator-clip-v1', 'ai-animator-patch-v1', or 'ai-animator-style-v1'.",
                        schema
                    ),
                }])
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_valid_clip_json() -> String {
        serde_json::json!({
            "schema": "ai-animator-clip-v1",
            "id": "c_test1",
            "name": "test-walk",
            "duration": 1.0,
            "fps": 30,
            "loop": false,
            "rotationOrder": "ZXY",
            "curves": [{
                "bonePath": "Hips",
                "property": "position",
                "axis": "y",
                "keyframes": [
                    { "t": 0.0, "v": 0.95, "ti": 0.0, "to": 0.0 },
                    { "t": 1.0, "v": 0.95, "ti": 0.0, "to": 0.0 }
                ]
            }],
            "events": [],
            "metadata": {
                "description": "Test walk",
                "createdBy": "generate",
                "createdAt": "2026-03-21T10:00:00Z"
            }
        }).to_string()
    }

    #[test]
    fn test_validate_response_valid_clip() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let valid_paths = vec!["Hips".to_string()];
        let valid_clip_ids = vec!["c_test1".to_string()];
        let result = engine.validate_response(
            &sample_valid_clip_json(),
            &RequestType::Generate,
            "c_test1",
            &valid_paths,
            &valid_clip_ids,
        );
        assert!(result.is_ok());
        let anim_result = result.unwrap();
        assert_eq!(anim_result.schema, "ai-animator-clip-v1");
        assert!(anim_result.is_new_clip);
        assert!(anim_result.patch.is_none());
    }

    #[test]
    fn test_validate_response_valid_patch() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let patch_json = serde_json::json!({
            "schema": "ai-animator-patch-v1",
            "targetClip": "c_test1",
            "curves": [{
                "bonePath": "Hips",
                "property": "position",
                "axis": "y",
                "keyframes": [
                    { "t": 0.0, "v": 1.0, "ti": 0.0, "to": 0.0 }
                ]
            }],
            "metadata": {
                "description": "Raised hips",
                "createdBy": "tweak",
                "createdAt": "2026-03-21T10:00:00Z"
            }
        }).to_string();

        let valid_paths = vec!["Hips".to_string()];
        let valid_clip_ids = vec!["c_test1".to_string()];
        let result = engine.validate_response(
            &patch_json,
            &RequestType::Tweak,
            "c_test1",
            &valid_paths,
            &valid_clip_ids,
        );
        assert!(result.is_ok());
        let anim_result = result.unwrap();
        assert_eq!(anim_result.schema, "ai-animator-patch-v1");
        assert!(!anim_result.is_new_clip);
        assert!(anim_result.patch.is_some());
    }

    #[test]
    fn test_validate_response_unknown_schema() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let json = r#"{"schema": "unknown-v99"}"#;
        let result = engine.validate_response(json, &RequestType::Generate, "c_test1", &[], &[]);
        assert!(result.is_err());
        let errors = result.unwrap_err();
        assert!(errors[0].message.contains("Unknown schema"));
    }

    #[test]
    fn test_validate_response_invalid_json() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let result = engine.validate_response("not json", &RequestType::Generate, "c_test1", &[], &[]);
        assert!(result.is_err());
    }

    #[test]
    fn test_validate_response_style_v1() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let style_json = serde_json::json!({
            "schema": "ai-animator-style-v1",
            "version": 1,
            "summary": "Fast transitions",
            "tags": ["snappy"],
            "metrics": {"speed": "fast"},
            "referenceClips": [],
            "analyzedAt": "2026-03-21T10:00:00Z"
        }).to_string();

        let result = engine.validate_response(
            &style_json,
            &RequestType::AnalyzeContext,
            "context",
            &[],
            &[],
        );
        assert!(result.is_ok());
        let anim_result = result.unwrap();
        assert!(anim_result.style_profile.is_some());
        assert_eq!(anim_result.style_profile.unwrap().summary, "Fast transitions");
    }

    #[test]
    fn test_validate_style_v1_empty_summary_rejected() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let style_json = serde_json::json!({
            "schema": "ai-animator-style-v1",
            "version": 1,
            "summary": "",
            "tags": ["snappy"],
            "metrics": {"speed": "fast"},
            "referenceClips": [],
            "analyzedAt": "2026-03-21T10:00:00Z"
        }).to_string();

        let result = engine.validate_response(
            &style_json,
            &RequestType::AnalyzeContext,
            "context",
            &[],
            &[],
        );
        assert!(result.is_err());
        let errors = result.unwrap_err();
        assert!(errors.iter().any(|e| e.message.contains("summary")));
    }

    #[test]
    fn test_validate_style_v1_empty_tags_rejected() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let style_json = serde_json::json!({
            "schema": "ai-animator-style-v1",
            "version": 1,
            "summary": "Fast transitions",
            "tags": [],
            "metrics": {"speed": "fast"},
            "referenceClips": [],
            "analyzedAt": "2026-03-21T10:00:00Z"
        }).to_string();

        let result = engine.validate_response(
            &style_json,
            &RequestType::AnalyzeContext,
            "context",
            &[],
            &[],
        );
        assert!(result.is_err());
        let errors = result.unwrap_err();
        assert!(errors.iter().any(|e| e.message.contains("tags")));
    }

    #[test]
    fn test_validate_style_v1_too_many_tags_rejected() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let tags: Vec<String> = (0..21).map(|i| format!("tag{}", i)).collect();
        let style_json = serde_json::json!({
            "schema": "ai-animator-style-v1",
            "version": 1,
            "summary": "Fast transitions",
            "tags": tags,
            "metrics": {"speed": "fast"},
            "referenceClips": [],
            "analyzedAt": "2026-03-21T10:00:00Z"
        }).to_string();

        let result = engine.validate_response(
            &style_json,
            &RequestType::AnalyzeContext,
            "context",
            &[],
            &[],
        );
        assert!(result.is_err());
        let errors = result.unwrap_err();
        assert!(errors.iter().any(|e| e.message.contains("21 tags")));
    }

    #[test]
    fn test_validate_style_v1_long_summary_rejected() {
        let dir = tempfile::tempdir().unwrap();
        crate::project::io::create_project(dir.path(), "Test").unwrap();
        let engine = AnimationEngine::with_claude_api(
            dir.path().to_path_buf(),
            "test-key".to_string(),
            EngineConfig::default(),
        );

        let long_summary = "x".repeat(2001);
        let style_json = serde_json::json!({
            "schema": "ai-animator-style-v1",
            "version": 1,
            "summary": long_summary,
            "tags": ["snappy"],
            "metrics": {"speed": "fast"},
            "referenceClips": [],
            "analyzedAt": "2026-03-21T10:00:00Z"
        }).to_string();

        let result = engine.validate_response(
            &style_json,
            &RequestType::AnalyzeContext,
            "context",
            &[],
            &[],
        );
        assert!(result.is_err());
        let errors = result.unwrap_err();
        assert!(errors.iter().any(|e| e.message.contains("2001 chars")));
    }
}
