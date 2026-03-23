use std::collections::HashSet;

use crate::models::*;

/// Validation error with corrective information for LLM retry.
#[derive(Debug, Clone, PartialEq)]
pub struct ValidationError {
    pub step: u8,
    pub message: String,
}

impl std::fmt::Display for ValidationError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "[Step {}] {}", self.step, self.message)
    }
}

/// Result of the full validation pipeline.
pub type ValidationResult = Result<AnimationClip, Vec<ValidationError>>;

/// Result of patch validation.
pub type PatchValidationResult = Result<PatchData, Vec<ValidationError>>;

// --- Step 1: JSON Parse ---

/// Extract JSON from a raw LLM response string.
/// Handles: raw JSON, markdown-fenced JSON, and multiple JSON objects.
pub fn parse_json_from_response(raw: &str) -> Result<serde_json::Value, ValidationError> {
    let trimmed = raw.trim();

    // Try direct parse first
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if val.is_object() {
            return Ok(val);
        }
    }

    // Try extracting from markdown fences
    if let Some(json_str) = extract_from_markdown(trimmed) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(json_str) {
            if val.is_object() {
                return Ok(val);
            }
        }
    }

    // Try finding first { ... } block
    if let Some(json_str) = extract_json_object(trimmed) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(json_str) {
            if val.is_object() {
                return Ok(val);
            }
        }
    }

    Err(ValidationError {
        step: 1,
        message: "Could not parse valid JSON object from response. Expected a JSON object with a \"schema\" field.".to_string(),
    })
}

fn extract_from_markdown(text: &str) -> Option<&str> {
    let start_markers = ["```json\n", "```json\r\n", "```\n", "```\r\n"];
    for marker in &start_markers {
        if let Some(start_idx) = text.find(marker) {
            let content_start = start_idx + marker.len();
            if let Some(end_idx) = text[content_start..].find("```") {
                return Some(&text[content_start..content_start + end_idx]);
            }
        }
    }
    None
}

fn extract_json_object(text: &str) -> Option<&str> {
    let start = text.find('{')?;
    let mut depth = 0i32;
    let mut in_string = false;
    let mut escape = false;

    for (i, ch) in text[start..].char_indices() {
        if escape {
            escape = false;
            continue;
        }
        match ch {
            '\\' if in_string => escape = true,
            '"' => in_string = !in_string,
            '{' if !in_string => depth += 1,
            '}' if !in_string => {
                depth -= 1;
                if depth == 0 {
                    return Some(&text[start..start + i + 1]);
                }
            }
            _ => {}
        }
    }
    None
}

// --- Step 2: Schema Conformance ---

/// Deserialize a JSON value into the appropriate typed struct based on "schema" field.
pub fn deserialize_clip(value: &serde_json::Value) -> Result<AnimationClip, ValidationError> {
    // Check for NaN/Infinity in numeric fields
    check_for_special_floats(value)?;

    serde_json::from_value::<AnimationClip>(value.clone()).map_err(|e| ValidationError {
        step: 2,
        message: format!("Schema conformance failed: {}. Ensure all required fields are present with correct types.", e),
    })
}

pub fn deserialize_patch(value: &serde_json::Value) -> Result<PatchData, ValidationError> {
    check_for_special_floats(value)?;

    serde_json::from_value::<PatchData>(value.clone()).map_err(|e| ValidationError {
        step: 2,
        message: format!("Patch schema conformance failed: {}.", e),
    })
}

