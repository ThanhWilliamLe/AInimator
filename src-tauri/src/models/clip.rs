use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Keyframe {
    pub t: f64,
    pub v: f64,
    #[serde(default)]
    pub ti: f64,
    #[serde(default)]
    pub to: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Curve {
    pub bone_path: String,
    pub property: CurveProperty,
    pub axis: Axis,
    pub keyframes: Vec<Keyframe>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum CurveProperty {
    Position,
    Rotation,
    Scale,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Axis {
    X,
    Y,
    Z,
    W,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnimationEvent {
    pub t: f64,
    pub name: String,
    #[serde(default)]
    pub int_param: i32,
    #[serde(default)]
    pub float_param: f64,
    #[serde(default)]
    pub string_param: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClipMetadata {
    #[serde(default)]
    pub description: String,
    pub created_by: CreatedBy,
    #[serde(default)]
    pub source_prompt: Option<String>,
    #[serde(default)]
    pub parent_clip: Option<String>,
    pub created_at: String,
    pub backend: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum CreatedBy {
    Generate,
    Tweak,
    Vary,
    Import,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnimationClip {
    pub schema: String,
    pub id: String,
    pub name: String,
    pub duration: f64,
    pub fps: u32,
    #[serde(rename = "loop")]
    pub is_loop: bool,
    #[serde(default = "default_rotation_order")]
    pub rotation_order: String,
    pub curves: Vec<Curve>,
    #[serde(default)]
    pub events: Vec<AnimationEvent>,
    #[serde(default, rename = "_passthrough")]
    pub _passthrough: Option<serde_json::Value>,
    pub metadata: ClipMetadata,
}

fn default_rotation_order() -> String {
    "ZXY".to_string()
}

impl AnimationClip {
    pub fn schema_version() -> &'static str {
        "ai-animator-clip-v1"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_clip() -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_k7x2m".to_string(),
            name: "walk-confident".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: true,
            rotation_order: "ZXY".to_string(),
            curves: vec![Curve {
                bone_path: "Hips".to_string(),
                property: CurveProperty::Position,
                axis: Axis::Y,
                keyframes: vec![
                    Keyframe { t: 0.0, v: 0.95, ti: 0.0, to: 0.0 },
                    Keyframe { t: 0.5, v: 0.97, ti: 0.0, to: 0.0 },
                    Keyframe { t: 1.0, v: 0.95, ti: 0.0, to: 0.0 },
                ],
            }],
            events: vec![AnimationEvent {
                t: 0.25,
                name: "PlayFootstep".to_string(),
                int_param: 0,
                float_param: 0.0,
                string_param: "".to_string(),
            }],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "Test clip".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: Some("test prompt".to_string()),
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: Some("claude-api".to_string()),
            },
        }
    }

    #[test]
    fn test_serde_roundtrip() {
        let clip = sample_clip();
        let json = serde_json::to_string_pretty(&clip).unwrap();
        let deserialized: AnimationClip = serde_json::from_str(&json).unwrap();
        assert_eq!(clip, deserialized);
    }

    #[test]
    fn test_loop_field_serializes_as_loop() {
        let clip = sample_clip();
        let json = serde_json::to_string(&clip).unwrap();
        assert!(json.contains("\"loop\":true"), "Expected 'loop' key in JSON");
        assert!(!json.contains("\"is_loop\""), "Should not contain 'is_loop'");
    }

    #[test]
    fn test_passthrough_null_serialized() {
        let clip = sample_clip();
        let json = serde_json::to_string(&clip).unwrap();
        // Per spec, _passthrough should be present as null with underscore prefix
        assert!(json.contains("\"_passthrough\":null"), "Should serialize as _passthrough: null, got: {}", json);
    }

    #[test]
    fn test_passthrough_present() {
        let mut clip = sample_clip();
        clip._passthrough = Some(serde_json::json!({"blendShapes": [1, 2, 3]}));
        let json = serde_json::to_string_pretty(&clip).unwrap();
        let deserialized: AnimationClip = serde_json::from_str(&json).unwrap();
        assert_eq!(clip._passthrough, deserialized._passthrough);
    }

    #[test]
    fn test_default_rotation_order() {
        let json = r#"{
            "schema": "ai-animator-clip-v1",
            "id": "c_test1",
            "name": "test",
            "duration": 1.0,
            "fps": 30,
            "loop": false,
            "curves": [],
            "metadata": {
                "description": "",
                "createdBy": "import",
                "createdAt": "2026-03-20T14:30:00Z"
            }
        }"#;
        let clip: AnimationClip = serde_json::from_str(json).unwrap();
        assert_eq!(clip.rotation_order, "ZXY");
    }

    #[test]
    fn test_curve_property_enum() {
        let json = r#"{"bonePath":"Hips","property":"position","axis":"y","keyframes":[]}"#;
        let curve: Curve = serde_json::from_str(json).unwrap();
        assert_eq!(curve.property, CurveProperty::Position);
    }
}
