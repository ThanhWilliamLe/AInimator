use serde::{Deserialize, Serialize};

use crate::models::{AnimationClip, PatchData, StyleProfile};

// ---------------------------------------------------------------------------
// Backend identity
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BackendType {
    ClaudeApi,
    ClaudeCodeCli,
    GeminiCli,
    Ollama,
    LmStudio,
}

impl BackendType {
    pub fn display_name(&self) -> &'static str {
        match self {
            BackendType::ClaudeApi => "Claude API",
            BackendType::ClaudeCodeCli => "Claude Code CLI",
            BackendType::GeminiCli => "Gemini CLI",
            BackendType::Ollama => "Ollama",
            BackendType::LmStudio => "LM Studio",
        }
    }
}

impl std::fmt::Display for BackendType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.display_name())
    }
}

// ---------------------------------------------------------------------------
// Request types
// ---------------------------------------------------------------------------

pub type RequestId = String;
pub type ClipId = String;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RequestType {
    Generate,
    Tweak,
    Vary,
    AnalyzeContext,
}

/// Everything the backend needs to produce a response.
#[derive(Debug, Clone)]
pub struct LlmRequest {
    pub request_id: RequestId,
    pub clip_id: ClipId,
    pub request_type: RequestType,
    /// Fully assembled prompt (all layers concatenated). Used by CLI backends.
    pub prompt: String,
    /// L1 system prompt, separated for API backends that support prompt caching.
    /// API backends can send this as a dedicated system parameter to enable
    /// caching (e.g., Anthropic prompt caching), since L1 is identical across
    /// requests. CLI backends ignore this field and use `prompt` instead.
    pub system_prompt: Option<String>,
    /// User-facing prompt (L2-L6). API backends send this as the user message.
    /// CLI backends ignore this field and use `prompt` instead.
    pub user_prompt: Option<String>,
    /// Whether this is a retry with corrective context appended.
    pub is_retry: bool,
    /// Attempt number (1-based). First attempt = 1.
    pub attempt: u32,
}

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

/// Raw response from a backend before validation.
#[derive(Debug, Clone)]
pub struct LlmRawResponse {
    pub request_id: RequestId,
    pub clip_id: ClipId,
    pub text: String,
    /// Actual token usage if the backend reports it (API only).
    pub usage_tokens: Option<UsageTokens>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageTokens {
    pub input_tokens: u64,
    pub output_tokens: u64,
}

/// Validated result delivered to the frontend via `llm:complete`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimationResult {
    pub request_id: RequestId,
    pub schema: String,
    pub clip: AnimationClip,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patch: Option<PatchData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style_profile: Option<StyleProfile>,
    pub is_new_clip: bool,
    pub is_correction: bool,
}

// ---------------------------------------------------------------------------
// Backend errors
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub enum LlmBackendError {
    /// Rate-limited. Retry after the given duration.
    RateLimited {
        retry_after_secs: Option<u64>,
    },
    /// Backend process crashed or exited unexpectedly.
    ProcessCrash {
        message: String,
    },
    /// Hard timeout — no output for too long.
    Timeout {
        seconds: u64,
    },
    /// Network or HTTP error (API backend).
    NetworkError {
        message: String,
    },
    /// The backend returned something, but it wasn't parseable as our expected format.
    MalformedResponse {
        raw: String,
    },
    /// API returned an error payload.
    ApiError {
        status: u16,
        message: String,
    },
    /// Generic/other error.
    Other {
        message: String,
    },
}

impl std::fmt::Display for LlmBackendError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::RateLimited { retry_after_secs } => {
                write!(f, "Rate limited")?;
                if let Some(secs) = retry_after_secs {
                    write!(f, " (retry after {}s)", secs)?;
                }
                Ok(())
            }
            Self::ProcessCrash { message } => write!(f, "Process crash: {}", message),
            Self::Timeout { seconds } => write!(f, "Timeout after {}s", seconds),
            Self::NetworkError { message } => write!(f, "Network error: {}", message),
            Self::MalformedResponse { .. } => write!(f, "Malformed response from backend"),
            Self::ApiError { status, message } => write!(f, "API error {}: {}", status, message),
            Self::Other { message } => write!(f, "{}", message),
        }
    }
}

// ---------------------------------------------------------------------------
// Backend trait
// ---------------------------------------------------------------------------

/// Async trait implemented by all LLM backends (Claude API, Claude CLI, Gemini CLI).
///
/// The rest of the system interacts with backends solely through this trait.
/// `ProcessPool` internals are hidden behind CLI backend implementations.
pub trait LlmBackend: Send + Sync {
    /// Send a request and wait for the full response.
    fn send_request(
        &self,
        request: LlmRequest,
    ) -> impl std::future::Future<Output = Result<LlmRawResponse, LlmBackendError>> + Send;

    /// Cancel an in-flight request. Best-effort — may be a no-op for some backends.
    fn cancel_request(
        &self,
        request_id: &str,
    ) -> impl std::future::Future<Output = Result<(), LlmBackendError>> + Send;

    /// Which backend this is.
    fn backend_type(&self) -> BackendType;

    /// Conservative context limit in tokens (for prompt budget calculation).
    fn estimated_context_limit(&self) -> usize;
}

// ---------------------------------------------------------------------------
// CLI backend configuration (stored in project settings)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CliBackendConfig {
    #[serde(default = "default_idle_timeout")]
    pub idle_timeout_secs: u64,
    #[serde(default = "default_idle_sweep_interval")]
    pub idle_sweep_interval_secs: u64,
    #[serde(default = "default_max_retries")]
    pub max_retries: u32,
    #[serde(default = "default_response_timeout")]
    pub response_timeout_secs: u64,
}

impl Default for CliBackendConfig {
    fn default() -> Self {
        Self {
            idle_timeout_secs: 300,
            idle_sweep_interval_secs: 60,
            max_retries: 3,
            response_timeout_secs: 120,
        }
    }
}

fn default_idle_timeout() -> u64 { 300 }
fn default_idle_sweep_interval() -> u64 { 60 }
fn default_max_retries() -> u32 { 3 }
fn default_response_timeout() -> u64 { 120 }

// ---------------------------------------------------------------------------
// Response reserve constant
// ---------------------------------------------------------------------------

/// Tokens reserved for the LLM response (17K covers a full 65-bone clip + margin).
pub const RESPONSE_RESERVE_TOKENS: usize = 17_000;