fn check_for_special_floats(value: &serde_json::Value) -> Result<(), ValidationError> {
    match value {
        serde_json::Value::Number(n) => {
            if let Some(f) = n.as_f64() {
                if f.is_nan() || f.is_infinite() {
                    return Err(ValidationError {
                        step: 2,
                        message: format!("NaN or Infinity value detected: {}. All numeric values must be finite.", f),
                    });
                }
            }
            Ok(())
        }
        serde_json::Value::Array(arr) => {
            for v in arr {
                check_for_special_floats(v)?;
            }
            Ok(())
        }
        serde_json::Value::Object(map) => {
            for v in map.values() {
                check_for_special_floats(v)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

// --- Step 3: Bone Path Validation ---

pub fn validate_bone_paths(clip: &AnimationClip, valid_paths: &[String]) -> Vec<ValidationError> {
    let path_set: HashSet<&str> = valid_paths.iter().map(|s| s.as_str()).collect();
    let mut errors = Vec::new();

    for curve in &clip.curves {
        if !path_set.contains(curve.bone_path.as_str()) {
            errors.push(ValidationError {
                step: 3,
                message: format!(
                    "Invalid bone path '{}'. Valid paths: [{}]",
                    curve.bone_path,
                    valid_paths.join(", ")
                ),
            });
        }
    }

    errors
}

pub fn validate_patch_bone_paths(patch: &PatchData, valid_paths: &[String]) -> Vec<ValidationError> {
    let path_set: HashSet<&str> = valid_paths.iter().map(|s| s.as_str()).collect();
    let mut errors = Vec::new();

    for curve in &patch.curves {
        if !path_set.contains(curve.bone_path.as_str()) {
            errors.push(ValidationError {
                step: 3,
                message: format!(
                    "Patch contains invalid bone path '{}'. Valid paths: [{}]",
                    curve.bone_path,
                    valid_paths.join(", ")
                ),
            });
        }
    }

    errors
}

// --- Step 4: Value Range Checks ---

pub fn validate_value_ranges(clip: &AnimationClip) -> Vec<ValidationError> {
    let mut errors = Vec::new();

    // Duration
    if clip.duration < 0.01 || clip.duration > 300.0 {
        errors.push(ValidationError {
            step: 4,
            message: format!("Duration {}s out of range. Must be 0.01–300s.", clip.duration),
        });
    }

    // FPS
    if clip.fps < 1 || clip.fps > 120 {
        errors.push(ValidationError {
            step: 4,
            message: format!("FPS {} out of range. Must be 1–120.", clip.fps),
        });
    }

    // Rotation order
    if clip.rotation_order != "ZXY" {
        errors.push(ValidationError {
            step: 4,
            message: "Rotation order must be ZXY.".to_string(),
        });
    }

    // Curves
    for curve in &clip.curves {
        let curve_id = format!("{}.{:?}.{:?}", curve.bone_path, curve.property, curve.axis);
        for kf in &curve.keyframes {
            // Time range
            if kf.t < 0.0 || kf.t > clip.duration {
                errors.push(ValidationError {
                    step: 4,
                    message: format!("Keyframe time {} exceeds clip duration {}.", kf.t, clip.duration),
                });
            }

            // Value ranges per property
            match curve.property {
                CurveProperty::Position => {
                    if kf.v < -1000.0 || kf.v > 1000.0 {
                        errors.push(ValidationError {
                            step: 4,
                            message: format!("Position value {} on '{}' out of range. Must be -1000 to 1000.", kf.v, curve_id),
                        });
                    }
                }
                CurveProperty::Rotation => {
                    if kf.v < -360.0 || kf.v > 360.0 {
                        errors.push(ValidationError {
                            step: 4,
                            message: format!("Rotation value {} on '{}' out of range. Must be -360 to 360 degrees.", kf.v, curve_id),
                        });
                    }
                }
                CurveProperty::Scale => {
                    if kf.v < 0.001 || kf.v > 100.0 {
                        errors.push(ValidationError {
                            step: 4,
                            message: format!("Scale value {} on '{}' out of range. Must be 0.001–100.", kf.v, curve_id),
                        });
                    }
                }
            }

            // Tangent ranges
            if kf.ti < -1e10 || kf.ti > 1e10 {
                errors.push(ValidationError {
                    step: 4,
                    message: format!("In-tangent {} on '{}' out of range.", kf.ti, curve_id),
                });
            }
            if kf.to < -1e10 || kf.to > 1e10 {
                errors.push(ValidationError {
                    step: 4,
                    message: format!("Out-tangent {} on '{}' out of range.", kf.to, curve_id),
                });
            }
        }
    }

    // Events
    if clip.events.len() > 200 {
        errors.push(ValidationError {
            step: 4,
            message: format!("Clip has {} events. Maximum is 200.", clip.events.len()),
        });
    }

    for event in &clip.events {
        if event.t < 0.0 || event.t > clip.duration {
            errors.push(ValidationError {
                step: 4,
                message: format!("Event time {} exceeds clip duration.", event.t),
            });
        }
        if event.name.is_empty() || event.name.len() > 100 {
            errors.push(ValidationError {
                step: 4,
                message: "Event name must be non-empty, max 100 characters.".to_string(),
            });
        }
        if event.float_param < -1e10 || event.float_param > 1e10 {
            errors.push(ValidationError {
                step: 4,
                message: format!("Event float parameter {} out of range.", event.float_param),
            });
        }
    }

    errors
}

// --- Step 5: Structural Consistency ---

pub fn validate_structural_consistency(clip: &AnimationClip) -> Vec<ValidationError> {
    let mut errors = Vec::new();

    // Curve limits
    if clip.curves.len() > 500 {
        errors.push(ValidationError {
            step: 5,
            message: format!("Clip has {} curves. Maximum is 500.", clip.curves.len()),
        });
    }

    // Duplicate curve detection
    let mut seen_curves: HashSet<String> = HashSet::new();
    for curve in &clip.curves {
        let key = format!("{}.{:?}.{:?}", curve.bone_path, curve.property, curve.axis);

        if !seen_curves.insert(key.clone()) {
            errors.push(ValidationError {
                step: 5,
                message: format!("Duplicate curve for '{}'.", key),
            });
        }

        // Keyframe count
        if curve.keyframes.is_empty() {
            errors.push(ValidationError {
                step: 5,
                message: format!("Curve '{}' has no keyframes.", key),
            });
            continue;
        }
        if curve.keyframes.len() > 1000 {
            errors.push(ValidationError {
                step: 5,
                message: format!("Curve '{}' has {} keyframes. Maximum is 1000.", key, curve.keyframes.len()),
            });
        }

        // Keyframes sorted by t
        for i in 1..curve.keyframes.len() {
            if curve.keyframes[i].t < curve.keyframes[i - 1].t {
                errors.push(ValidationError {
                    step: 5,
                    message: format!("Keyframes on '{}' not sorted by time.", key),
                });
                break;
            }
        }

        // Duplicate t values
        let mut seen_times: HashSet<u64> = HashSet::new();
        for kf in &curve.keyframes {
            let t_bits = kf.t.to_bits();
            if !seen_times.insert(t_bits) {
                errors.push(ValidationError {
                    step: 5,
                    message: format!("Duplicate keyframe at t={} on '{}'.", kf.t, key),
                });
            }
        }

        // Last keyframe <= duration
        if let Some(last) = curve.keyframes.last() {
            if last.t > clip.duration {
                errors.push(ValidationError {
                    step: 5,
                    message: format!("Last keyframe at t={} exceeds clip duration {}.", last.t, clip.duration),
                });
            }
        }

        // Loop checks
        if clip.is_loop {
            if let (Some(first), Some(last)) = (curve.keyframes.first(), curve.keyframes.last()) {
                // Last keyframe must be at t=duration
                if (last.t - clip.duration).abs() > 1e-6 {
                    errors.push(ValidationError {
                        step: 5,
                        message: format!(
                            "Loop-enabled clip must have final keyframe at t={}. Curve '{}' ends at t={}.",
                            clip.duration, key, last.t
                        ),
                    });
                }

                // First/last values must match
                if (first.v - last.v).abs() > 1e-6 {
                    errors.push(ValidationError {
                        step: 5,
                        message: format!(
                            "Loop-enabled clip: curve '{}' has first={}, last={}. These must match for seamless looping.",
                            key, first.v, last.v
                        ),
                    });
                }

                // Tangent continuity at loop point
                if (last.to - first.ti).abs() > 1e-6 {
                    errors.push(ValidationError {
                        step: 5,
                        message: format!(
                            "Loop-enabled clip: curve '{}' has discontinuous tangents at loop point. Out-tangent of last keyframe ({}) must equal in-tangent of first keyframe ({}) for smooth looping.",
                            key, last.to, first.ti
                        ),
                    });
                }
            }
        }
    }

    // Events sorted
    for i in 1..clip.events.len() {
        if clip.events[i].t < clip.events[i - 1].t {
            errors.push(ValidationError {
                step: 5,
                message: "Events not sorted by time.".to_string(),
            });
            break;
        }
    }

    errors
}

// --- Full Pipeline ---

/// Run the full 5-step validation pipeline on a clip.
/// `valid_paths` should come from the skeleton's computed valid paths.
pub fn validate_clip(
    raw_response: &str,
    valid_paths: &[String],
) -> ValidationResult {
    // Step 1: JSON parse
    let json_value = parse_json_from_response(raw_response).map_err(|e| vec![e])?;

    // Step 2: Schema conformance
    let clip = deserialize_clip(&json_value).map_err(|e| vec![e])?;

    // Step 3: Bone path validation
    let path_errors = validate_bone_paths(&clip, valid_paths);
    if !path_errors.is_empty() {
        return Err(path_errors);
    }

    // Step 4: Value range checks
    let range_errors = validate_value_ranges(&clip);
    if !range_errors.is_empty() {
        return Err(range_errors);
    }

    // Step 5: Structural consistency
    let structural_errors = validate_structural_consistency(&clip);
    if !structural_errors.is_empty() {
        return Err(structural_errors);
    }

    Ok(clip)
}

/// Validate a patch response.
pub fn validate_patch(
    raw_response: &str,
    valid_paths: &[String],
    existing_clip_ids: &[String],
) -> PatchValidationResult {
    let json_value = parse_json_from_response(raw_response).map_err(|e| vec![e])?;
    let patch = deserialize_patch(&json_value).map_err(|e| vec![e])?;

    // Verify target clip exists
    if !existing_clip_ids.contains(&patch.target_clip) {
        return Err(vec![ValidationError {
            step: 3,
            message: format!(
                "Target clip '{}' does not exist. Available clips: [{}]",
                patch.target_clip,
                existing_clip_ids.join(", ")
            ),
        }]);
    }

    let path_errors = validate_patch_bone_paths(&patch, valid_paths);
    if !path_errors.is_empty() {
        return Err(path_errors);
    }

    // Validate value ranges on patch curves (Steps 4+5 applied to patch data)
    let mut range_errors = Vec::new();
    for curve in &patch.curves {
        let curve_id = format!("{}.{:?}.{:?}", curve.bone_path, curve.property, curve.axis);
        for kf in &curve.keyframes {
            // Negative keyframe time is always invalid.
            // NOTE: Full duration checking (t > clip.duration) requires the caller
            // to use validate_patch_duration() with the target clip's duration.
            if kf.t < 0.0 {
                range_errors.push(ValidationError {
                    step: 4,
                    message: format!(
                        "Patch keyframe time {} on '{}' is negative. Keyframe times must be >= 0.",
                        kf.t, curve_id
                    ),
                });
            }
            match curve.property {
                CurveProperty::Position => {
                    if kf.v < -1000.0 || kf.v > 1000.0 {
                        range_errors.push(ValidationError {
                            step: 4,
                            message: format!("Position value {} on '{}' out of range. Must be -1000 to 1000.", kf.v, curve_id),
                        });
                    }
                }
                CurveProperty::Rotation => {
                    if kf.v < -360.0 || kf.v > 360.0 {
                        range_errors.push(ValidationError {
                            step: 4,
                            message: format!("Rotation value {} on '{}' out of range. Must be -360 to 360 degrees.", kf.v, curve_id),
                        });
                    }
                }
                CurveProperty::Scale => {
                    if kf.v < 0.001 || kf.v > 100.0 {
                        range_errors.push(ValidationError {
                            step: 4,
                            message: format!("Scale value {} on '{}' out of range. Must be 0.001–100.", kf.v, curve_id),
                        });
                    }
                }
            }
            if kf.ti < -1e10 || kf.ti > 1e10 {
                range_errors.push(ValidationError { step: 4, message: format!("In-tangent {} out of range.", kf.ti) });
            }
            if kf.to < -1e10 || kf.to > 1e10 {
                range_errors.push(ValidationError { step: 4, message: format!("Out-tangent {} out of range.", kf.to) });
            }
        }

        // Structural: keyframe sorting, empty curves
        if curve.keyframes.is_empty() {
            range_errors.push(ValidationError { step: 5, message: format!("Patch curve '{}' has no keyframes.", curve_id) });
        }
        for i in 1..curve.keyframes.len() {
            if curve.keyframes[i].t < curve.keyframes[i - 1].t {
                range_errors.push(ValidationError { step: 5, message: format!("Patch keyframes on '{}' not sorted by time.", curve_id) });
                break;
            }
        }
    }

    if !range_errors.is_empty() {
        return Err(range_errors);
    }

    Ok(patch)
}

/// Validate that all patch keyframe times fall within the target clip's duration.
/// This is a supplementary check to be called by the caller after `validate_patch`,
/// once the target clip's duration is known (e.g., after loading the clip from disk).
///
/// Fixes EC-X06: patch merge producing invalid clip when keyframe times exceed duration.
pub fn validate_patch_duration(
    patch_text: &str,
    target_duration: f64,
) -> Result<(), Vec<ValidationError>> {
    let json_value = parse_json_from_response(patch_text).map_err(|e| vec![e])?;
    let patch = deserialize_patch(&json_value).map_err(|e| vec![e])?;

    let mut errors = Vec::new();
    for curve in &patch.curves {
        let curve_id = format!("{}.{:?}.{:?}", curve.bone_path, curve.property, curve.axis);
        for kf in &curve.keyframes {
            if kf.t > target_duration {
                errors.push(ValidationError {
                    step: 4,
                    message: format!(
                        "Patch keyframe time {} on '{}' exceeds target clip duration {}s.",
                        kf.t, curve_id, target_duration
                    ),
                });
            }
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // --- Step 1 Tests ---

    #[test]
    fn test_parse_valid_json() {
        let json = r#"{"schema": "ai-animator-clip-v1", "id": "c_test1"}"#;
        let result = parse_json_from_response(json);
        assert!(result.is_ok());
    }

    #[test]
    fn test_parse_markdown_wrapped_json() {
        let raw = "Here is the animation:\n```json\n{\"schema\": \"test\"}\n```\nEnjoy!";
        let result = parse_json_from_response(raw);
        assert!(result.is_ok());
        assert_eq!(result.unwrap()["schema"], "test");
    }

    #[test]
    fn test_parse_json_with_surrounding_text() {
        let raw = "Sure! Here's the clip:\n{\"schema\": \"test\"}\nHope that helps!";
        let result = parse_json_from_response(raw);
        assert!(result.is_ok());
    }

    #[test]
    fn test_parse_empty_response() {
        let result = parse_json_from_response("");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().step, 1);
    }

    #[test]
    fn test_parse_non_json() {
        let result = parse_json_from_response("This is just text with no JSON.");
        assert!(result.is_err());
    }

    #[test]
    fn test_parse_truncated_json() {
        let result = parse_json_from_response(r#"{"schema": "test", "curves": ["#);
        assert!(result.is_err());
    }

    // --- Step 2 Tests ---

    fn valid_clip_json() -> String {
        serde_json::json!({
            "schema": "ai-animator-clip-v1",
            "id": "c_test1",
            "name": "test",
            "duration": 1.0,
            "fps": 30,
            "loop": false,
            "rotationOrder": "ZXY",
            "curves": [],
            "events": [],
            "_passthrough": null,
            "metadata": {
                "description": "Test",
                "createdBy": "generate",
                "createdAt": "2026-03-20T14:30:00Z",
                "backend": "claude-api"
            }
        }).to_string()
    }

    #[test]
    fn test_deserialize_valid_clip() {
        let value: serde_json::Value = serde_json::from_str(&valid_clip_json()).unwrap();
        let result = deserialize_clip(&value);
        assert!(result.is_ok());
    }

    #[test]
    fn test_deserialize_missing_required_field() {
        let json = serde_json::json!({"schema": "ai-animator-clip-v1"});
        let result = deserialize_clip(&json);
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().step, 2);
    }

    #[test]
    fn test_deserialize_extra_fields_ignored() {
        let mut value: serde_json::Value = serde_json::from_str(&valid_clip_json()).unwrap();
        value["extraField"] = serde_json::json!("ignored");
        let result = deserialize_clip(&value);
        assert!(result.is_ok());
    }

    // --- Step 3 Tests ---

    fn make_clip_with_paths(paths: &[&str]) -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "test".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: false,
            rotation_order: "ZXY".to_string(),
            curves: paths.iter().map(|p| Curve {
                bone_path: p.to_string(),
                property: CurveProperty::Position,
                axis: Axis::Y,
                keyframes: vec![Keyframe { t: 0.0, v: 0.0, ti: 0.0, to: 0.0 }],
            }).collect(),
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: None,
            },
        }
    }

    #[test]
    fn test_valid_bone_paths() {
        let clip = make_clip_with_paths(&["Hips", "Hips/Spine"]);
        let valid = vec!["Hips".to_string(), "Hips/Spine".to_string(), "Hips/Spine/Chest".to_string()];
        assert!(validate_bone_paths(&clip, &valid).is_empty());
    }

    #[test]
    fn test_invalid_bone_path() {
        let clip = make_clip_with_paths(&["Hips", "InvalidBone"]);
        let valid = vec!["Hips".to_string(), "Hips/Spine".to_string()];
        let errors = validate_bone_paths(&clip, &valid);
        assert_eq!(errors.len(), 1);
        assert!(errors[0].message.contains("InvalidBone"));
    }

    // --- Step 4 Tests ---

    fn make_clip_with_values(prop: CurveProperty, values: &[f64]) -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "test".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: false,
            rotation_order: "ZXY".to_string(),
            curves: vec![Curve {
                bone_path: "Hips".to_string(),
                property: prop,
                axis: Axis::Y,
                keyframes: values.iter().enumerate().map(|(i, v)| Keyframe {
                    t: i as f64 * 0.5,
                    v: *v,
                    ti: 0.0,
                    to: 0.0,
                }).collect(),
            }],
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: None,
            },
        }
    }

    #[test]
    fn test_valid_duration() {
        let clip = make_clip_with_values(CurveProperty::Position, &[0.0, 0.0]);
        assert!(validate_value_ranges(&clip).is_empty());
    }

    #[test]
    fn test_invalid_duration_zero() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0]);
        clip.duration = 0.0;
        let errors = validate_value_ranges(&clip);
        assert!(!errors.is_empty());
        assert!(errors[0].message.contains("Duration"));
    }

    #[test]
    fn test_position_out_of_range() {
        let clip = make_clip_with_values(CurveProperty::Position, &[1001.0]);
        let errors = validate_value_ranges(&clip);
        assert!(!errors.is_empty());
        assert!(errors[0].message.contains("Position"));
    }

    #[test]
    fn test_rotation_out_of_range() {
        let clip = make_clip_with_values(CurveProperty::Rotation, &[361.0]);
        let errors = validate_value_ranges(&clip);
        assert!(!errors.is_empty());
        assert!(errors[0].message.contains("Rotation"));
    }

    #[test]
    fn test_scale_out_of_range() {
        let clip = make_clip_with_values(CurveProperty::Scale, &[0.0]);
        let errors = validate_value_ranges(&clip);
        assert!(!errors.is_empty());
        assert!(errors[0].message.contains("Scale"));
    }

    #[test]
    fn test_boundary_values_pass() {
        // Position boundary
        let clip = make_clip_with_values(CurveProperty::Position, &[-1000.0, 1000.0]);
        assert!(validate_value_ranges(&clip).is_empty());

        // Rotation boundary
        let clip = make_clip_with_values(CurveProperty::Rotation, &[-360.0, 360.0]);
        assert!(validate_value_ranges(&clip).is_empty());

        // Scale boundary
        let clip = make_clip_with_values(CurveProperty::Scale, &[0.001, 100.0]);
        assert!(validate_value_ranges(&clip).is_empty());
    }

    #[test]
    fn test_fps_out_of_range() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0]);
        clip.fps = 0;
        let errors = validate_value_ranges(&clip);
        assert!(!errors.is_empty());
        assert!(errors[0].message.contains("FPS"));
    }

    // --- Step 5 Tests ---

    #[test]
    fn test_unsorted_keyframes() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0, 0.0]);
        clip.curves[0].keyframes[0].t = 1.0;
        clip.curves[0].keyframes[1].t = 0.0;
        let errors = validate_structural_consistency(&clip);
        assert!(errors.iter().any(|e| e.message.contains("not sorted")));
    }

    #[test]
    fn test_duplicate_keyframe_time() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0, 0.0]);
        clip.curves[0].keyframes[1].t = 0.0; // same as first
        let errors = validate_structural_consistency(&clip);
        assert!(errors.iter().any(|e| e.message.contains("Duplicate keyframe")));
    }

    #[test]
    fn test_empty_curve_rejected() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[]);
        clip.curves[0].keyframes.clear();
        let errors = validate_structural_consistency(&clip);
        assert!(errors.iter().any(|e| e.message.contains("no keyframes")));
    }

    #[test]
    fn test_too_many_keyframes() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0]);
        clip.duration = 1001.0;
        clip.curves[0].keyframes = (0..1001).map(|i| Keyframe {
            t: i as f64,
            v: 0.0,
            ti: 0.0,
            to: 0.0,
        }).collect();
        let errors = validate_structural_consistency(&clip);
        assert!(errors.iter().any(|e| e.message.contains("Maximum is 1000")));
    }

    #[test]
    fn test_loop_mismatch_rejected() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0, 1.0]);
        clip.is_loop = true;
        clip.curves[0].keyframes[1].t = 1.0;
        // first v=0.0, last v=1.0 → mismatch
        let errors = validate_structural_consistency(&clip);
        assert!(errors.iter().any(|e| e.message.contains("must match")));
    }

    #[test]
    fn test_loop_tangent_discontinuity() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0, 0.0]);
        clip.is_loop = true;
        clip.curves[0].keyframes[1].t = 1.0;
        clip.curves[0].keyframes[0].ti = 1.0;
        clip.curves[0].keyframes[1].to = 2.0; // doesn't match first.ti
        let errors = validate_structural_consistency(&clip);
        assert!(errors.iter().any(|e| e.message.contains("discontinuous tangents")));
    }

    #[test]
    fn test_valid_loop_clip() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.5, 0.5]);
        clip.is_loop = true;
        clip.curves[0].keyframes[0].t = 0.0;
        clip.curves[0].keyframes[0].ti = 0.0;
        clip.curves[0].keyframes[0].to = 0.0;
        clip.curves[0].keyframes[1].t = 1.0;
        clip.curves[0].keyframes[1].ti = 0.0;
        clip.curves[0].keyframes[1].to = 0.0;
        let errors = validate_structural_consistency(&clip);
        assert!(errors.is_empty(), "Expected no errors, got: {:?}", errors);
    }

    #[test]
    fn test_duplicate_curve_rejected() {
        let mut clip = make_clip_with_values(CurveProperty::Position, &[0.0]);
        clip.curves.push(clip.curves[0].clone());
        let errors = validate_structural_consistency(&clip);
        assert!(errors.iter().any(|e| e.message.contains("Duplicate curve")));
    }

    // --- Full Pipeline Test ---

    #[test]
    fn test_full_pipeline_valid() {
        let json = valid_clip_json();
        let valid_paths: Vec<String> = vec![];
        let result = validate_clip(&json, &valid_paths);
        assert!(result.is_ok());
    }

    #[test]
    fn test_full_pipeline_invalid_json() {
        let result = validate_clip("not json", &[]);
        assert!(result.is_err());
        assert_eq!(result.unwrap_err()[0].step, 1);
    }

    // --- Patch Validation ---

    #[test]
    fn test_patch_target_clip_missing() {
        let patch_json = serde_json::json!({
            "schema": "ai-animator-patch-v1",
            "targetClip": "c_nonexistent",
            "curves": [],
            "metadata": {
                "description": "test",
                "createdBy": "tweak",
                "createdAt": "2026-03-20T14:30:00Z"
            }
        }).to_string();

        let result = validate_patch(&patch_json, &[], &["c_existing".to_string()]);
        assert!(result.is_err());
        assert!(result.unwrap_err()[0].message.contains("does not exist"));
    }

    #[test]
    fn test_patch_negative_keyframe_time() {
        let patch_json = serde_json::json!({
            "schema": "ai-animator-patch-v1",
            "targetClip": "c_clip1",
            "curves": [{
                "bonePath": "Hips",
                "property": "position",
                "axis": "y",
                "keyframes": [
                    {"t": -0.5, "v": 1.0, "ti": 0.0, "to": 0.0}
                ]
            }],
            "metadata": {
                "description": "test",
                "createdBy": "tweak",
                "createdAt": "2026-03-20T14:30:00Z"
            }
        }).to_string();

        let result = validate_patch(
            &patch_json,
            &["Hips".to_string()],
            &["c_clip1".to_string()],
        );
        assert!(result.is_err());
        let errors = result.unwrap_err();
        assert!(errors.iter().any(|e| e.message.contains("negative")));
    }

    #[test]
    fn test_patch_keyframe_exceeds_duration() {
        let patch_json = serde_json::json!({
            "schema": "ai-animator-patch-v1",
            "targetClip": "c_clip1",
            "curves": [{
                "bonePath": "Hips",
                "property": "position",
                "axis": "y",
                "keyframes": [
                    {"t": 0.0, "v": 0.0, "ti": 0.0, "to": 0.0},
                    {"t": 2.5, "v": 1.0, "ti": 0.0, "to": 0.0}
                ]
            }],
            "metadata": {
                "description": "test",
                "createdBy": "tweak",
                "createdAt": "2026-03-20T14:30:00Z"
            }
        }).to_string();

        // Target clip has duration 2.0, but patch has keyframe at t=2.5
        let result = validate_patch_duration(&patch_json, 2.0);
        assert!(result.is_err());
        let errors = result.unwrap_err();
        assert!(errors.iter().any(|e| e.message.contains("exceeds target clip duration")));
    }

    #[test]
    fn test_patch_keyframe_within_duration() {
        let patch_json = serde_json::json!({
            "schema": "ai-animator-patch-v1",
            "targetClip": "c_clip1",
            "curves": [{
                "bonePath": "Hips",
                "property": "position",
                "axis": "y",
                "keyframes": [
                    {"t": 0.0, "v": 0.0, "ti": 0.0, "to": 0.0},
                    {"t": 1.5, "v": 1.0, "ti": 0.0, "to": 0.0}
                ]
            }],
            "metadata": {
                "description": "test",
                "createdBy": "tweak",
                "createdAt": "2026-03-20T14:30:00Z"
            }
        }).to_string();

        // Target clip has duration 2.0, all keyframes within range
        let result = validate_patch_duration(&patch_json, 2.0);
        assert!(result.is_ok());
    }
}
