use std::collections::HashSet;
use std::path::Path;

use sha2::{Sha256, Digest};

use crate::anim::serializer::serialize_anim;
use crate::models::AnimationClip;

/// Generate a deterministic GUID from a clip ID using SHA-256.
///
/// Returns the first 32 hex characters of the SHA-256 hash, providing
/// collision-resistant, deterministic identifiers suitable for Unity
/// .meta files. Replaces the previous weak polynomial hash.
pub fn deterministic_guid_sha256(clip_id: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(clip_id.as_bytes());
    let result = hasher.finalize();
    // Take first 16 bytes (32 hex chars) to match Unity's 32-char GUID format
    let hex: String = result.iter().take(16).map(|b| format!("{:02x}", b)).collect();
    hex
}

/// Export multiple clips to .anim files in the given directory.
///
/// For each clip:
/// 1. Serialize to Unity .anim YAML (passthrough data merged automatically by serializer)
/// 2. Write .anim file (atomic: tmp + rename)
/// 3. Write .anim.meta file with deterministic GUID (atomic: tmp + rename)
///
/// Deduplicates filenames when multiple clips share the same name.
/// Returns the list of exported .anim file paths.
pub fn export_clips_to_dir(
    clips: &[AnimationClip],
    target_dir: &Path,
) -> Result<Vec<String>, String> {
    std::fs::create_dir_all(target_dir)
        .map_err(|e| format!("Failed to create export directory: {}", e))?;

    let mut exported_paths = Vec::new();
    let mut used_names: HashSet<String> = HashSet::new();

    for clip in clips {
        let base_name = sanitize_filename(&clip.name);
        let file_name = deduplicate_name(&base_name, &used_names);
        used_names.insert(file_name.clone());

        let anim_path = target_dir.join(format!("{}.anim", file_name));
        let meta_path = target_dir.join(format!("{}.anim.meta", file_name));

        // Serialize clip to .anim YAML
        let anim_content = serialize_anim(clip)?;

        // Write .anim file (atomic: tmp + rename)
        let tmp_path = target_dir.join(format!("{}.anim.tmp", file_name));
        std::fs::write(&tmp_path, &anim_content)
            .map_err(|e| format!("Failed to write {}: {}", anim_path.display(), e))?;
        std::fs::rename(&tmp_path, &anim_path)
            .map_err(|e| format!("Failed to finalize {}: {}", anim_path.display(), e))?;

        // Write .anim.meta file with deterministic GUID (atomic: tmp + rename)
        let guid = deterministic_guid_sha256(&clip.id);
        let meta_content = generate_meta_file(&guid);
        let meta_tmp = target_dir.join(format!("{}.anim.meta.tmp", file_name));
        std::fs::write(&meta_tmp, &meta_content)
            .map_err(|e| format!("Failed to write {}: {}", meta_path.display(), e))?;
        std::fs::rename(&meta_tmp, &meta_path)
            .map_err(|e| format!("Failed to finalize {}: {}", meta_path.display(), e))?;

        exported_paths.push(anim_path.to_string_lossy().to_string());
    }

    Ok(exported_paths)
}

/// Deduplicate a filename by appending _2, _3, etc. if already used.
fn deduplicate_name(base: &str, used: &HashSet<String>) -> String {
    if !used.contains(base) {
        return base.to_string();
    }
    let mut counter = 2;
    loop {
        let candidate = format!("{}_{}", base, counter);
        if !used.contains(&candidate) {
            return candidate;
        }
        counter += 1;
    }
}

/// Generate a Unity .anim.meta file with a deterministic GUID.
fn generate_meta_file(guid: &str) -> String {
    format!(
        "fileFormatVersion: 2\nguid: {}\nNativeFormatImporter:\n  externalObjects: {{}}\n  mainObjectFileID: 7400000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n",
        guid
    )
}

