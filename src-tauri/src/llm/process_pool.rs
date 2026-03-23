use std::collections::HashMap;
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;
use tokio::time::{Duration, Instant};

use super::backend::*;

// ---------------------------------------------------------------------------
// ManagedProcess
// ---------------------------------------------------------------------------

pub struct ManagedProcess {
    pub process: Child,
    /// Wrapped in Option so we can drop (close) it after writing to signal EOF.
    /// CLI tools like `claude --print` read stdin until EOF, so closing stdin
    /// after sending the prompt is required to trigger processing.
    pub stdin: Option<ChildStdin>,
    pub stdout_reader: BufReader<ChildStdout>,
    /// Wrapped in Option so it can be taken for background draining.
    pub stderr_reader: Option<BufReader<ChildStderr>>,
    pub last_activity: Instant,
    pub estimated_tokens: u64,
    pub clip_id: ClipId,
    /// True if a request is currently in-flight for this process.
    pub busy: bool,
}

impl ManagedProcess {
    /// Send a prompt to the process via stdin (newline-terminated).
    /// Per spec §3: "Each message written to stdin as a single line of text."
    /// Newlines within the prompt are replaced with spaces to maintain the
    /// single-line framing protocol. The prompt assembler should structure
    /// content to minimize information loss from this flattening.
    pub async fn send(&mut self, prompt: &str) -> Result<(), LlmBackendError> {
        let stdin = self.stdin.as_mut().ok_or_else(|| LlmBackendError::ProcessCrash {
            message: "stdin already closed (process is one-shot)".to_string(),
        })?;
        let line = format!("{}\n", prompt.replace('\n', " "));
        stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| LlmBackendError::ProcessCrash {
                message: format!("Failed to write to stdin: {}", e),
            })?;
        stdin
            .flush()
            .await
            .map_err(|e| LlmBackendError::ProcessCrash {
                message: format!("Failed to flush stdin: {}", e),
            })?;
        // Close stdin to signal EOF — CLI tools like `claude --print` read
        // until EOF before processing. The process will produce output and
        // then exit; the pool will spawn a new one for the next request.
        self.stdin.take();
        self.last_activity = Instant::now();
        self.estimated_tokens += super::token::estimate_tokens(prompt) as u64;
        Ok(())
    }

    /// Read the response from stdout using JSON boundary detection.
    ///
    /// Buffers lines and attempts JSON parse after each line.
    /// Returns the parsed text content when a complete JSON response is detected.
    pub async fn read_response(
        &mut self,
        response_timeout: Duration,
        soft_timeout: Duration,
    ) -> Result<String, LlmBackendError> {
        let mut buffer = String::new();
        let deadline = Instant::now() + response_timeout;
        let mut last_output = Instant::now();

        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(LlmBackendError::Timeout {
                    seconds: response_timeout.as_secs(),
                });
            }

            // Check soft timeout (no output for 30s)
            if last_output.elapsed() > soft_timeout {
                // Don't error yet — this is just a signal for streaming indicator
                // The hard timeout above handles actual failure
            }

            let mut line = String::new();
            let read_result = tokio::time::timeout(
                Duration::from_secs(5),
                self.stdout_reader.read_line(&mut line),
            )
            .await;

            match read_result {
                Ok(Ok(0)) => {
                    // EOF — process exited
                    return Err(LlmBackendError::ProcessCrash {
                        message: "Process closed stdout (EOF)".to_string(),
                    });
                }
                Ok(Ok(_)) => {
                    last_output = Instant::now();
                    buffer.push_str(&line);

                    // Attempt JSON parse of accumulated buffer
                    let trimmed = buffer.trim();
                    if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) {
                        // Complete JSON response — extract text content
                        let text = extract_cli_response_text(&value);
                        self.estimated_tokens += super::token::estimate_tokens(&text) as u64;
                        self.last_activity = Instant::now();
                        return Ok(text);
                    }
                    // Not valid JSON yet — keep buffering
                }
                Ok(Err(e)) => {
                    return Err(LlmBackendError::ProcessCrash {
                        message: format!("Read error: {}", e),
                    });
                }
                Err(_) => {
                    // Read timeout (5s) — check if total deadline exceeded
                    if Instant::now() >= deadline {
                        return Err(LlmBackendError::Timeout {
                            seconds: response_timeout.as_secs(),
                        });
                    }
                    // Otherwise continue reading
                }
            }
        }
    }

    /// Read the response from stdout with streaming callback.
    ///
    /// Like `read_response`, but calls `on_chunk` with each raw line as it arrives,
    /// enabling the UI to show partial output in real time.
    pub async fn read_response_streaming<F>(
        &mut self,
        response_timeout: Duration,
        soft_timeout: Duration,
        on_chunk: &F,
    ) -> Result<String, LlmBackendError>
    where
        F: Fn(&str) + Send,
    {
        let mut buffer = String::new();
        let deadline = Instant::now() + response_timeout;
        let mut last_output = Instant::now();

        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(LlmBackendError::Timeout {
                    seconds: response_timeout.as_secs(),
                });
            }

            if last_output.elapsed() > soft_timeout {
                // Soft timeout — no-op, hard timeout above handles actual failure
            }

            let mut line = String::new();
            let read_result = tokio::time::timeout(
                Duration::from_secs(5),
                self.stdout_reader.read_line(&mut line),
            )
            .await;

            match read_result {
                Ok(Ok(0)) => {
                    return Err(LlmBackendError::ProcessCrash {
                        message: "Process closed stdout (EOF)".to_string(),
                    });
                }
                Ok(Ok(_)) => {
                    last_output = Instant::now();

                    // Emit each raw line as a streaming chunk for the UI
                    let trimmed_line = line.trim();
                    if !trimmed_line.is_empty() {
                        on_chunk(trimmed_line);
                    }

                    buffer.push_str(&line);

                    // Attempt JSON parse of accumulated buffer
                    let trimmed = buffer.trim();
                    if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) {
                        let text = extract_cli_response_text(&value);
                        self.estimated_tokens += super::token::estimate_tokens(&text) as u64;
                        self.last_activity = Instant::now();
                        return Ok(text);
                    }
                }
                Ok(Err(e)) => {
                    return Err(LlmBackendError::ProcessCrash {
                        message: format!("Read error: {}", e),
                    });
                }
                Err(_) => {
                    if Instant::now() >= deadline {
                        return Err(LlmBackendError::Timeout {
                            seconds: response_timeout.as_secs(),
                        });
                    }
                }
            }
        }
    }

    /// Check if the process is still alive.
    pub fn is_alive(&mut self) -> bool {
        match self.process.try_wait() {
            Ok(None) => true,  // Still running
            _ => false,        // Exited or error
        }
    }

    /// Kill the process.
    pub async fn kill(&mut self) {
        let _ = self.process.kill().await;
    }
}

