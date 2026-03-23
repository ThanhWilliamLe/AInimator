use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StyleProfile {
    pub version: u32,
    pub summary: String,
    pub tags: Vec<String>,
    pub metrics: HashMap<String, String>,
    pub reference_clips: Vec<String>,
    pub analyzed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContextReferences {
    pub clips: Vec<String>,
    pub updated_at: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_style_profile_roundtrip() {
        let mut metrics = HashMap::new();
        metrics.insert("avgTransitionSpeed".into(), "fast".into());
        metrics.insert("verticalBounce".into(), "minimal".into());

        let profile = StyleProfile {
            version: 1,
            summary: "Quick transitions, grounded movement".to_string(),
            tags: vec!["snappy timing".into(), "grounded".into()],
            metrics,
            reference_clips: vec!["c_k7x2m".into(), "c_p3n8q".into()],
            analyzed_at: "2026-03-20T10:30:00Z".to_string(),
        };

        let json = serde_json::to_string_pretty(&profile).unwrap();
        let deserialized: StyleProfile = serde_json::from_str(&json).unwrap();
        assert_eq!(profile, deserialized);
    }

    #[test]
    fn test_context_references_roundtrip() {
        let refs = ContextReferences {
            clips: vec!["c_k7x2m".into(), "c_p3n8q".into()],
            updated_at: "2026-03-20T10:30:00Z".to_string(),
        };

        let json = serde_json::to_string_pretty(&refs).unwrap();
        let deserialized: ContextReferences = serde_json::from_str(&json).unwrap();
        assert_eq!(refs, deserialized);
    }
}
