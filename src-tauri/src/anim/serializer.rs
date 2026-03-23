use std::fmt::Write;

use crate::models::*;

/// Serialize an AnimationClip to Unity .anim YAML format.
pub fn serialize_anim(clip: &AnimationClip) -> Result<String, String> {
    let mut output = String::new();

    // YAML header
    writeln!(output, "%YAML 1.1").unwrap();
    writeln!(output, "%TAG !u! tag:unity3d.com,2011:").unwrap();
    writeln!(output, "--- !u!74 &7400000").unwrap();
    writeln!(output, "AnimationClip:").unwrap();
    writeln!(output, "  m_ObjectHideFlags: 0").unwrap();
    writeln!(output, "  m_CorrespondingSourceObject: {{fileID: 0}}").unwrap();
    writeln!(output, "  m_PrefabInstance: {{fileID: 0}}").unwrap();
    writeln!(output, "  m_PrefabAsset: {{fileID: 0}}").unwrap();
    writeln!(output, "  m_Name: {}", clip.name).unwrap();
    writeln!(output, "  serializedVersion: 7").unwrap();
    writeln!(output, "  m_Legacy: 0").unwrap();
    writeln!(output, "  m_Compressed: 0").unwrap();
    writeln!(output, "  m_UseHighQualityCurve: 1").unwrap();

    // Rotation curves (passthrough or empty — we use Euler)
    write_passthrough_section(&mut output, clip, "m_RotationCurves");
    write_passthrough_section(&mut output, clip, "m_CompressedRotationCurves");

    // Euler curves
    let euler_curves: Vec<&Curve> = clip.curves.iter()
        .filter(|c| c.property == CurveProperty::Rotation)
        .collect();
    write_curve_section(&mut output, "m_EulerCurves", &euler_curves, "localEulerAnglesRaw")?;

    // Position curves
    let pos_curves: Vec<&Curve> = clip.curves.iter()
        .filter(|c| c.property == CurveProperty::Position)
        .collect();
    write_curve_section(&mut output, "m_PositionCurves", &pos_curves, "m_LocalPosition")?;

    // Scale curves
    let scale_curves: Vec<&Curve> = clip.curves.iter()
        .filter(|c| c.property == CurveProperty::Scale)
        .collect();
    write_curve_section(&mut output, "m_ScaleCurves", &scale_curves, "m_LocalScale")?;

    // Float curves (passthrough or empty)
    write_passthrough_section(&mut output, clip, "m_FloatCurves");

    // PPtrCurves (passthrough or empty)
    write_passthrough_section(&mut output, clip, "m_PPtrCurves");

    // Sample rate and wrap mode
    writeln!(output, "  m_SampleRate: {}", clip.fps).unwrap();
    writeln!(output, "  m_WrapMode: {}", if clip.is_loop { 2 } else { 0 }).unwrap();

    // Bounds
    writeln!(output, "  m_Bounds:").unwrap();
    writeln!(output, "    m_Center: {{x: 0, y: 0, z: 0}}").unwrap();
    writeln!(output, "    m_Extent: {{x: 0, y: 0, z: 0}}").unwrap();

    // Events
    write_events(&mut output, &clip.events)?;

    Ok(output)
}

fn write_curve_section(
    output: &mut String,
    section_name: &str,
    curves: &[&Curve],
    unity_attribute_prefix: &str,
) -> Result<(), String> {
    if curves.is_empty() {
        writeln!(output, "  {}: []", section_name).unwrap();
        return Ok(());
    }

    writeln!(output, "  {}:", section_name).unwrap();

    for curve in curves {
        let axis_suffix = match curve.axis {
            Axis::X => ".x",
            Axis::Y => ".y",
            Axis::Z => ".z",
            Axis::W => ".w",
        };
        let attribute = format!("{}{}", unity_attribute_prefix, axis_suffix);

        writeln!(output, "  - curve:").unwrap();
        writeln!(output, "      serializedVersion: 2").unwrap();
        writeln!(output, "      m_Curve:").unwrap();

        for kf in &curve.keyframes {
            writeln!(output, "      - serializedVersion: 3").unwrap();
            writeln!(output, "        time: {}", format_f64(kf.t)).unwrap();
            writeln!(output, "        value: {}", format_f64(kf.v)).unwrap();
            writeln!(output, "        inSlope: {}", format_f64(kf.ti)).unwrap();
            writeln!(output, "        outSlope: {}", format_f64(kf.to)).unwrap();
            writeln!(output, "        tangentMode: 0").unwrap();
            writeln!(output, "        weightedMode: 0").unwrap();
            writeln!(output, "        inWeight: 0.33333334").unwrap();
            writeln!(output, "        outWeight: 0.33333334").unwrap();
        }

        writeln!(output, "      m_PreInfinity: 2").unwrap();
        writeln!(output, "      m_PostInfinity: 2").unwrap();
        writeln!(output, "      m_RotationOrder: 4").unwrap();
        // bone_path is already in Unity binding format (e.g. "Hips/Spine/Chest") — no conversion needed
        writeln!(output, "    path: {}", curve.bone_path).unwrap();
        writeln!(output, "    attribute: {}", attribute).unwrap();
    }

    Ok(())
}