/// Extract text content from a CLI JSON response.
///
/// Claude CLI `--output-format json` wraps output in: `{ "result": "...", "type": "text" }`
/// Gemini CLI `--json`: similar structure.
/// We try multiple known shapes and fall back to raw JSON text.
fn extract_cli_response_text(value: &serde_json::Value) -> String {
    // Claude CLI format: { "result": "..." }
    if let Some(result) = value.get("result").and_then(|v| v.as_str()) {
        return result.to_string();
    }

    // Alternative: { "content": [{ "type": "text", "text": "..." }] }
    if let Some(content) = value.get("content").and_then(|v| v.as_array()) {
        let mut text = String::new();
        for block in content {
            if block.get("type").and_then(|t| t.as_str()) == Some("text") {
                if let Some(t) = block.get("text").and_then(|v| v.as_str()) {
                    text.push_str(t);
                }
            }
        }
        if !text.is_empty() {
            return text;
        }
    }

    // Alternative: { "text": "..." }
    if let Some(text) = value.get("text").and_then(|v| v.as_str()) {
        return text.to_string();
    }

    // Fallback: treat the whole JSON as raw text
    value.to_string()
}

// ---------------------------------------------------------------------------
// ProcessPool
// ---------------------------------------------------------------------------

pub struct ProcessPool {
    processes: Arc<Mutex<HashMap<ClipId, ManagedProcess>>>,
    config: CliBackendConfig,
    spawn_command: String,
    spawn_args: Vec<String>,
    backend_type: BackendType,
}

