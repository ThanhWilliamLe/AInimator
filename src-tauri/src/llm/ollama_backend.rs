use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;

use super::backend::*;

// ---------------------------------------------------------------------------
// Configuration defaults
// ---------------------------------------------------------------------------

const DEFAULT_OLLAMA_BASE_URL: &str = "http://localhost:11434";
const DEFAULT_OLLAMA_MODEL: &str = "llama3";
const DEFAULT_LMSTUDIO_BASE_URL: &str = "http://localhost:1234";
const DEFAULT_LMSTUDIO_MODEL: &str = "llama3";

/// Conservative context limit for local models (most run 8K-32K).
const CONTEXT_LIMIT: usize = 32_000;

// ---------------------------------------------------------------------------
// Ollama / LM Studio Backend
// ---------------------------------------------------------------------------

/// Backend for Ollama and LM Studio, both of which expose an OpenAI-compatible
/// chat completions endpoint. The same implementation serves both — the only
/// difference is the default base URL and model name.
pub struct OllamaBackend {
    client: reqwest::Client,
    base_url: String,
    model: String,
    backend_type: BackendType,
    /// Per-clip conversation history (stateless API, full history sent each time).
    conversations: Arc<Mutex<HashMap<ClipId, Vec<ChatMessage>>>>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct ChatMessage {
    role: String,
    content: String,
}

impl OllamaBackend {
    /// Create a new Ollama backend with custom configuration.
    pub fn new(base_url: String, model: String) -> Self {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(600)) // Local models can be slow
            .build()
            .expect("Failed to build HTTP client");

        Self {
            client,
            base_url,
            model,
            backend_type: BackendType::Ollama,
            conversations: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Create an Ollama backend with default settings.
    pub fn ollama_default() -> Self {
        Self::new(
            DEFAULT_OLLAMA_BASE_URL.to_string(),
            DEFAULT_OLLAMA_MODEL.to_string(),
        )
    }

    /// Create an LM Studio backend with default settings.
    /// Same OpenAI-compatible API, different default base URL.
    pub fn lmstudio_default() -> Self {
        let mut backend = Self::new(
            DEFAULT_LMSTUDIO_BASE_URL.to_string(),
            DEFAULT_LMSTUDIO_MODEL.to_string(),
        );
        backend.backend_type = BackendType::LmStudio;
        backend
    }

    /// Create with explicit backend type (for LM Studio variant).
    pub fn with_backend_type(mut self, bt: BackendType) -> Self {
        self.backend_type = bt;
        self
    }

    /// Clear conversation history for a clip.
    pub async fn clear_conversation(&self, clip_id: &str) {
        let mut convos = self.conversations.lock().await;
        convos.remove(clip_id);
    }

    /// Build the API endpoint URL for chat completions.
    fn completions_url(&self) -> String {
        format!("{}/v1/chat/completions", self.base_url.trim_end_matches('/'))
    }
}

impl LlmBackend for OllamaBackend {
    async fn send_request(
        &self,
        request: LlmRequest,
    ) -> Result<LlmRawResponse, LlmBackendError> {
        // Use the separated system prompt if available, otherwise use a minimal one
        let system_prompt = request.system_prompt.as_deref()
            .unwrap_or("You are an animation generation assistant. Respond with only valid JSON.");

        // Use the separated user prompt if available, otherwise the full combined prompt
        let user_content = request.user_prompt.as_deref()
            .unwrap_or(&request.prompt);

        // Add user message to conversation history
        {
            let mut convos = self.conversations.lock().await;
            let history = convos.entry(request.clip_id.clone()).or_default();
            history.push(ChatMessage {
                role: "user".to_string(),
                content: user_content.to_string(),
            });
        }

        // Build messages array: system + conversation history
        let messages = {
            let convos = self.conversations.lock().await;
            let history = convos.get(&request.clip_id).cloned().unwrap_or_default();

            let mut msgs = vec![ChatMessage {
                role: "system".to_string(),
                content: system_prompt.to_string(),
            }];
            msgs.extend(history);
            msgs
        };

        // Call the OpenAI-compatible chat completions endpoint
        let body = serde_json::json!({
            "model": self.model,
            "messages": messages,
            "temperature": 0.7,
        });

        let response = self.client
            .post(&self.completions_url())
            .header("content-type", "application/json")
            .json(&body)
            .send()
            .await
            .map_err(|e| {
                if e.is_connect() {
                    LlmBackendError::NetworkError {
                        message: format!(
                            "Cannot connect to {} at {}. Is it running?",
                            self.backend_type.display_name(),
                            self.base_url,
                        ),
                    }
                } else {
                    LlmBackendError::NetworkError {
                        message: e.to_string(),
                    }
                }
            })?;

        let status = response.status().as_u16();

        if status == 429 {
            return Err(LlmBackendError::RateLimited { retry_after_secs: None });
        }

        if status >= 400 {
            let error_text = response.text().await.unwrap_or_default();
            return Err(LlmBackendError::ApiError {
                status,
                message: error_text,
            });
        }

        let response_body: serde_json::Value = response.json().await.map_err(|e| {
            LlmBackendError::MalformedResponse {
                raw: e.to_string(),
            }
        })?;

        // Parse OpenAI-compatible response format:
        // { "choices": [{ "message": { "role": "assistant", "content": "..." } }] }
        let text = response_body["choices"]
            .as_array()
            .and_then(|choices| choices.first())
            .and_then(|choice| choice["message"]["content"].as_str())
            .ok_or_else(|| LlmBackendError::MalformedResponse {
                raw: format!("Unexpected response format: {}", response_body),
            })?
            .to_string();

        if text.is_empty() {
            return Err(LlmBackendError::MalformedResponse {
                raw: "Empty content in response".to_string(),
            });
        }

        // Extract token usage if available
        let usage_tokens = {
            let input = response_body["usage"]["prompt_tokens"].as_u64().unwrap_or(0);
            let output = response_body["usage"]["completion_tokens"].as_u64().unwrap_or(0);
            if input > 0 || output > 0 {
                Some(UsageTokens {
                    input_tokens: input,
                    output_tokens: output,
                })
            } else {
                None
            }
        };

        // Add assistant response to conversation history
        {
            let mut convos = self.conversations.lock().await;
            if let Some(history) = convos.get_mut(&request.clip_id) {
                history.push(ChatMessage {
                    role: "assistant".to_string(),
                    content: text.clone(),
                });
            }
        }

        Ok(LlmRawResponse {
            request_id: request.request_id,
            clip_id: request.clip_id,
            text,
            usage_tokens,
        })
    }

