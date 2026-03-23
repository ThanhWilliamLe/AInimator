use super::backend::*;
use super::process_pool::ProcessPool;

// ---------------------------------------------------------------------------
// CLI Backend — wraps a ProcessPool and implements LlmBackend
// ---------------------------------------------------------------------------

/// Generic CLI backend that delegates to a ProcessPool.
/// Used for both Claude Code CLI and Gemini CLI.
pub struct CliLlmBackend {
    pool: ProcessPool,
}

impl CliLlmBackend {
    pub fn new(pool: ProcessPool) -> Self {
        Self { pool }
    }

    /// Create a Claude Code CLI backend with default settings.
    pub fn claude_code(config: CliBackendConfig) -> Self {
        let pool = ProcessPool::new(
            config,
            "claude".to_string(),
            vec!["--print".to_string(), "--output-format".to_string(), "json".to_string()],
            BackendType::ClaudeCodeCli,
        );
        Self { pool }
    }

    /// Create a Gemini CLI backend with default settings.
    pub fn gemini(config: CliBackendConfig) -> Self {
        let pool = ProcessPool::new(
            config,
            "gemini".to_string(),
            vec!["--json".to_string()],
            BackendType::GeminiCli,
        );
        Self { pool }
    }

    /// Access the underlying process pool (for kill_all, sweep, etc.).
    pub fn pool(&self) -> &ProcessPool {
        &self.pool
    }

    /// Kill the process for a clip (used by "Clear Chat").
    pub async fn kill_process(&self, clip_id: &str) {
        self.pool.kill_process(clip_id).await;
    }

    /// Kill all processes (project close).
    pub async fn kill_all(&self) {
        self.pool.kill_all().await;
    }

    /// Run idle sweep. Returns killed clip IDs.
    pub async fn sweep_idle(&self) -> Vec<ClipId> {
        self.pool.sweep_idle().await
    }

    /// Send a request with streaming — calls `on_chunk` for each raw output line.
    /// Used by the engine to emit `StreamingChunk` events to the frontend.
    pub async fn send_request_streaming<F>(
        &self,
        request: LlmRequest,
        on_chunk: F,
    ) -> Result<LlmRawResponse, LlmBackendError>
    where
        F: Fn(&str) + Send + 'static,
    {
        let text = self.pool.send_and_read_streaming(
            &request.clip_id,
            &request.prompt,
            on_chunk,
        ).await?;

        Ok(LlmRawResponse {
            request_id: request.request_id,
            clip_id: request.clip_id,
            text,
            usage_tokens: None,
        })
    }
}

impl LlmBackend for CliLlmBackend {
    async fn send_request(
        &self,
        request: LlmRequest,
    ) -> Result<LlmRawResponse, LlmBackendError> {
        let text = self.pool.send_and_read(&request.clip_id, &request.prompt).await?;

        Ok(LlmRawResponse {
            request_id: request.request_id,
            clip_id: request.clip_id,
            text,
            usage_tokens: None, // CLI backends don't report exact usage
        })
    }

    async fn cancel_request(&self, _request_id: &str) -> Result<(), LlmBackendError> {
        // CLI backends: cancellation would require killing the process.
        // For now, best-effort no-op. The process will finish and the result
        // will be discarded by the engine if the request was cancelled.
        Ok(())
    }

    fn backend_type(&self) -> BackendType {
        self.pool.backend_type()
    }

    fn estimated_context_limit(&self) -> usize {
        // Conservative 90K for CLI backends
        90_000
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_claude_code_backend_type() {
        let backend = CliLlmBackend::claude_code(CliBackendConfig::default());
        assert_eq!(backend.backend_type(), BackendType::ClaudeCodeCli);
    }

    #[test]
    fn test_gemini_backend_type() {
        let backend = CliLlmBackend::gemini(CliBackendConfig::default());
        assert_eq!(backend.backend_type(), BackendType::GeminiCli);
    }

    #[test]
    fn test_cli_context_limit() {
        let backend = CliLlmBackend::claude_code(CliBackendConfig::default());
        assert_eq!(backend.estimated_context_limit(), 90_000);
    }
}