impl ProcessPool {
    pub fn new(
        config: CliBackendConfig,
        spawn_command: String,
        spawn_args: Vec<String>,
        backend_type: BackendType,
    ) -> Self {
        Self {
            processes: Arc::new(Mutex::new(HashMap::new())),
            config,
            spawn_command,
            spawn_args,
            backend_type,
        }
    }

    /// Get or spawn a process for a clip.
    pub async fn get_or_spawn(&self, clip_id: &str) -> Result<(), LlmBackendError> {
        let mut procs = self.processes.lock().await;

        // Check if process exists and is alive
        if let Some(proc) = procs.get_mut(clip_id) {
            if proc.is_alive() {
                return Ok(());
            }
            // Dead process — remove it
            procs.remove(clip_id);
        }

        // Spawn new process
        let proc = self.spawn_process(clip_id).await?;
        procs.insert(clip_id.to_string(), proc);
        Ok(())
    }

    async fn spawn_process(&self, clip_id: &str) -> Result<ManagedProcess, LlmBackendError> {
        let mut child = Command::new(&self.spawn_command)
            .args(&self.spawn_args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| LlmBackendError::ProcessCrash {
                message: format!("Failed to spawn '{}': {}", self.spawn_command, e),
            })?;

        let stdin = child.stdin.take().ok_or_else(|| LlmBackendError::ProcessCrash {
            message: "Failed to capture stdin".to_string(),
        })?;
        let stdout = child.stdout.take().ok_or_else(|| LlmBackendError::ProcessCrash {
            message: "Failed to capture stdout".to_string(),
        })?;
        let stderr = child.stderr.take().ok_or_else(|| LlmBackendError::ProcessCrash {
            message: "Failed to capture stderr".to_string(),
        })?;

        Ok(ManagedProcess {
            process: child,
            stdin: Some(stdin),
            stdout_reader: BufReader::new(stdout),
            stderr_reader: Some(BufReader::new(stderr)),
            last_activity: Instant::now(),
            estimated_tokens: 0,
            clip_id: clip_id.to_string(),
            busy: false,
        })
    }

    /// Send a prompt and read the response for a specific clip.
    ///
    /// ## Mutex-across-I/O pattern
    ///
    /// The pool mutex must NOT be held during `send()` or `read_response()`
    /// calls because those perform async I/O that can take seconds to minutes.
    /// Holding the mutex would block all other clips from spawning or sending.
    ///
    /// The pattern is:
    /// 1. **Lock** the pool mutex briefly
    /// 2. **Remove** the process from the map (prevents concurrent access)
    /// 3. **Unlock** the mutex (drop the guard)
    /// 4. **Perform I/O** — `send()` + `read_response()` with no lock held
    /// 5. **Lock** the pool mutex again
    /// 6. **Reinsert** the process only if I/O succeeded and process is reusable
    ///
    /// If the process crashes during I/O (send or read returns an error),
    /// it is NOT reinserted — it is dropped so a fresh process will be
    /// spawned on the next request.
    pub async fn send_and_read(
        &self,
        clip_id: &str,
        prompt: &str,
    ) -> Result<String, LlmBackendError> {
        self.get_or_spawn(clip_id).await?;

        // Step 1-3: Lock → extract process → unlock
        let mut proc = {
            let mut procs = self.processes.lock().await;
            let p = procs.get_mut(clip_id).ok_or_else(|| LlmBackendError::ProcessCrash {
                message: "Process disappeared after spawn".to_string(),
            })?;
            if p.busy {
                return Err(LlmBackendError::Other {
                    message: "Process is busy with another request for this clip. Please wait.".to_string(),
                });
            }
            p.busy = true;
            // Remove from map while we do I/O — prevents other code from touching it
            procs.remove(clip_id).unwrap()
        };
        // Mutex is released here — other clips can proceed concurrently

        // Drain stderr in background to prevent pipe buffer deadlock — CLI
        // tools may write progress/debug info to stderr, and if the OS pipe
        // buffer fills (typically 64KB), the process blocks on stderr writes
        // while we wait on stdout.
        let stderr_drain = proc.stderr_reader.take().map(|mut stderr| {
            tokio::spawn(async move {
                let mut buf = String::new();
                loop {
                    match stderr.read_line(&mut buf).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => buf.clear(),
                    }
                }
            })
        });

