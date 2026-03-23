use serde::{Deserialize, Serialize};

use super::clip::{ClipMetadata, Curve};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PatchData {
    pub schema: String,
    pub target_clip: String,
    pub curves: Vec<Curve>,
    pub metadata: ClipMetadata,
}

impl PatchData {
    pub fn schema_version() -> &'static str {
        "ai-animator-patch-v1"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::clip::{Axis, CreatedBy, CurveProperty, Keyframe};

    #[test]
    fn test_patch_serde_roundtrip() {
        let patch = PatchData {
            schema: "ai-animator-patch-v1".to_string(),
            target_clip: "c_k7x2m".to_string(),
            curves: vec![Curve {
                bone_path: "Hips/Spine/Chest/LeftShoulder/LeftUpperArm".to_string(),
                property: CurveProperty::Rotation,
                axis: Axis::Z,
                keyframes: vec![
                    Keyframe { t: 0.0, v: -5.0, ti: 0.0, to: 1.25 },
                    Keyframe { t: 0.5, v: 5.0, ti: 1.25, to: -1.25 },
                    Keyframe { t: 1.0, v: -5.0, ti: -1.25, to: 0.0 },
                ],
            }],
            metadata: ClipMetadata {
                description: "Reduced arm swing by 50%".to_string(),
                created_by: CreatedBy::Tweak,
                source_prompt: Some("reduce the arm swing by half".to_string()),
                parent_clip: None,
                created_at: "2026-03-20T14:35:00Z".to_string(),
                backend: Some("claude-api".to_string()),
            },
        };

        let json = serde_json::to_string_pretty(&patch).unwrap();
        let deserialized: PatchData = serde_json::from_str(&json).unwrap();
        assert_eq!(patch, deserialized);
    }
}