fn write_events(output: &mut String, events: &[AnimationEvent]) -> Result<(), String> {
    if events.is_empty() {
        writeln!(output, "  m_Events: []").unwrap();
        return Ok(());
    }

    writeln!(output, "  m_Events:").unwrap();
    for event in events {
        writeln!(output, "  - time: {}", format_f64(event.t)).unwrap();
        writeln!(output, "    functionName: {}", event.name).unwrap();
        writeln!(output, "    data: {}", event.string_param).unwrap();
        writeln!(output, "    objectReferenceParameter: {{fileID: 0}}").unwrap();
        writeln!(output, "    floatParameter: {}", format_f64(event.float_param)).unwrap();
        writeln!(output, "    intParameter: {}", event.int_param).unwrap();
        writeln!(output, "    messageOptions: 0").unwrap();
    }

    Ok(())
}

fn write_passthrough_section(output: &mut String, clip: &AnimationClip, section_name: &str) {
    // Check if passthrough data contains this section
    if let Some(ref passthrough) = clip._passthrough {
        if let Some(sections) = passthrough.get("rawSections") {
            if let Some(content) = sections.get(section_name) {
                if let Some(s) = content.as_str() {
                    writeln!(output, "{}", s).unwrap();
                    return;
                }
            }
        }
    }
    writeln!(output, "  {}: []", section_name).unwrap();
}

/// Format f64 for Unity YAML output.
/// Uses sufficient precision to avoid data loss.
fn format_f64(v: f64) -> String {
    if v == 0.0 {
        "0".to_string()
    } else if v == v.floor() && v.abs() < 1e15 {
        format!("{}", v as i64)
    } else {
        // Use enough precision for lossless round-trip
        format!("{}", v)
    }
}

