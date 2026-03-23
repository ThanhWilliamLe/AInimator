use std::collections::HashMap;

use crate::models::*;

/// Parse a Unity .anim file content into an AnimationClip.
pub fn parse_anim(content: &str, clip_id: &str) -> Result<AnimationClip, String> {
    let lines: Vec<&str> = content.lines().collect();

    if lines.is_empty() {
        return Err("Empty .anim file".to_string());
    }

    let name = find_field(&lines, "m_Name:")
        .unwrap_or_else(|| "imported".to_string());
    let sample_rate = find_field_f64(&lines, "m_SampleRate:").unwrap_or(30.0);
    let wrap_mode = find_field_i32(&lines, "m_WrapMode:").unwrap_or(0);
    let is_loop = wrap_mode == 2;

    let mut curves = Vec::new();

    parse_curve_section(&lines, "m_PositionCurves:", CurveProperty::Position, &mut curves)?;

    let has_euler = parse_curve_section(&lines, "m_EulerCurves:", CurveProperty::Rotation, &mut curves)?;
    if !has_euler {
        // Quaternion fallback is deferred — just log it
        let _ = find_section_start(&lines, "m_RotationCurves:");
    }

    parse_curve_section(&lines, "m_ScaleCurves:", CurveProperty::Scale, &mut curves)?;

    let events = parse_events(&lines)?;

    let duration = curves.iter()
        .flat_map(|c| c.keyframes.iter())
        .map(|kf| kf.t)
        .fold(0.0f64, f64::max)
        .max(0.01);

    let passthrough = capture_passthrough(&lines, &[
        "m_FloatCurves:", "m_PPtrCurves:", "m_CompressedRotationCurves:",
    ]);
    let passthrough_value = if passthrough.is_empty() {
        None
    } else {
        Some(serde_json::json!({ "rawSections": passthrough }))
    };

    let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

    Ok(AnimationClip {
        schema: "ai-animator-clip-v1".to_string(),
        id: clip_id.to_string(),
        name,
        duration,
        fps: sample_rate.round() as u32,
        is_loop,
        rotation_order: "ZXY".to_string(),
        curves,
        events,
        _passthrough: passthrough_value,
        metadata: ClipMetadata {
            description: "Imported from .anim file".to_string(),
            created_by: CreatedBy::Import,
            source_prompt: None,
            parent_clip: None,
            created_at: now,
            backend: None,
        },
    })
}

fn find_field(lines: &[&str], prefix: &str) -> Option<String> {
    for line in lines {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            return Some(rest.trim().to_string());
        }
    }
    None
}

fn find_field_f64(lines: &[&str], prefix: &str) -> Option<f64> {
    find_field(lines, prefix)?.parse().ok()
}

fn find_field_i32(lines: &[&str], prefix: &str) -> Option<i32> {
    find_field(lines, prefix)?.parse().ok()
}

fn parse_curve_section(
    lines: &[&str],
    section_name: &str,
    property: CurveProperty,
    curves: &mut Vec<Curve>,
) -> Result<bool, String> {
    let section_start = match find_section_start(lines, section_name) {
        Some(idx) => idx,
        None => return Ok(false),
    };

    if lines[section_start].trim().ends_with("[]") {
        return Ok(false);
    }

    let section_end = find_section_end(lines, section_start);
    let mut found = false;
    let mut i = section_start + 1;

    while i < section_end {
        let trimmed = lines[i].trim();
        if trimmed.starts_with("- curve:") {
            let curve_end = find_curve_end(lines, i, section_end);
            let curve_lines = &lines[i..curve_end];

            if let Some(parsed) = parse_single_curve(curve_lines, &property)? {
                curves.push(parsed);
                found = true;
            }
            i = curve_end;
        } else {
            i += 1;
        }
    }

    Ok(found)
}

fn parse_single_curve(lines: &[&str], property: &CurveProperty) -> Result<Option<Curve>, String> {
    let bone_path = match find_field_in_slice(lines, "path:") {
        Some(p) => p,
        None => return Ok(None),
    };

    let keyframes = parse_keyframes(lines)?;
    if keyframes.is_empty() {
        return Ok(None);
    }

    let attribute = find_field_in_slice(lines, "attribute:");
    let axis = match attribute.as_deref() {
        Some(attr) => axis_from_attribute(attr),
        None => Axis::X,
    };

    Ok(Some(Curve {
        bone_path,
        property: property.clone(),
        axis,
        keyframes,
    }))
}