    async fn cancel_request(&self, _request_id: &str) -> Result<(), LlmBackendError> {
        // HTTP API doesn't support cancellation.
        Ok(())
    }

    fn backend_type(&self) -> BackendType {
        self.backend_type
    }

    fn estimated_context_limit(&self) -> usize {
        CONTEXT_LIMIT
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ollama_default_config() {
        let backend = OllamaBackend::ollama_default();
        assert_eq!(backend.backend_type(), BackendType::Ollama);
        assert_eq!(backend.base_url, "http://localhost:11434");
        assert_eq!(backend.model, "llama3");
        assert_eq!(backend.estimated_context_limit(), 32_000);
    }

    #[test]
    fn test_lmstudio_default_config() {
        let backend = OllamaBackend::lmstudio_default();
        assert_eq!(backend.backend_type(), BackendType::LmStudio);
        assert_eq!(backend.base_url, "http://localhost:1234");
        assert_eq!(backend.model, "llama3");
    }

    #[test]
    fn test_completions_url() {
        let backend = OllamaBackend::ollama_default();
        assert_eq!(backend.completions_url(), "http://localhost:11434/v1/chat/completions");
    }

    #[test]
    fn test_completions_url_trailing_slash() {
        let backend = OllamaBackend::new("http://localhost:11434/".to_string(), "llama3".to_string());
        assert_eq!(backend.completions_url(), "http://localhost:11434/v1/chat/completions");
    }

    #[test]
    fn test_custom_config() {
        let backend = OllamaBackend::new(
            "http://192.168.1.100:11434".to_string(),
            "codellama".to_string(),
        );
        assert_eq!(backend.model, "codellama");
        assert_eq!(backend.base_url, "http://192.168.1.100:11434");
    }

    #[test]
    fn test_with_backend_type() {
        let backend = OllamaBackend::new(
            "http://localhost:1234".to_string(),
            "mistral".to_string(),
        ).with_backend_type(BackendType::LmStudio);
        assert_eq!(backend.backend_type(), BackendType::LmStudio);
    }

    #[tokio::test]
    async fn test_clear_conversation() {
        let backend = OllamaBackend::ollama_default();
        {
            let mut convos = backend.conversations.lock().await;
            convos.insert("c_test1".to_string(), vec![ChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
            }]);
        }
        backend.clear_conversation("c_test1").await;
        let convos = backend.conversations.lock().await;
        assert!(!convos.contains_key("c_test1"));
    }
}