        // Step 4: Perform I/O without holding pool lock
        let send_result = proc.send(prompt).await;
        let result = match send_result {
            Ok(()) => {
                let response_timeout = Duration::from_secs(self.config.response_timeout_secs);
                let soft_timeout = Duration::from_secs(30);
                proc.read_response(response_timeout, soft_timeout).await
            }
            Err(e) => Err(e),
        };

        // Abort stderr drain — process is done
        if let Some(handle) = stderr_drain {
            handle.abort();
        }

        // Step 5-6: Lock → conditionally reinsert
        // Re-insert process into pool only if:
        //   - I/O succeeded (no crash/timeout)
        //   - Process is still usable (stdin not closed, i.e., not one-shot mode)
        // If the process crashed during I/O, do NOT reinsert — let it be dropped
        // so a fresh process will be spawned on the next request.
        if result.is_ok() && proc.stdin.is_some() {
            proc.busy = false;
            let mut procs = self.processes.lock().await;
            procs.insert(clip_id.to_string(), proc);
        }
        // else: process crashed or is one-shot and done — drop it

        result
    }

    /// Send a prompt and read the response, emitting each raw output line
    /// via the provided `on_chunk` callback for streaming UI updates.
    ///
    /// Uses the same mutex-across-I/O pattern as `send_and_read`.
    pub async fn send_and_read_streaming<F>(
        &self,
        clip_id: &str,
        prompt: &str,
        on_chunk: F,
    ) -> Result<String, LlmBackendError>
    where
        F: Fn(&str) + Send + 'static,
    {
        self.get_or_spawn(clip_id).await?;

        // Lock → extract process → unlock
        let mut proc = {
            let mut procs = self.processes.lock().await;
            let p = procs.get_mut(clip_id).ok_or_else(|| LlmBackendError::ProcessCrash {
                message: "Process disappeared after spawn".to_string(),
            })?;
            if p.busy {
                return Err(LlmBackendError::Other {
                    message: "Process is busy with another request for this clip. Please wait.".to_string(),
                });
            }
            p.busy = true;
            procs.remove(clip_id).unwrap()
        };

        let stderr_drain = proc.stderr_reader.take().map(|mut stderr| {
            tokio::spawn(async move {
                let mut buf = String::new();
                loop {
                    match stderr.read_line(&mut buf).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => buf.clear(),
                    }
                }
            })
        });

        // Perform I/O without holding pool lock
        let send_result = proc.send(prompt).await;
        let result = match send_result {
            Ok(()) => {
                let response_timeout = Duration::from_secs(self.config.response_timeout_secs);
                let soft_timeout = Duration::from_secs(30);
                proc.read_response_streaming(response_timeout, soft_timeout, &on_chunk).await
            }
            Err(e) => Err(e),
        };

        if let Some(handle) = stderr_drain {
            handle.abort();
        }

        if result.is_ok() && proc.stdin.is_some() {
            proc.busy = false;
            let mut procs = self.processes.lock().await;
            procs.insert(clip_id.to_string(), proc);
        }

        result
    }

    /// Kill and remove the process for a clip.
    pub async fn kill_process(&self, clip_id: &str) {
        let mut procs = self.processes.lock().await;
        if let Some(mut proc) = procs.remove(clip_id) {
            proc.kill().await;
        }
    }

    /// Kill all processes (e.g., on project close).
    pub async fn kill_all(&self) {
        let mut procs = self.processes.lock().await;
        for (_, mut proc) in procs.drain() {
            proc.kill().await;
        }
    }

    /// Run the idle sweep — kill processes idle for longer than the configured timeout.
    /// Returns the IDs of killed processes.
    pub async fn sweep_idle(&self) -> Vec<ClipId> {
        let idle_timeout = Duration::from_secs(self.config.idle_timeout_secs);
        let mut procs = self.processes.lock().await;
        let mut killed = Vec::new();

        let idle_clips: Vec<ClipId> = procs
            .iter()
            .filter(|(_, proc)| !proc.busy && proc.last_activity.elapsed() > idle_timeout)
            .map(|(id, _)| id.clone())
            .collect();

        for clip_id in idle_clips {
            if let Some(mut proc) = procs.remove(&clip_id) {
                proc.kill().await;
                killed.push(clip_id);
            }
        }

        killed
    }

    /// Get the estimated token count for a clip's process.
    pub async fn estimated_tokens(&self, clip_id: &str) -> u64 {
        let procs = self.processes.lock().await;
        procs.get(clip_id).map(|p| p.estimated_tokens).unwrap_or(0)
    }

    /// Check if a process is alive for a given clip.
    pub async fn is_alive(&self, clip_id: &str) -> bool {
        let mut procs = self.processes.lock().await;
        if let Some(proc) = procs.get_mut(clip_id) {
            proc.is_alive()
        } else {
            false
        }
    }

    pub fn backend_type(&self) -> BackendType {
        self.backend_type
    }

    pub fn config(&self) -> &CliBackendConfig {
        &self.config
    }

    /// Spawn a background tokio task that runs `sweep_idle` every 60 seconds.
    ///
    /// Returns a `tokio::task::JoinHandle` that can be used to cancel the timer
    /// by calling `.abort()`. The task also stops automatically if the
    /// `ProcessPool` is dropped (detected via `Arc::strong_count` on the
    /// internal process map).
    pub fn start_idle_sweep_timer(self: &Arc<Self>) -> tokio::task::JoinHandle<()> {
        let pool = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(60));
            // The first tick fires immediately; skip it so the first sweep
            // happens after 60 seconds.
            interval.tick().await;
            loop {
                interval.tick().await;
                match pool.upgrade() {
                    Some(pool) => {
                        let killed = pool.sweep_idle().await;
                        if !killed.is_empty() {
                            eprintln!(
                                "Idle sweep: killed {} process(es): {:?}",
                                killed.len(),
                                killed,
                            );
                        }
                    }
                    None => {
                        // ProcessPool has been dropped — stop the timer.
                        break;
                    }
                }
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_cli_response_result_field() {
        let json = serde_json::json!({
            "result": "{\"schema\": \"ai-animator-clip-v1\"}",
            "type": "text"
        });
        let text = extract_cli_response_text(&json);
        assert!(text.contains("ai-animator-clip-v1"));
    }

    #[test]
    fn test_extract_cli_response_content_array() {
        let json = serde_json::json!({
            "content": [
                { "type": "text", "text": "{\"schema\": \"test\"}" }
            ]
        });
        let text = extract_cli_response_text(&json);
        assert!(text.contains("test"));
    }

    #[test]
    fn test_extract_cli_response_text_field() {
        let json = serde_json::json!({
            "text": "hello world"
        });
        let text = extract_cli_response_text(&json);
        assert_eq!(text, "hello world");
    }

    #[test]
    fn test_extract_cli_response_fallback() {
        let json = serde_json::json!({
            "unknown": "format"
        });
        let text = extract_cli_response_text(&json);
        assert!(text.contains("unknown"));
    }

    #[tokio::test]
    async fn test_process_pool_spawn_nonexistent_command() {
        let pool = ProcessPool::new(
            CliBackendConfig::default(),
            "definitely-not-a-real-command-12345".to_string(),
            vec![],
            BackendType::ClaudeCodeCli,
        );
        let result = pool.get_or_spawn("c_test1").await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn test_process_pool_kill_nonexistent() {
        let pool = ProcessPool::new(
            CliBackendConfig::default(),
            "echo".to_string(),
            vec![],
            BackendType::ClaudeCodeCli,
        );
        // Should not panic
        pool.kill_process("c_nonexistent").await;
    }

    #[tokio::test]
    async fn test_process_pool_sweep_empty() {
        let pool = ProcessPool::new(
            CliBackendConfig::default(),
            "echo".to_string(),
            vec![],
            BackendType::ClaudeCodeCli,
        );
        let killed = pool.sweep_idle().await;
        assert!(killed.is_empty());
    }

    #[tokio::test]
    async fn test_estimated_tokens_no_process() {
        let pool = ProcessPool::new(
            CliBackendConfig::default(),
            "echo".to_string(),
            vec![],
            BackendType::ClaudeCodeCli,
        );
        assert_eq!(pool.estimated_tokens("c_test1").await, 0);
    }
}