/// Generate a deterministic GUID from a clip ID.
/// Used as Unity's internal file identifier.
pub fn deterministic_guid(clip_id: &str) -> String {
    // Simple hash-based GUID generation
    let mut hash: u128 = 0;
    for byte in clip_id.bytes() {
        hash = hash.wrapping_mul(31).wrapping_add(byte as u128);
    }
    format!("{:032x}", hash)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_clip() -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "test_clip".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: true,
            rotation_order: "ZXY".to_string(),
            curves: vec![
                Curve {
                    bone_path: "Hips".to_string(),
                    property: CurveProperty::Position,
                    axis: Axis::Y,
                    keyframes: vec![
                        Keyframe { t: 0.0, v: 0.95, ti: 0.0, to: 0.5 },
                        Keyframe { t: 0.5, v: 0.97, ti: 0.0, to: -0.5 },
                        Keyframe { t: 1.0, v: 0.95, ti: 0.0, to: 0.0 },
                    ],
                },
                Curve {
                    bone_path: "Hips/Spine".to_string(),
                    property: CurveProperty::Rotation,
                    axis: Axis::Z,
                    keyframes: vec![
                        Keyframe { t: 0.0, v: -10.0, ti: 0.0, to: 2.5 },
                        Keyframe { t: 1.0, v: -10.0, ti: -2.5, to: 0.0 },
                    ],
                },
            ],
            events: vec![
                AnimationEvent {
                    t: 0.25,
                    name: "PlayFootstep".to_string(),
                    int_param: 0,
                    float_param: 0.0,
                    string_param: "".to_string(),
                },
            ],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "Test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: None,
            },
        }
    }

    #[test]
    fn test_serialize_produces_valid_yaml() {
        let clip = sample_clip();
        let output = serialize_anim(&clip).unwrap();

        assert!(output.starts_with("%YAML 1.1"));
        assert!(output.contains("AnimationClip:"));
        assert!(output.contains("m_Name: test_clip"));
    }

    #[test]
    fn test_serialize_wrap_mode() {
        let clip = sample_clip();
        let output = serialize_anim(&clip).unwrap();
        assert!(output.contains("m_WrapMode: 2"), "Loop clip should have WrapMode 2");

        let mut non_loop = sample_clip();
        non_loop.is_loop = false;
        let output = serialize_anim(&non_loop).unwrap();
        assert!(output.contains("m_WrapMode: 0"), "Non-loop clip should have WrapMode 0");
    }

    #[test]
    fn test_serialize_sample_rate() {
        let clip = sample_clip();
        let output = serialize_anim(&clip).unwrap();
        assert!(output.contains("m_SampleRate: 30"));
    }

    #[test]
    fn test_serialize_position_curves() {
        let clip = sample_clip();
        let output = serialize_anim(&clip).unwrap();
        assert!(output.contains("m_PositionCurves:"));
        assert!(output.contains("path: Hips"));
        assert!(output.contains("m_LocalPosition.y"));
    }

    #[test]
    fn test_serialize_euler_curves() {
        let clip = sample_clip();
        let output = serialize_anim(&clip).unwrap();
        assert!(output.contains("m_EulerCurves:"));
        assert!(output.contains("path: Hips/Spine"));
        assert!(output.contains("localEulerAnglesRaw.z"));
    }

    #[test]
    fn test_serialize_events() {
        let clip = sample_clip();
        let output = serialize_anim(&clip).unwrap();
        assert!(output.contains("m_Events:"));
        assert!(output.contains("functionName: PlayFootstep"));
    }

    #[test]
    fn test_serialize_empty_sections() {
        let mut clip = sample_clip();
        clip.curves.clear();
        clip.events.clear();
        let output = serialize_anim(&clip).unwrap();
        assert!(output.contains("m_PositionCurves: []"));
        assert!(output.contains("m_EulerCurves: []"));
        assert!(output.contains("m_ScaleCurves: []"));
        assert!(output.contains("m_Events: []"));
    }

    #[test]
    fn test_tangent_values_in_output() {
        let clip = sample_clip();
        let output = serialize_anim(&clip).unwrap();
        // Check that tangent values are written
        assert!(output.contains("inSlope:"));
        assert!(output.contains("outSlope:"));
    }

    #[test]
    fn test_format_f64() {
        assert_eq!(format_f64(0.0), "0");
        assert_eq!(format_f64(1.0), "1");
        assert_eq!(format_f64(0.5), "0.5");
        assert_eq!(format_f64(-10.0), "-10");
        assert_eq!(format_f64(0.95), "0.95");
    }

    #[test]
    fn test_deterministic_guid() {
        let guid1 = deterministic_guid("c_test1");
        let guid2 = deterministic_guid("c_test1");
        let guid3 = deterministic_guid("c_test2");

        assert_eq!(guid1, guid2, "Same input should produce same GUID");
        assert_ne!(guid1, guid3, "Different inputs should produce different GUIDs");
        assert_eq!(guid1.len(), 32, "GUID should be 32 hex chars");
    }

    #[test]
    fn test_round_trip_basic() {
        use crate::anim::parser::parse_anim;

        let clip = sample_clip();
        let anim_output = serialize_anim(&clip).unwrap();

        // Re-import
        let reimported = parse_anim(&anim_output, "c_test1").unwrap();

        // Core fields preserved
        assert_eq!(reimported.name, clip.name);
        assert_eq!(reimported.fps, clip.fps);
        assert_eq!(reimported.is_loop, clip.is_loop);

        // Curve count preserved (position + rotation)
        assert_eq!(reimported.curves.len(), clip.curves.len(),
            "Curve count mismatch: expected {}, got {}", clip.curves.len(), reimported.curves.len());

        // Event count preserved
        assert_eq!(reimported.events.len(), clip.events.len());

        // Tangent values preserved (lossless)
        for (orig, reimp) in clip.curves.iter().zip(reimported.curves.iter()) {
            assert_eq!(orig.bone_path, reimp.bone_path);
            assert_eq!(orig.keyframes.len(), reimp.keyframes.len());
            for (ok, rk) in orig.keyframes.iter().zip(reimp.keyframes.iter()) {
                assert!((ok.t - rk.t).abs() < 1e-10, "Time mismatch: {} vs {}", ok.t, rk.t);
                assert!((ok.v - rk.v).abs() < 1e-10, "Value mismatch: {} vs {}", ok.v, rk.v);
                assert!((ok.ti - rk.ti).abs() < 1e-10, "In-tangent mismatch: {} vs {}", ok.ti, rk.ti);
                assert!((ok.to - rk.to).abs() < 1e-10, "Out-tangent mismatch: {} vs {}", ok.to, rk.to);
            }
        }
    }
}