/// Sanitize a clip name for use as a filename.
/// Replaces filesystem-unsafe chars with underscores.
fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect::<String>()
        .trim()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::*;

    fn sample_clip(id: &str, name: &str) -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: id.to_string(),
            name: name.to_string(),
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
                    Keyframe { t: 1.0, v: 0.95, ti: 0.0, to: 0.0 },
                ],
            }],
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "Test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-22T10:00:00Z".to_string(),
                backend: None,
            },
        }
    }

    #[test]
    fn test_export_single_clip() {
        let dir = tempfile::tempdir().unwrap();
        let clip = sample_clip("c_test1", "walk-cycle");
        let paths = export_clips_to_dir(&[clip], dir.path()).unwrap();

        assert_eq!(paths.len(), 1);
        assert!(dir.path().join("walk-cycle.anim").exists());
        assert!(dir.path().join("walk-cycle.anim.meta").exists());

        let content = std::fs::read_to_string(dir.path().join("walk-cycle.anim")).unwrap();
        assert!(content.starts_with("%YAML 1.1"));
        assert!(content.contains("m_Name: walk-cycle"));
    }

    #[test]
    fn test_export_multi_clip() {
        let dir = tempfile::tempdir().unwrap();
        let clips = vec![
            sample_clip("c_test1", "walk"),
            sample_clip("c_test2", "run"),
            sample_clip("c_test3", "idle"),
        ];
        let paths = export_clips_to_dir(&clips, dir.path()).unwrap();

        assert_eq!(paths.len(), 3);
        assert!(dir.path().join("walk.anim").exists());
        assert!(dir.path().join("run.anim").exists());
        assert!(dir.path().join("idle.anim").exists());
    }

    #[test]
    fn test_export_deterministic_guid() {
        let dir = tempfile::tempdir().unwrap();
        let clip = sample_clip("c_test1", "walk");
        export_clips_to_dir(&[clip], dir.path()).unwrap();

        let meta = std::fs::read_to_string(dir.path().join("walk.anim.meta")).unwrap();
        let expected_guid = deterministic_guid_sha256("c_test1");
        assert!(meta.contains(&expected_guid));

        // Re-export should produce same GUID
        let clip2 = sample_clip("c_test1", "walk");
        let dir2 = tempfile::tempdir().unwrap();
        export_clips_to_dir(&[clip2], dir2.path()).unwrap();
        let meta2 = std::fs::read_to_string(dir2.path().join("walk.anim.meta")).unwrap();
        assert_eq!(meta, meta2, "Re-export should produce identical meta file");
    }

    #[test]
    fn test_export_loop_mode_mapping() {
        let dir = tempfile::tempdir().unwrap();
        let mut clip = sample_clip("c_test1", "walk");
        clip.is_loop = true;
        export_clips_to_dir(&[clip], dir.path()).unwrap();
        let content = std::fs::read_to_string(dir.path().join("walk.anim")).unwrap();
        assert!(content.contains("m_WrapMode: 2"), "Loop clip should have WrapMode 2");

        let dir2 = tempfile::tempdir().unwrap();
        let mut clip2 = sample_clip("c_test2", "attack");
        clip2.is_loop = false;
        export_clips_to_dir(&[clip2], dir2.path()).unwrap();
        let content2 = std::fs::read_to_string(dir2.path().join("attack.anim")).unwrap();
        assert!(content2.contains("m_WrapMode: 0"), "Non-loop clip should have WrapMode 0");
    }

    #[test]
    fn test_export_passthrough_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let mut clip = sample_clip("c_test1", "walk");
        clip._passthrough = Some(serde_json::json!({
            "rawSections": {
                "m_FloatCurves": "  m_FloatCurves:\n  - curve:\n      serializedVersion: 2\n      m_Curve: []\n    attribute: blendShape.smile\n    path: Body"
            }
        }));
        export_clips_to_dir(&[clip], dir.path()).unwrap();

        let content = std::fs::read_to_string(dir.path().join("walk.anim")).unwrap();
        assert!(content.contains("blendShape.smile"), "Passthrough float curves should be preserved");
    }

    #[test]
    fn test_export_round_trip() {
        use crate::anim::parser::parse_anim;

        let dir = tempfile::tempdir().unwrap();
        let clip = sample_clip("c_test1", "walk");
        export_clips_to_dir(&[clip.clone()], dir.path()).unwrap();

        let content = std::fs::read_to_string(dir.path().join("walk.anim")).unwrap();
        let reimported = parse_anim(&content, "c_reimport").unwrap();

        assert_eq!(reimported.name, clip.name);
        assert_eq!(reimported.fps, clip.fps);
        assert_eq!(reimported.is_loop, clip.is_loop);
        assert_eq!(reimported.curves.len(), clip.curves.len());

        for (orig, reimp) in clip.curves.iter().zip(reimported.curves.iter()) {
            assert_eq!(orig.bone_path, reimp.bone_path);
            assert_eq!(orig.property, reimp.property);
            assert_eq!(orig.axis, reimp.axis);
            for (ok, rk) in orig.keyframes.iter().zip(reimp.keyframes.iter()) {
                assert!((ok.t - rk.t).abs() < 1e-10, "Time mismatch");
                assert!((ok.v - rk.v).abs() < 1e-10, "Value mismatch");
                assert!((ok.ti - rk.ti).abs() < 1e-10, "In-tangent mismatch");
                assert!((ok.to - rk.to).abs() < 1e-10, "Out-tangent mismatch");
            }
        }
    }

    #[test]
    fn test_sanitize_filename() {
        assert_eq!(sanitize_filename("walk-cycle"), "walk-cycle");
        assert_eq!(sanitize_filename("my:clip"), "my_clip");
        assert_eq!(sanitize_filename("test/path"), "test_path");
        assert_eq!(sanitize_filename("a*b?c"), "a_b_c");
    }

    #[test]
    fn test_export_no_tmp_file_remains() {
        let dir = tempfile::tempdir().unwrap();
        let clip = sample_clip("c_test1", "walk");
        export_clips_to_dir(&[clip], dir.path()).unwrap();

        assert!(!dir.path().join("walk.anim.tmp").exists(), "Temp file should be cleaned up");
    }

    #[test]
    fn test_export_fps_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let mut clip = sample_clip("c_test1", "walk");
        clip.fps = 60;
        export_clips_to_dir(&[clip], dir.path()).unwrap();
        let content = std::fs::read_to_string(dir.path().join("walk.anim")).unwrap();
        assert!(content.contains("m_SampleRate: 60"));
    }

    #[test]
    fn test_export_duplicate_names_deduplicated() {
        let dir = tempfile::tempdir().unwrap();
        let clips = vec![
            sample_clip("c_test1", "walk"),
            sample_clip("c_test2", "walk"),
            sample_clip("c_test3", "walk"),
        ];
        let paths = export_clips_to_dir(&clips, dir.path()).unwrap();
        assert_eq!(paths.len(), 3);
        assert!(dir.path().join("walk.anim").exists());
        assert!(dir.path().join("walk_2.anim").exists());
        assert!(dir.path().join("walk_3.anim").exists());
    }

    #[test]
    fn test_export_meta_no_tmp_remains() {
        let dir = tempfile::tempdir().unwrap();
        let clip = sample_clip("c_test1", "walk");
        export_clips_to_dir(&[clip], dir.path()).unwrap();
        assert!(!dir.path().join("walk.anim.meta.tmp").exists(), "Meta temp file should be cleaned up");
    }

    #[test]
    fn test_export_bone_path_in_output() {
        let dir = tempfile::tempdir().unwrap();
        let mut clip = sample_clip("c_test1", "walk");
        clip.curves.push(Curve {
            bone_path: "Hips/Spine/Chest/LeftShoulder".to_string(),
            property: CurveProperty::Rotation,
            axis: Axis::Z,
            keyframes: vec![
                Keyframe { t: 0.0, v: 0.0, ti: 0.0, to: 0.0 },
            ],
        });
        export_clips_to_dir(&[clip], dir.path()).unwrap();
        let content = std::fs::read_to_string(dir.path().join("walk.anim")).unwrap();
        assert!(content.contains("path: Hips/Spine/Chest/LeftShoulder"));
    }
}
