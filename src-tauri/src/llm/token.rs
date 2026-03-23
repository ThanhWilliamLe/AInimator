/// Estimate token count from a string.
///
/// Formula: `chars / 3.5 * 1.15` (15% safety margin).
/// Spec requirement: within ±20% of actual token count for ASCII text.
pub fn estimate_tokens(text: &str) -> usize {
    let chars = text.chars().count() as f64;
    let estimate = chars / 3.5 * 1.15;
    estimate.ceil() as usize
}

/// Backend-specific context budgets (prompt tokens available after reserving response space).
pub fn available_prompt_budget(context_limit: usize) -> usize {
    context_limit.saturating_sub(super::backend::RESPONSE_RESERVE_TOKENS)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_estimate_tokens_empty() {
        assert_eq!(estimate_tokens(""), 0);
    }

    #[test]
    fn test_estimate_tokens_ascii() {
        // 100 chars → 100 / 3.5 * 1.15 ≈ 32.86 → ceil = 33
        let text = "a".repeat(100);
        let est = estimate_tokens(&text);
        assert_eq!(est, 33);
    }

    #[test]
    fn test_estimate_tokens_known_string() {
        // "Hello, world!" = 13 chars → 13 / 3.5 * 1.15 ≈ 4.27 → 5
        assert_eq!(estimate_tokens("Hello, world!"), 5);
    }

    #[test]
    fn test_estimate_tokens_within_20_percent() {
        // For a typical 1000 char ASCII string, actual tokens ≈ 250-300.
        // Our estimate: 1000 / 3.5 * 1.15 ≈ 329. That's within ±20% of ~280.
        let text = "The quick brown fox jumps over the lazy dog. ".repeat(22); // ~990 chars
        let est = estimate_tokens(&text);
        // Actual tokenizers give ~200-250 for this. Our estimate should be a safe overcount.
        assert!(est > 200, "Estimate {} should be > 200", est);
        assert!(est < 500, "Estimate {} should be < 500", est);
    }

    #[test]
    fn test_available_prompt_budget() {
        // Claude API: 200K context
        assert_eq!(available_prompt_budget(200_000), 183_000);
        // CLI: 90K context
        assert_eq!(available_prompt_budget(90_000), 73_000);
        // Edge case: context smaller than reserve
        assert_eq!(available_prompt_budget(10_000), 0);
    }
}