fn axis_from_attribute(attribute: &str) -> Axis {
    let lower = attribute.to_lowercase();
    if lower.ends_with(".x") {
        Axis::X
    } else if lower.ends_with(".y") {
        Axis::Y
    } else if lower.ends_with(".z") {
        Axis::Z
    } else if lower.ends_with(".w") {
        Axis::W
    } else if let Ok(idx) = attribute.parse::<usize>() {
        match idx {
            0 => Axis::X,
            1 => Axis::Y,
            2 => Axis::Z,
            3 => Axis::W,
            _ => Axis::X,
        }
    } else {
        Axis::X
    }
}

fn parse_keyframes(lines: &[&str]) -> Result<Vec<Keyframe>, String> {
    let mut keyframes = Vec::new();

    let start = match find_field_index(lines, "m_Curve:") {
        Some(idx) => idx,
        None => return Ok(keyframes),
    };

    if lines[start].trim().ends_with("[]") {
        return Ok(keyframes);
    }

    let mut i = start + 1;
    while i < lines.len() {
        let trimmed = lines[i].trim();

        if trimmed.starts_with("- serializedVersion:") || trimmed.starts_with("- time:") {
            let kf_end = find_keyframe_end(lines, i);
            let kf_lines = &lines[i..kf_end];

            let time = find_field_f64_in_slice(kf_lines, "time:").unwrap_or(0.0);
            let value = find_field_f64_in_slice(kf_lines, "value:").unwrap_or(0.0);
            let in_slope = find_field_f64_in_slice(kf_lines, "inSlope:").unwrap_or(0.0);
            let out_slope = find_field_f64_in_slice(kf_lines, "outSlope:").unwrap_or(0.0);

            keyframes.push(Keyframe {
                t: time,
                v: value,
                ti: in_slope,
                to: out_slope,
            });
            i = kf_end;
        } else if !trimmed.is_empty()
            && !trimmed.starts_with('-')
            && indent_level(lines[i]) <= indent_level(lines[start])
        {
            break;
        } else {
            i += 1;
        }
    }

    Ok(keyframes)
}

fn parse_events(lines: &[&str]) -> Result<Vec<AnimationEvent>, String> {
    let mut events = Vec::new();

    let section_start = match find_section_start(lines, "m_Events:") {
        Some(idx) => idx,
        None => return Ok(events),
    };

    if lines[section_start].trim().ends_with("[]") {
        return Ok(events);
    }

    let section_end = find_section_end(lines, section_start);
    let mut i = section_start + 1;

    while i < section_end {
        let trimmed = lines[i].trim();
        if trimmed.starts_with("- time:") {
            let event_end = find_event_end(lines, i, section_end);
            let event_lines = &lines[i..event_end];

            events.push(AnimationEvent {
                t: find_field_f64_in_slice(event_lines, "time:").unwrap_or(0.0),
                name: find_field_in_slice(event_lines, "functionName:").unwrap_or_default(),
                int_param: find_field_in_slice(event_lines, "intParameter:")
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0),
                float_param: find_field_f64_in_slice(event_lines, "floatParameter:").unwrap_or(0.0),
                string_param: find_field_in_slice(event_lines, "stringParameter:").unwrap_or_default(),
            });
            i = event_end;
        } else {
            i += 1;
        }
    }

    Ok(events)
}

fn capture_passthrough(lines: &[&str], section_names: &[&str]) -> HashMap<String, String> {
    let mut passthrough = HashMap::new();

    for section_name in section_names {
        if let Some(start) = find_section_start(lines, section_name) {
            let end = find_section_end(lines, start);
            if end > start {
                let section_content: String = lines[start..end].to_vec().join("\n");
                if !section_content.trim().ends_with("[]") {
                    passthrough.insert(section_name.to_string(), section_content);
                }
            }
        }
    }

    passthrough
}

// --- Helper functions ---

fn find_section_start(lines: &[&str], section_name: &str) -> Option<usize> {
    lines.iter().position(|l| l.trim().starts_with(section_name))
}

fn find_section_end(lines: &[&str], start: usize) -> usize {
    let start_indent = indent_level(lines[start]);
    for (i, line) in lines.iter().enumerate().skip(start + 1) {
        if line.trim().is_empty() {
            continue;
        }
        let indent = indent_level(line);
        if indent <= start_indent && !line.trim().starts_with('-') {
            return i;
        }
    }
    lines.len()
}

fn find_curve_end(lines: &[&str], start: usize, section_end: usize) -> usize {
    for (i, line) in lines.iter().enumerate().take(section_end).skip(start + 1) {
        if line.trim().starts_with("- curve:") {
            return i;
        }
    }
    section_end
}

