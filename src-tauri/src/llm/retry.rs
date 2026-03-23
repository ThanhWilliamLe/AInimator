use super::backend::*;
use crate::validation::pipeline::ValidationError;

// ---------------------------------------------------------------------------
// Retry context
// ---------------------------------------------------------------------------

/// Outcome of a single attempt (validation result + raw response).
#[derive(Debug)]
pub enum AttemptOutcome {
    /// Validation passed — we have a usable clip.
    ValidClip(crate::models::AnimationClip),
    /// Validation passed — we have a usable patch.
    ValidPatch(crate::models::PatchData),
    /// Validation failed — errors to feed back to the LLM.
    ValidationFailed(Vec<ValidationError>),
    /// Backend error — may be retryable.
    BackendError(LlmBackendError),
}

/// Build a corrective prompt to send on retry after validation failure.
pub fn build_validation_retry_prompt(
    original_prompt: &str,
    errors: &[ValidationError],
    attempt: u32,
    max_attempts: u32,
) -> String {
    let mut prompt = String::new();

    prompt.push_str(&format!(
        "Your previous response (attempt {}/{}) failed validation with the following errors:\n\n",
        attempt, max_attempts
    ));

    for error in errors {
        prompt.push_str(&format!("- {}\n", error));
    }

    prompt.push_str("\nPlease fix these issues and respond with a corrected JSON object. ");
    prompt.push_str("Remember: respond with ONLY valid JSON, no markdown fencing or explanation.\n\n");
    prompt.push_str("Original request:\n");
    prompt.push_str(original_prompt);

    prompt
}

/// Build a recovery prompt for process crash/timeout (re-spawn scenario).
pub fn build_recovery_retry_prompt(
    original_prompt: &str,
    error: &LlmBackendError,
) -> String {
    let mut prompt = String::new();

    prompt.push_str("The previous session was interrupted. ");
    match error {
        LlmBackendError::ProcessCrash { message } => {
            prompt.push_str(&format!("Process crashed: {}. ", message));
        }
        LlmBackendError::Timeout { seconds } => {
            prompt.push_str(&format!("Response timed out after {}s. ", seconds));
        }
        _ => {
            prompt.push_str(&format!("Error: {}. ", error));
        }
    }
    prompt.push_str("Please process this request:\n\n");
    prompt.push_str(original_prompt);

    prompt
}

/// Determine if a backend error is retryable.
pub fn is_retryable(error: &LlmBackendError) -> bool {
    matches!(
        error,
        LlmBackendError::RateLimited { .. }
            | LlmBackendError::ProcessCrash { .. }
            | LlmBackendError::Timeout { .. }
            | LlmBackendError::MalformedResponse { .. }
            | LlmBackendError::NetworkError { .. }
    )
}

/// Calculate backoff duration for rate limiting.
pub fn rate_limit_backoff(retry_after_secs: Option<u64>, attempt: u32) -> std::time::Duration {
    if let Some(secs) = retry_after_secs {
        std::time::Duration::from_secs(secs)
    } else {
        // Exponential backoff: 2^attempt seconds, capped at 60s
        let secs = (2u64.pow(attempt)).min(60);
        std::time::Duration::from_secs(secs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_validation_retry_prompt() {
        let errors = vec![
            ValidationError { step: 3, message: "Invalid bone path 'FakeBone'".to_string() },
            ValidationError { step: 4, message: "Position value 2000 out of range".to_string() },
        ];
        let prompt = build_validation_retry_prompt("Create a walk cycle", &errors, 1, 3);
        assert!(prompt.contains("attempt 1/3"));
        assert!(prompt.contains("FakeBone"));
        assert!(prompt.contains("Position value 2000"));
        assert!(prompt.contains("Create a walk cycle"));
    }

    #[test]
    fn test_build_recovery_prompt_crash() {
        let error = LlmBackendError::ProcessCrash {
            message: "exit code 1".to_string(),
        };
        let prompt = build_recovery_retry_prompt("Create a walk", &error);
        assert!(prompt.contains("interrupted"));
        assert!(prompt.contains("exit code 1"));
        assert!(prompt.contains("Create a walk"));
    }

    #[test]
    fn test_build_recovery_prompt_timeout() {
        let error = LlmBackendError::Timeout { seconds: 120 };
        let prompt = build_recovery_retry_prompt("Make it bouncier", &error);
        assert!(prompt.contains("timed out after 120s"));
    }

    #[test]
    fn test_is_retryable() {
        assert!(is_retryable(&LlmBackendError::RateLimited { retry_after_secs: None }));
        assert!(is_retryable(&LlmBackendError::ProcessCrash { message: "crash".to_string() }));
        assert!(is_retryable(&LlmBackendError::Timeout { seconds: 120 }));
        assert!(is_retryable(&LlmBackendError::MalformedResponse { raw: "bad".to_string() }));
        assert!(is_retryable(&LlmBackendError::NetworkError { message: "dns".to_string() }));
        assert!(!is_retryable(&LlmBackendError::ApiError { status: 401, message: "unauthorized".to_string() }));
    }

    #[test]
    fn test_rate_limit_backoff_with_header() {
        let duration = rate_limit_backoff(Some(10), 1);
        assert_eq!(duration.as_secs(), 10);
    }

    #[test]
    fn test_rate_limit_backoff_exponential() {
        assert_eq!(rate_limit_backoff(None, 1).as_secs(), 2);
        assert_eq!(rate_limit_backoff(None, 2).as_secs(), 4);
        assert_eq!(rate_limit_backoff(None, 3).as_secs(), 8);
    }

    #[test]
    fn test_rate_limit_backoff_capped() {
        assert_eq!(rate_limit_backoff(None, 10).as_secs(), 60);
    }
}
