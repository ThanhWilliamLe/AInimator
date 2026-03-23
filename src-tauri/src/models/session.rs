use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionHistory {
    pub clip_id: String,
    pub clip_name: String,
    pub turns: Vec<SessionTurn>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionTurn {
    pub role: TurnRole,
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub clip_id: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum TurnRole {
    User,
    Assistant,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_session_roundtrip() {
        let session = SessionHistory {
            clip_id: "c_k7x2m".to_string(),
            clip_name: "walk-confident".to_string(),
            turns: vec![
                SessionTurn {
                    role: TurnRole::User,
                    content: Some("confident walk cycle".to_string()),
                    action: None,
                    clip_id: None,
                    summary: None,
                    timestamp: "2026-03-20T10:01:00Z".to_string(),
                },
                SessionTurn {
                    role: TurnRole::Assistant,
                    content: None,
                    action: Some("generate".to_string()),
                    clip_id: Some("c_k7x2m".to_string()),
                    summary: Some("Generated 1s walk loop".to_string()),
                    timestamp: "2026-03-20T10:01:15Z".to_string(),
                },
            ],
        };

        let json = serde_json::to_string_pretty(&session).unwrap();
        let deserialized: SessionHistory = serde_json::from_str(&json).unwrap();
        assert_eq!(session, deserialized);
    }
}
