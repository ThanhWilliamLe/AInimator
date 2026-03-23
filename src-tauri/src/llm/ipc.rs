use std::sync::Arc;
use tokio::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::models::*;

use super::backend::*;
use super::engine::{AnimationEngine, EngineEvent};

// ---------------------------------------------------------------------------
// Shared engine state (managed by Tauri)
// ---------------------------------------------------------------------------

/// Shared engine state managed by Tauri.
///
/// The engine is wrapped in `Arc` so IPC handlers can clone the Arc quickly
/// and release the Mutex, allowing concurrent LLM requests across clips.
pub struct EngineState {
    pub engine: Arc<Mutex<Option<Arc<AnimationEngine>>>>,
}

impl Default for EngineState {
    fn default() -> Self {
        Self {
            engine: Arc::new(Mutex::new(None)),
        }
    }
}

impl EngineState {
    pub fn new() -> Self {
        Self::default()
    }
}

// ---------------------------------------------------------------------------
// IPC Command payloads
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratePayload {
    pub clip_id: String,
    pub clip_name: String,
    pub prompt: String,
    pub skeleton_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TweakPayload {
    pub clip_id: String,
    pub prompt: String,
    pub current_clip_data: AnimationClip,
    pub referenced_clip_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaryPayload {
    pub source_clip_id: String,
    pub prompt: String,
    pub new_clip_name: String,
    pub referenced_clip_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeContextPayload {
    pub clip_ids: Vec<String>,
    pub correction: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearSessionPayload {
    pub clip_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportClipsPayload {
    pub clip_ids: Vec<String>,
    pub target_dir: String,
    pub format: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateContextRefsPayload {
    pub clip_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmContextPayload {
    pub style_profile: StyleProfile,
    pub reference_clip_ids: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestIdResponse {
    pub request_id: String,
}

// ---------------------------------------------------------------------------
// IPC Event payloads (Rust → JS)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmCompletePayload {
    pub clip_id: String,
    pub result: AnimationResult,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmErrorPayload {
    pub clip_id: String,
    pub error: String,
    pub retries_exhausted: bool,
    pub attempt: u32,
    pub max_attempts: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmRetryingPayload {
    pub clip_id: String,
    pub attempt: u32,
    pub max_attempts: u32,
    pub error_summary: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamingChunkPayload {
    pub clip_id: String,
    pub partial_text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliStatusPayload {
    pub backend: String,
    pub status: String,
    pub message: Option<String>,
}

// ---------------------------------------------------------------------------
// Event emission helper
// ---------------------------------------------------------------------------

fn emit_engine_events(app: &AppHandle, events: &[EngineEvent]) {
    for event in events {
        match event {
            EngineEvent::Complete { clip_id, result } => {
                let _ = app.emit("llm:complete", LlmCompletePayload {
                    clip_id: clip_id.clone(),
                    result: result.clone(),
                });
            }
            EngineEvent::Error {
                clip_id,
                error,
                retries_exhausted,
                attempt,
                max_attempts,
            } => {
                let _ = app.emit("llm:error", LlmErrorPayload {
                    clip_id: clip_id.clone(),
                    error: error.clone(),
                    retries_exhausted: *retries_exhausted,
                    attempt: *attempt,
                    max_attempts: *max_attempts,
                });
            }
            EngineEvent::Retrying {
                clip_id,
                attempt,
                max_attempts,
                error_summary,
            } => {
                let _ = app.emit("llm:retrying", LlmRetryingPayload {
                    clip_id: clip_id.clone(),
                    attempt: *attempt,
                    max_attempts: *max_attempts,
                    error_summary: error_summary.clone(),
                });
            }
            EngineEvent::StreamingChunk {
                clip_id,
                partial_text,
            } => {
                let _ = app.emit("llm:streaming-chunk", StreamingChunkPayload {
                    clip_id: clip_id.clone(),
                    partial_text: partial_text.clone(),
                });
            }
            EngineEvent::CliStatusChanged {
                backend,
                status,
                message,
            } => {
                let _ = app.emit("cli:status-changed", CliStatusPayload {
                    backend: backend.clone(),
                    status: status.clone(),
                    message: message.clone(),
                });
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Helper: extract engine Arc (brief lock, then release)
// ---------------------------------------------------------------------------

fn emit_not_initialized(app: &AppHandle, clip_id: &str) {
    let _ = app.emit("llm:error", LlmErrorPayload {
        clip_id: clip_id.to_string(),
        error: "Engine not initialized. Open a project first.".to_string(),
        retries_exhausted: true,
        attempt: 0,
        max_attempts: 0,
    });
}

fn emit_no_skeleton(app: &AppHandle, clip_id: &str) {
    let _ = app.emit("llm:error", LlmErrorPayload {
        clip_id: clip_id.to_string(),
        error: "No skeleton imported. Import a model first.".to_string(),
        retries_exhausted: true,
        attempt: 0,
        max_attempts: 0,
    });
}

/// Acquire the engine Arc briefly and release the mutex immediately.
/// This allows concurrent LLM requests across different clips.
async fn get_engine(state: &EngineState) -> Option<Arc<AnimationEngine>> {
    let guard = state.engine.lock().await;
    guard.clone()
    // Mutex released here when guard is dropped
}

// ---------------------------------------------------------------------------
// Tauri Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn generate_animation(
    app: AppHandle,
    state: State<'_, EngineState>,
    payload: GeneratePayload,
) -> Result<RequestIdResponse, String> {
    let request_id = generate_request_id();

    // Clone Arc quickly, releasing the mutex
    let engine = match get_engine(&state).await {
        Some(e) => e,
        None => {
            emit_not_initialized(&app, &payload.clip_id);
            return Ok(RequestIdResponse { request_id });
        }
    };

    let app_clone = app.clone();
    let req_id = request_id.clone();

    // Spawn async task — returns requestId immediately
    tokio::spawn(async move {
        let skeleton = match load_skeleton(engine.project_path()) {
            Some(s) => s,
            None => { emit_no_skeleton(&app_clone, &payload.clip_id); return; }
        };

        let style_profile = load_style_profile(engine.project_path());
        let session_history = engine.session_manager().load_session(&payload.clip_id, &payload.clip_name);
        let session_ref = if session_history.turns.is_empty() { None } else { Some(&session_history) };

        // Create streaming sink to emit partial output to the frontend
        let (tx, mut rx) = AnimationEngine::create_streaming_sink();
        let stream_app = app_clone.clone();
        tokio::spawn(async move {
            while let Some(event) = rx.recv().await {
                emit_engine_events(&stream_app, &[event]);
            }
        });

        match engine.generate_streaming(
            &req_id,
            &payload.clip_id,
            &payload.clip_name,
            &payload.prompt,
            &skeleton,
            style_profile.as_ref(),
            session_ref,
            None,
            Some(tx),
        ).await {
            Ok(mut result) => {
                result.request_id = req_id;
                let _ = app_clone.emit("llm:complete", LlmCompletePayload {
                    clip_id: payload.clip_id,
                    result,
                });
            }
            Err(events) => {
                emit_engine_events(&app_clone, &events);
            }
        }
    });

    Ok(RequestIdResponse { request_id })
}

#[tauri::command]
pub async fn tweak_animation(
    app: AppHandle,
    state: State<'_, EngineState>,
    payload: TweakPayload,
) -> Result<RequestIdResponse, String> {
    let request_id = generate_request_id();
    let engine = match get_engine(&state).await {
        Some(e) => e,
        None => { emit_not_initialized(&app, &payload.clip_id); return Ok(RequestIdResponse { request_id }); }
    };
    let app_clone = app.clone();
    let req_id = request_id.clone();

    tokio::spawn(async move {
        let skeleton = match load_skeleton(engine.project_path()) {
            Some(s) => s,
            None => { emit_no_skeleton(&app_clone, &payload.clip_id); return; }
        };

        let style_profile = load_style_profile(engine.project_path());
        let session_history = engine.session_manager().load_session(&payload.clip_id, &payload.current_clip_data.name);
        let session_ref = if session_history.turns.is_empty() { None } else { Some(&session_history) };

        // Resolve referenced clip if provided
        let referenced_clip = payload.referenced_clip_id
            .as_deref()
            .and_then(|id| load_clip(engine.project_path(), id));

        // Create streaming sink to emit partial output to the frontend
        let (tx, mut rx) = AnimationEngine::create_streaming_sink();
        let stream_app = app_clone.clone();
        tokio::spawn(async move {
            while let Some(event) = rx.recv().await {
                emit_engine_events(&stream_app, &[event]);
            }
        });

        match engine.tweak_streaming(
            &req_id, &payload.clip_id, &payload.prompt, &payload.current_clip_data,
            &skeleton, style_profile.as_ref(), session_ref, referenced_clip.as_ref(),
            Some(tx),
        ).await {
            Ok(mut result) => {
                result.request_id = req_id;
                let _ = app_clone.emit("llm:complete", LlmCompletePayload { clip_id: payload.clip_id, result });
            }
            Err(events) => { emit_engine_events(&app_clone, &events); }
        }
    });
    Ok(RequestIdResponse { request_id })
}

#[tauri::command]
pub async fn vary_animation(
    app: AppHandle,
    state: State<'_, EngineState>,
    payload: VaryPayload,
) -> Result<RequestIdResponse, String> {
    let request_id = generate_request_id();
    let engine = match get_engine(&state).await {
        Some(e) => e,
        None => { emit_not_initialized(&app, &payload.source_clip_id); return Ok(RequestIdResponse { request_id }); }
    };
    let app_clone = app.clone();
    let req_id = request_id.clone();

    tokio::spawn(async move {
        let skeleton = match load_skeleton(engine.project_path()) {
            Some(s) => s,
            None => { emit_no_skeleton(&app_clone, &payload.source_clip_id); return; }
        };
        let source_clip = match load_clip(engine.project_path(), &payload.source_clip_id) {
            Some(c) => c,
            None => {
                let _ = app_clone.emit("llm:error", LlmErrorPayload {
                    clip_id: payload.source_clip_id.clone(),
                    error: format!("Source clip '{}' not found.", payload.source_clip_id),
                    retries_exhausted: true, attempt: 0, max_attempts: 0,
                });
                return;
            }
        };

        let style_profile = load_style_profile(engine.project_path());
        let session = engine.session_manager().load_session(&payload.source_clip_id, &source_clip.name);
        let session_ref = if session.turns.is_empty() { None } else { Some(&session) };

        // Resolve referenced clip if provided
        let referenced_clip = payload.referenced_clip_id
            .as_deref()
            .and_then(|id| load_clip(engine.project_path(), id));

        match engine.vary(
            &req_id, &payload.source_clip_id, &payload.prompt, &payload.new_clip_name,
            &source_clip, &skeleton, style_profile.as_ref(), session_ref, referenced_clip.as_ref(),
        ).await {
            Ok(mut result) => {
                result.request_id = req_id;
                let _ = app_clone.emit("llm:complete", LlmCompletePayload { clip_id: payload.source_clip_id, result });
            }
            Err(events) => { emit_engine_events(&app_clone, &events); }
        }
    });
    Ok(RequestIdResponse { request_id })
}

#[tauri::command]
pub async fn analyze_context(
    app: AppHandle,
    state: State<'_, EngineState>,
    payload: AnalyzeContextPayload,
) -> Result<RequestIdResponse, String> {
    let request_id = generate_request_id();
    if payload.clip_ids.len() > 5 {
        return Err("Maximum 5 reference clips for context analysis.".to_string());
    }
    let engine = match get_engine(&state).await {
        Some(e) => e,
        None => { emit_not_initialized(&app, "context"); return Ok(RequestIdResponse { request_id }); }
    };
    let app_clone = app.clone();
    let req_id = request_id.clone();

    tokio::spawn(async move {
        let skeleton = match load_skeleton(engine.project_path()) {
            Some(s) => s,
            None => { emit_no_skeleton(&app_clone, "context"); return; }
        };
        let mut clips = Vec::new();
        for clip_id in &payload.clip_ids {
            if let Some(clip) = load_clip(engine.project_path(), clip_id) {
                clips.push(clip);
            }
        }
        match engine.analyze_context(&req_id, clips, &skeleton, payload.correction.as_deref()).await {
            Ok(mut result) => {
                result.request_id = req_id;
                let _ = app_clone.emit("llm:complete", LlmCompletePayload { clip_id: "context".to_string(), result });
            }
            Err(events) => { emit_engine_events(&app_clone, &events); }
        }
    });
    Ok(RequestIdResponse { request_id })
}

#[tauri::command]
pub async fn clear_session(
    state: State<'_, EngineState>,
    payload: ClearSessionPayload,
) -> Result<serde_json::Value, String> {
    if let Some(engine) = get_engine(&state).await {
        engine.clear_session(&payload.clip_id).await?;
    }
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn update_context_references(
    state: State<'_, EngineState>,
    payload: UpdateContextRefsPayload,
) -> Result<serde_json::Value, String> {
    if payload.clip_ids.len() > 5 {
        return Err("Maximum 5 reference clips for context analysis.".to_string());
    }
    let engine = match get_engine(&state).await {
        Some(e) => e,
        None => return Err("Engine not initialized. Open a project first.".to_string()),
    };
    let refs = ContextReferences {
        clips: payload.clip_ids,
        updated_at: chrono::Utc::now().to_rfc3339(),
    };
    save_context_references(engine.project_path(), &refs)?;
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn confirm_context(
    state: State<'_, EngineState>,
    payload: ConfirmContextPayload,
) -> Result<serde_json::Value, String> {
    let engine = match get_engine(&state).await {
        Some(e) => e,
        None => return Err("Engine not initialized. Open a project first.".to_string()),
    };
    save_style_profile_to_disk(engine.project_path(), &payload.style_profile)?;
    let refs = ContextReferences {
        clips: payload.reference_clip_ids,
        updated_at: chrono::Utc::now().to_rfc3339(),
    };
    save_context_references(engine.project_path(), &refs)?;
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn export_clips(
    state: State<'_, EngineState>,
    payload: ExportClipsPayload,
) -> Result<serde_json::Value, String> {
    if payload.format != "anim" {
        return Err(format!("Unsupported export format '{}'. Only 'anim' is supported.", payload.format));
    }
    if payload.clip_ids.is_empty() {
        return Err("No clips specified for export.".to_string());
    }
    let engine = match get_engine(&state).await {
        Some(e) => e,
        None => return Err("Engine not initialized. Open a project first.".to_string()),
    };

    // Load all requested clips
    let mut clips = Vec::new();
    for clip_id in &payload.clip_ids {
        match load_clip(engine.project_path(), clip_id) {
            Some(clip) => clips.push(clip),
            None => return Err(format!("Clip '{}' not found.", clip_id)),
        }
    }

    // Use provided target dir, or fall back to project's exports/ subdirectory
    let target_dir = if payload.target_dir.is_empty() {
        engine.project_path().join("exports")
    } else {
        std::path::PathBuf::from(&payload.target_dir)
    };
    let exported_paths = crate::export::pipeline::export_clips_to_dir(&clips, &target_dir)?;

    Ok(serde_json::json!({ "exportedPaths": exported_paths }))
}

// ---------------------------------------------------------------------------
// Helpers: load project data
// ---------------------------------------------------------------------------

fn load_skeleton(project_path: &std::path::Path) -> Option<Skeleton> {
    let path = project_path.join("model").join("skeleton.json");
    if !path.exists() {
        return None;
    }
    let data = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str(&data).ok()
}

fn load_style_profile(project_path: &std::path::Path) -> Option<StyleProfile> {
    let path = project_path.join("context").join("style-profile.json");
    if !path.exists() {
        return None;
    }
    let data = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str(&data).ok()
}

fn load_clip(project_path: &std::path::Path, clip_id: &str) -> Option<AnimationClip> {
    let path = project_path.join("clips").join(format!("{}.json", clip_id));
    if !path.exists() {
        return None;
    }
    let data = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str(&data).ok()
}

fn save_style_profile_to_disk(
    project_path: &std::path::Path,
    profile: &StyleProfile,
) -> Result<(), String> {
    let context_dir = project_path.join("context");
    std::fs::create_dir_all(&context_dir)
        .map_err(|e| format!("Failed to create context dir: {}", e))?;
    let path = context_dir.join("style-profile.json");
    let tmp_path = context_dir.join("style-profile.json.tmp");
    let json = serde_json::to_string_pretty(profile)
        .map_err(|e| format!("Failed to serialize style profile: {}", e))?;
    std::fs::write(&tmp_path, &json)
        .map_err(|e| format!("Failed to write style profile tmp: {}", e))?;
    std::fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Failed to rename style profile: {}", e))?;
    Ok(())
}

fn save_context_references(
    project_path: &std::path::Path,
    refs: &ContextReferences,
) -> Result<(), String> {
    let context_dir = project_path.join("context");
    std::fs::create_dir_all(&context_dir)
        .map_err(|e| format!("Failed to create context dir: {}", e))?;
    let path = context_dir.join("references.json");
    let tmp_path = context_dir.join("references.json.tmp");
    let json = serde_json::to_string_pretty(refs)
        .map_err(|e| format!("Failed to serialize context refs: {}", e))?;
    std::fs::write(&tmp_path, &json)
        .map_err(|e| format!("Failed to write context refs tmp: {}", e))?;
    std::fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Failed to rename context refs: {}", e))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn test_save_style_profile_to_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let project_path = tmp.path().join("test_project");
        crate::project::io::create_project(&project_path, "test_project").unwrap();

        let profile = StyleProfile {
            version: 1,
            summary: "Test".to_string(),
            tags: vec!["tag1".into()],
            metrics: HashMap::new(),
            reference_clips: vec![],
            analyzed_at: "2026-03-21T10:00:00Z".to_string(),
        };

        save_style_profile_to_disk(&project_path, &profile).unwrap();

        let saved_path = project_path.join("context").join("style-profile.json");
        assert!(saved_path.exists(), "style-profile.json should exist");

        let data = std::fs::read_to_string(&saved_path).unwrap();
        let loaded: StyleProfile = serde_json::from_str(&data).unwrap();
        assert_eq!(loaded, profile);
    }

    #[test]
    fn test_save_context_references() {
        let tmp = tempfile::tempdir().unwrap();
        let project_path = tmp.path().join("test_project");
        crate::project::io::create_project(&project_path, "test_project").unwrap();

        let refs = ContextReferences {
            clips: vec!["c_test1".into()],
            updated_at: "2026-03-21T10:00:00Z".to_string(),
        };

        save_context_references(&project_path, &refs).unwrap();

        let saved_path = project_path.join("context").join("references.json");
        assert!(saved_path.exists(), "references.json should exist");

        let data = std::fs::read_to_string(&saved_path).unwrap();
        let loaded: ContextReferences = serde_json::from_str(&data).unwrap();
        assert_eq!(loaded, refs);
    }

    #[test]
    fn test_save_style_profile_atomic() {
        let tmp = tempfile::tempdir().unwrap();
        let project_path = tmp.path().join("test_project");
        crate::project::io::create_project(&project_path, "test_project").unwrap();

        let profile = StyleProfile {
            version: 1,
            summary: "Test".to_string(),
            tags: vec!["tag1".into()],
            metrics: HashMap::new(),
            reference_clips: vec![],
            analyzed_at: "2026-03-21T10:00:00Z".to_string(),
        };

        save_style_profile_to_disk(&project_path, &profile).unwrap();

        let tmp_file = project_path.join("context").join("style-profile.json.tmp");
        assert!(!tmp_file.exists(), "Temporary file should not remain after save");
    }

    #[test]
    fn test_save_context_references_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        let project_path = tmp.path().join("test_project");
        crate::project::io::create_project(&project_path, "test_project").unwrap();

        let refs_v1 = ContextReferences {
            clips: vec!["c_test1".into()],
            updated_at: "2026-03-21T10:00:00Z".to_string(),
        };
        save_context_references(&project_path, &refs_v1).unwrap();

        let refs_v2 = ContextReferences {
            clips: vec!["c_test1".into(), "c_test2".into()],
            updated_at: "2026-03-21T11:00:00Z".to_string(),
        };
        save_context_references(&project_path, &refs_v2).unwrap();

        let saved_path = project_path.join("context").join("references.json");
        let data = std::fs::read_to_string(&saved_path).unwrap();
        let loaded: ContextReferences = serde_json::from_str(&data).unwrap();
        assert_eq!(loaded, refs_v2, "Second save should overwrite the first");
    }
}