fn find_keyframe_end(lines: &[&str], start: usize) -> usize {
    let start_indent = indent_level(lines[start]);
    for (i, line) in lines.iter().enumerate().skip(start + 1) {
        let trimmed = line.trim();
        if trimmed.starts_with("- serializedVersion:") || trimmed.starts_with("- time:") {
            return i;
        }
        let indent = indent_level(line);
        if indent <= start_indent && !trimmed.is_empty() {
            return i;
        }
    }
    lines.len()
}

fn find_event_end(lines: &[&str], start: usize, section_end: usize) -> usize {
    for (i, line) in lines.iter().enumerate().take(section_end).skip(start + 1) {
        if line.trim().starts_with("- time:") {
            return i;
        }
    }
    section_end
}

fn find_field_index(lines: &[&str], field: &str) -> Option<usize> {
    lines.iter().position(|l| l.trim().starts_with(field))
}

fn find_field_in_slice(lines: &[&str], field: &str) -> Option<String> {
    for line in lines {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix(field) {
            return Some(rest.trim().to_string());
        }
    }
    None
}

fn find_field_f64_in_slice(lines: &[&str], field: &str) -> Option<f64> {
    let value_str = find_field_in_slice(lines, field)?;
    let cleaned = value_str.replace("{x:", "").replace('}', "");
    cleaned.trim().parse().ok()
}

fn indent_level(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIMPLE_ANIM: &str = r#"%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
--- !u!74 &7400000
AnimationClip:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: simple_walk
  serializedVersion: 7
  m_Legacy: 0
  m_Compressed: 0
  m_UseHighQualityCurve: 1
  m_RotationCurves: []
  m_CompressedRotationCurves: []
  m_EulerCurves: []
  m_PositionCurves:
  - curve:
      serializedVersion: 2
      m_Curve:
      - serializedVersion: 3
        time: 0
        value: 0.95
        inSlope: 0
        outSlope: 0.5
        tangentMode: 0
      - serializedVersion: 3
        time: 0.5
        value: 0.97
        inSlope: 0
        outSlope: -0.5
        tangentMode: 0
      - serializedVersion: 3
        time: 1
        value: 0.95
        inSlope: 0
        outSlope: 0
        tangentMode: 0
      m_PreInfinity: 2
      m_PostInfinity: 2
      m_RotationOrder: 4
    path: Hips
    attribute: localPosition.y
  m_ScaleCurves: []
  m_FloatCurves: []
  m_PPtrCurves: []
  m_SampleRate: 30
  m_WrapMode: 2
  m_Bounds:
    m_Center: {x: 0, y: 0, z: 0}
    m_Extent: {x: 0, y: 0, z: 0}
  m_Events: []
"#;

    #[test]
    fn test_parse_simple_anim() {
        let clip = parse_anim(SIMPLE_ANIM, "c_test1").unwrap();
        assert_eq!(clip.name, "simple_walk");
        assert_eq!(clip.fps, 30);
        assert!(clip.is_loop);
        assert!(!clip.curves.is_empty());
    }

    #[test]
    fn test_parse_keyframes() {
        let clip = parse_anim(SIMPLE_ANIM, "c_test1").unwrap();
        let hips_curve = clip.curves.iter()
            .find(|c| c.bone_path == "Hips")
            .expect("Should have Hips curve");
        assert_eq!(hips_curve.keyframes.len(), 3);
        assert_eq!(hips_curve.keyframes[0].v, 0.95);
        assert_eq!(hips_curve.keyframes[1].v, 0.97);
        assert_eq!(hips_curve.keyframes[2].v, 0.95);
        assert_eq!(hips_curve.axis, Axis::Y);
    }

    #[test]
    fn test_tangent_preservation() {
        let clip = parse_anim(SIMPLE_ANIM, "c_test1").unwrap();
        let curve = &clip.curves[0];
        assert_eq!(curve.keyframes[0].to, 0.5); // outSlope
        assert_eq!(curve.keyframes[1].to, -0.5);
    }

    #[test]
    fn test_parse_loop_detection() {
        let clip = parse_anim(SIMPLE_ANIM, "c_test1").unwrap();
        assert!(clip.is_loop);
    }

    #[test]
    fn test_parse_empty_file() {
        assert!(parse_anim("", "c_test1").is_err());
    }

    #[test]
    fn test_parse_metadata() {
        let clip = parse_anim(SIMPLE_ANIM, "c_test1").unwrap();
        assert_eq!(clip.metadata.created_by, CreatedBy::Import);
        assert_eq!(clip.id, "c_test1");
    }
}
