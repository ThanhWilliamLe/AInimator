use rand::Rng;

const BASE36_CHARS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
const ID_LEN: usize = 5;

fn random_base36(len: usize) -> String {
    let mut rng = rand::rng();
    let mut result = String::with_capacity(len);
    for _ in 0..len {
        let idx = rng.random_range(0..36usize);
        result.push(BASE36_CHARS[idx] as char);
    }
    result
}

/// Generate a new entity ID with the given prefix.
/// Format: `{prefix}_{5-char-base36}` (e.g., `c_k7x2m`)
pub fn generate_id(prefix: &str) -> String {
    format!("{}_{}", prefix, random_base36(ID_LEN))
}

pub fn generate_clip_id() -> String {
    generate_id("c")
}

pub fn generate_skeleton_id() -> String {
    generate_id("s")
}

pub fn generate_snapshot_id() -> String {
    generate_id("n")
}

pub fn generate_request_id() -> String {
    generate_id("r")
}

pub fn generate_project_id() -> String {
    generate_id("p")
}

/// Validate that an ID matches the expected format: `{prefix}_{5 base36 chars}`
pub fn is_valid_id(id: &str, expected_prefix: &str) -> bool {
    let parts: Vec<&str> = id.splitn(2, '_').collect();
    if parts.len() != 2 {
        return false;
    }
    if parts[0] != expected_prefix {
        return false;
    }
    let suffix = parts[1];
    suffix.len() == ID_LEN && suffix.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn test_clip_id_format() {
        let id = generate_clip_id();
        assert!(id.starts_with("c_"), "Expected c_ prefix, got: {}", id);
        assert_eq!(id.len(), 7); // "c_" + 5 chars
        assert!(is_valid_id(&id, "c"));
    }

    #[test]
    fn test_all_prefixes() {
        assert!(generate_clip_id().starts_with("c_"));
        assert!(generate_skeleton_id().starts_with("s_"));
        assert!(generate_snapshot_id().starts_with("n_"));
        assert!(generate_request_id().starts_with("r_"));
        assert!(generate_project_id().starts_with("p_"));
    }

    #[test]
    fn test_uniqueness_low_collisions() {
        let mut ids = HashSet::new();
        for _ in 0..10_000 {
            let id = generate_clip_id();
            ids.insert(id);
        }
        // With proper RNG and 60M combinations, birthday paradox gives ~0.08% collision rate
        // for 10K samples. Allow up to 3 collisions.
        assert!(ids.len() >= 9_997, "Too many collisions: {} unique out of 10000", ids.len());
    }

    #[test]
    fn test_base36_chars_only() {
        for _ in 0..100 {
            let id = generate_clip_id();
            let suffix = &id[2..]; // skip "c_"
            for c in suffix.chars() {
                assert!(
                    c.is_ascii_lowercase() || c.is_ascii_digit(),
                    "Invalid char '{}' in ID: {}",
                    c,
                    id
                );
            }
        }
    }

    #[test]
    fn test_validation() {
        assert!(is_valid_id("c_k7x2m", "c"));
        assert!(is_valid_id("s_9bq4f", "s"));
        assert!(is_valid_id("n_3mp8w", "n"));

        assert!(!is_valid_id("c_k7x2m", "s")); // wrong prefix
        assert!(!is_valid_id("k7x2m", "c")); // no prefix
        assert!(!is_valid_id("c_k7x2", "c")); // too short
        assert!(!is_valid_id("c_k7x2mm", "c")); // too long
        assert!(!is_valid_id("c_K7X2M", "c")); // uppercase
        assert!(!is_valid_id("", "c")); // empty
    }
}
