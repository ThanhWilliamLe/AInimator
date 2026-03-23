use std::sync::Arc;
use tokio::sync::Mutex;

use super::backend::*;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const CLAUDE_API_URL: &str = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL: &str = "claude-sonnet-4-20250514";
const CLAUDE_API_VERSION: &str = "2023-06-01";
const CONTEXT_LIMIT: usize = 200_000;
const MAX_OUTPUT_TOKENS: usize = 16_384;

// ---------------------------------------------------------------------------
// Claude API Backend
// ---------------------------------------------------------------------------

pub struct ClaudeApiBackend {
    client: reqwest::Client,
    api_key: String,
    /// Per-clip conversation history for stateless API (full history sent each time).
    conversations: Arc<Mutex<std::collections::HashMap<ClipId, Vec<ConversationMessage>>>>,
}

#[derive(Debug, Clone, serde::Serialize)]
struct ConversationMessage {
    role: String,
    content: String,
}

impl ClaudeApiBackend {
    pub fn new(api_key: String) -> Self {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(300))
            .build()
            .expect("Failed to build HTTP client");

        Self {
            client,
            api_key,
            conversations: Arc::new(Mutex::new(std::collections::HashMap::new())),
        }
    }

    /// Try to create from environment variable `ANTHROPIC_API_KEY`.
    pub fn from_env() -> Result<Self, String> {
        let api_key = std::env::var("ANTHROPIC_API_KEY")
            .map_err(|_| "ANTHROPIC_API_KEY environment variable not set".to_string())?;
        Ok(Self::new(api_key))
    }

    /// Clear conversation history for a clip (called on "Clear Chat").
    pub async fn clear_conversation(&self, clip_id: &str) {
        let mut convos = self.conversations.lock().await;
        convos.remove(clip_id);
    }

    /// Get current estimated token usage for a clip's conversation.
    pub async fn estimated_conversation_tokens(&self, clip_id: &str) -> usize {
        let convos = self.conversations.lock().await;
        if let Some(messages) = convos.get(clip_id) {
            messages.iter().map(|m| super::token::estimate_tokens(&m.content)).sum()
        } else {
            0
        }
    }

    async fn send_with_retry(
        &self,
        _request: &LlmRequest,
        system_prompt: &str,
        messages: &[ConversationMessage],
    ) -> Result<ApiResponse, LlmBackendError> {
        let body = serde_json::json!({
            "model": CLAUDE_MODEL,
            "max_tokens": MAX_OUTPUT_TOKENS,
            "system": system_prompt,
            "messages": messages,
        });

        let response = self.client
            .post(CLAUDE_API_URL)
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", CLAUDE_API_VERSION)
            .header("content-type", "application/json")
            .json(&body)
            .send()
            .await
            .map_err(|e| LlmBackendError::NetworkError {
                message: e.to_string(),
            })?;

        let status = response.status().as_u16();

        if status == 429 || status == 529 {
            let retry_after = response
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse::<u64>().ok());
            return Err(LlmBackendError::RateLimited { retry_after_secs: retry_after });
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

        parse_api_response(&response_body)
    }
}

#[derive(Debug)]
struct ApiResponse {
    text: String,
    input_tokens: u64,
    output_tokens: u64,
}

fn parse_api_response(body: &serde_json::Value) -> Result<ApiResponse, LlmBackendError> {
    // Extract text from content blocks
    let content = body["content"]
        .as_array()
        .ok_or_else(|| LlmBackendError::MalformedResponse {
            raw: "Missing 'content' array".to_string(),
        })?;

    let mut text = String::new();
    for block in content {
        if block["type"].as_str() == Some("text") {
            if let Some(t) = block["text"].as_str() {
                text.push_str(t);
            }
        }
    }

    if text.is_empty() {
        return Err(LlmBackendError::MalformedResponse {
            raw: "No text content in response".to_string(),
        });
    }

    let input_tokens = body["usage"]["input_tokens"].as_u64().unwrap_or(0);
    let output_tokens = body["usage"]["output_tokens"].as_u64().unwrap_or(0);

    Ok(ApiResponse {
        text,
        input_tokens,
        output_tokens,
    })
}

impl LlmBackend for ClaudeApiBackend {
    async fn send_request(
        &self,
        request: LlmRequest,
    ) -> Result<LlmRawResponse, LlmBackendError> {
        // Use the separated L1 system prompt if available (enables Anthropic
        // prompt caching since the system prompt is identical across requests).
        // Fall back to a minimal system message for backwards compatibility.
        let system_prompt = request.system_prompt.as_deref()
            .unwrap_or("You are an animation generation assistant. Respond with only valid JSON.");

        // Use the separated user prompt (L2-L6) if available, otherwise fall
        // back to the full combined prompt (which includes L1 as part of the
        // user message — less ideal for caching but functionally correct).
        let user_content = request.user_prompt.as_deref()
            .unwrap_or(&request.prompt);

        // Add user message to conversation history
        {
            let mut convos = self.conversations.lock().await;
            let history = convos.entry(request.clip_id.clone()).or_default();
            history.push(ConversationMessage {
                role: "user".to_string(),
                content: user_content.to_string(),
            });
        }

        // Build message array from conversation history
        let messages = {
            let convos = self.conversations.lock().await;
            convos.get(&request.clip_id).cloned().unwrap_or_default()
        };

        let api_response = self.send_with_retry(&request, system_prompt, &messages).await?;

        // Add assistant response to conversation history
        {
            let mut convos = self.conversations.lock().await;
            if let Some(history) = convos.get_mut(&request.clip_id) {
                history.push(ConversationMessage {
                    role: "assistant".to_string(),
                    content: api_response.text.clone(),
                });
            }
        }

        Ok(LlmRawResponse {
            request_id: request.request_id,
            clip_id: request.clip_id,
            text: api_response.text,
            usage_tokens: Some(UsageTokens {
                input_tokens: api_response.input_tokens,
                output_tokens: api_response.output_tokens,
            }),
        })
    }

    async fn cancel_request(&self, _request_id: &str) -> Result<(), LlmBackendError> {
        // HTTP API doesn't support cancellation — the request completes or times out.
        Ok(())
    }

    fn backend_type(&self) -> BackendType {
        BackendType::ClaudeApi
    }

    fn estimated_context_limit(&self) -> usize {
        CONTEXT_LIMIT
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_api_response_valid() {
        let body = serde_json::json!({
            "content": [
                { "type": "text", "text": "{\"schema\": \"ai-animator-clip-v1\"}" }
            ],
            "usage": {
                "input_tokens": 1000,
                "output_tokens": 500
            }
        });
        let result = parse_api_response(&body).unwrap();
        assert!(result.text.contains("ai-animator-clip-v1"));
        assert_eq!(result.input_tokens, 1000);
        assert_eq!(result.output_tokens, 500);
    }

    #[test]
    fn test_parse_api_response_no_content() {
        let body = serde_json::json!({});
        let result = parse_api_response(&body);
        assert!(result.is_err());
    }

    #[test]
    fn test_parse_api_response_empty_text() {
        let body = serde_json::json!({
            "content": [
                { "type": "image", "source": {} }
            ]
        });
        let result = parse_api_response(&body);
        assert!(result.is_err());
    }

    #[test]
    fn test_backend_type() {
        let backend = ClaudeApiBackend::new("test-key".to_string());
        assert_eq!(backend.backend_type(), BackendType::ClaudeApi);
    }

    #[test]
    fn test_context_limit() {
        let backend = ClaudeApiBackend::new("test-key".to_string());
        assert_eq!(backend.estimated_context_limit(), 200_000);
    }
}
