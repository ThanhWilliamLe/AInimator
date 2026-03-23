use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use crate::models::*;

/// Check whether an I/O error indicates the disk is full.
///
/// Uses raw OS error codes since `ErrorKind::StorageFull` is not yet stable:
/// - Unix: 28 (ENOSPC)
/// - Windows: 112 (ERROR_DISK_FULL)
fn is_disk_full(err: &std::io::Error) -> bool {
    match err.raw_os_error() {
        Some(28) => true,   // Unix ENOSPC
        Some(112) => true,  // Windows ERROR_DISK_FULL
        _ => false,
    }
}

/// Write data to a file atomically: write to `.tmp` suffix, then rename.
pub fn atomic_write(path: &Path, data: &[u8]) -> Result<(), String> {
    let tmp_path = PathBuf::from(format!("{}.tmp", path.display()));
    fs::write(&tmp_path, data).map_err(|e| {
        if is_disk_full(&e) {
            format!(
                "Failed to write temp file {:?}: Disk may be full. Free space and try again. ({})",
                tmp_path, e
            )
        } else {
            format!("Failed to write temp file {:?}: {}", tmp_path, e)
        }
    })?;
    fs::rename(&tmp_path, path).map_err(|e| format!("Failed to rename {:?} to {:?}: {}", tmp_path, path, e))?;
    Ok(())
}

/// Write a serde-serializable value to a JSON file atomically.
fn write_json<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let json = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Serialization failed: {}", e))?;
    atomic_write(path, json.as_bytes())
}

/// Read and deserialize a JSON file.
fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T, String> {
    let data = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read {:?}: {}", path, e))?;
    serde_json::from_str(&data)
        .map_err(|e| format!("Failed to parse {:?}: {}", path, e))
}

/// Create a new project folder structure.
pub fn create_project(base_path: &Path, name: &str) -> Result<ProjectSettings, String> {
    let dirs = ["model", "clips", "context", "versions", "sessions"];
    for dir in &dirs {
        let dir_path = base_path.join(dir);
        fs::create_dir_all(&dir_path)
            .map_err(|e| format!("Failed to create directory {:?}: {}", dir_path, e))?;
    }

    let settings = ProjectSettings {
        name: name.to_string(),
        created_at: iso_now(),
        settings: AppSettings {
            active_backend: "claude-api".to_string(),
            default_export_format: "anim".to_string(),
            preview_fps: 30,
            preview_loop: true,
            context_persistence: "project".to_string(),
        },
        ui: UiState::default(),
    };

    write_json(&base_path.join("project.json"), &settings)?;
    Ok(settings)
}

/// Load all project data from disk.
pub fn load_project(base_path: &Path) -> Result<ProjectState, String> {
    let settings: ProjectSettings = read_json(&base_path.join("project.json"))?;

    let skeleton = {
        let path = base_path.join("model").join("skeleton.json");
        if path.exists() {
            Some(read_json::<Skeleton>(&path)?)
        } else {
            None
        }
    };

    let clips = load_all_clips(&base_path.join("clips"))?;
    let sessions = load_all_sessions(&base_path.join("sessions"))?;

    let style_profile = {
        let path = base_path.join("context").join("style-profile.json");
        if path.exists() {
            Some(read_json::<StyleProfile>(&path)?)
        } else {
            None
        }
    };

    let context_refs = {
        let path = base_path.join("context").join("references.json");
        if path.exists() {
            Some(read_json::<ContextReferences>(&path)?)
        } else {
            None
        }
    };

    Ok(ProjectState {
        settings,
        skeleton,
        clips,
        sessions,
        style_profile,
        context_refs,
        project_path: base_path.to_path_buf(),
    })
}

/// Save project settings to disk.
pub fn save_project_settings(base_path: &Path, settings: &ProjectSettings) -> Result<(), String> {
    write_json(&base_path.join("project.json"), settings)
}

/// Save a clip to disk.
pub fn save_clip(base_path: &Path, clip: &AnimationClip) -> Result<(), String> {
    let path = base_path.join("clips").join(format!("{}.json", clip.id));
    write_json(&path, clip)
}

/// Delete a clip and its associated version/session data.
pub fn delete_clip(base_path: &Path, clip_id: &str) -> Result<(), String> {
    let clip_path = base_path.join("clips").join(format!("{}.json", clip_id));
    if clip_path.exists() {
        fs::remove_file(&clip_path)
            .map_err(|e| format!("Failed to delete clip file: {}", e))?;
    }

    let version_dir = base_path.join("versions").join(clip_id);
    if version_dir.exists() {
        fs::remove_dir_all(&version_dir)
            .map_err(|e| format!("Failed to delete version data: {}", e))?;
    }

    let session_path = base_path.join("sessions").join(format!("{}.json", clip_id));
    if session_path.exists() {
        fs::remove_file(&session_path)
            .map_err(|e| format!("Failed to delete session file: {}", e))?;
    }

    Ok(())
}

/// Duplicate a clip with a new ID.
pub fn duplicate_clip(base_path: &Path, clip: &AnimationClip, new_name: Option<&str>) -> Result<AnimationClip, String> {
    let mut new_clip = clip.clone();
    new_clip.id = generate_clip_id();
    new_clip.name = new_name
        .map(|n| n.to_string())
        .unwrap_or_else(|| format!("{} (copy)", clip.name));
    new_clip.metadata.created_at = iso_now();
    save_clip(base_path, &new_clip)?;
    Ok(new_clip)
}

/// Rename a clip.
pub fn rename_clip(base_path: &Path, clip_id: &str, new_name: &str) -> Result<(), String> {
    let path = base_path.join("clips").join(format!("{}.json", clip_id));
    let mut clip: AnimationClip = read_json(&path)?;
    clip.name = new_name.to_string();
    write_json(&path, &clip)
}

/// Import skeleton data and persist to model/skeleton.json.
pub fn import_skeleton(base_path: &Path, mut skeleton: Skeleton) -> Result<Skeleton, String> {
    skeleton.compute_valid_paths();
    skeleton.bone_count = skeleton.bones.len();
    let path = base_path.join("model").join("skeleton.json");
    write_json(&path, &skeleton)?;
    Ok(skeleton)
}

/// Save bone mapping to the skeleton file.
pub fn save_bone_mapping(base_path: &Path, mapping: HashMap<String, String>) -> Result<(), String> {
    let path = base_path.join("model").join("skeleton.json");
    let mut skeleton: Skeleton = read_json(&path)?;
    // Update per-bone mappedName fields
    for bone in &mut skeleton.bones {
        bone.mapped_name = mapping.get(&bone.name).cloned();
    }
    skeleton.bone_mapping = mapping;
    write_json(&path, &skeleton)
}

/// Save bone descriptions to the skeleton file.
pub fn describe_bones(base_path: &Path, descriptions: HashMap<String, String>) -> Result<(), String> {
    let path = base_path.join("model").join("skeleton.json");
    let mut skeleton: Skeleton = read_json(&path)?;
    for bone in &mut skeleton.bones {
        bone.description = descriptions.get(&bone.name).cloned();
    }
    write_json(&path, &skeleton)
}

/// Save a session history to disk.
pub fn save_session(base_path: &Path, session: &SessionHistory) -> Result<(), String> {
    let path = base_path.join("sessions").join(format!("{}.json", session.clip_id));
    write_json(&path, session)
}

// --- Helpers ---

fn load_all_clips(clips_dir: &Path) -> Result<Vec<AnimationClip>, String> {
    let mut clips = Vec::new();
    if !clips_dir.exists() {
        return Ok(clips);
    }
    let entries = fs::read_dir(clips_dir)
        .map_err(|e| format!("Failed to read clips directory: {}", e))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read dir entry: {}", e))?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json") {
            let clip: AnimationClip = read_json(&path)?;
            clips.push(clip);
        }
    }
    Ok(clips)
}

fn load_all_sessions(sessions_dir: &Path) -> Result<HashMap<String, SessionHistory>, String> {
    let mut sessions = HashMap::new();
    if !sessions_dir.exists() {
        return Ok(sessions);
    }
    let entries = fs::read_dir(sessions_dir)
        .map_err(|e| format!("Failed to read sessions directory: {}", e))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read dir entry: {}", e))?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json") {
            let session: SessionHistory = read_json(&path)?;
            sessions.insert(session.clip_id.clone(), session);
        }
    }
    Ok(sessions)
}

/// Get current time as ISO 8601 string.
fn iso_now() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// Full project state loaded from disk.
pub struct ProjectState {
    pub settings: ProjectSettings,
    pub skeleton: Option<Skeleton>,
    pub clips: Vec<AnimationClip>,
    pub sessions: HashMap<String, SessionHistory>,
    pub style_profile: Option<StyleProfile>,
    pub context_refs: Option<ContextReferences>,
    pub project_path: PathBuf,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    fn temp_dir() -> TempDir {
        tempfile::tempdir().expect("Failed to create temp dir")
    }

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
                description: "Test clip".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: Some("claude-api".to_string()),
            },
        }
    }

    #[test]
    fn test_create_project() {
        let dir = temp_dir();
        let path = dir.path();
        let settings = create_project(path, "Test Project").unwrap();

        assert_eq!(settings.name, "Test Project");
        assert!(path.join("project.json").exists());
        assert!(path.join("model").is_dir());
        assert!(path.join("clips").is_dir());
        assert!(path.join("context").is_dir());
        assert!(path.join("versions").is_dir());
        assert!(path.join("sessions").is_dir());
    }

    #[test]
    fn test_create_project_iso_timestamp() {
        let dir = temp_dir();
        let settings = create_project(dir.path(), "Test").unwrap();
        // Should be ISO 8601 format like "2026-03-21T15:30:00Z"
        assert!(settings.created_at.contains('T'), "Timestamp should be ISO 8601: {}", settings.created_at);
        assert!(settings.created_at.ends_with('Z'), "Timestamp should end with Z: {}", settings.created_at);
    }

    #[test]
    fn test_save_and_load_clip() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let clip = sample_clip("c_test1", "walk");
        save_clip(path, &clip).unwrap();

        let loaded = load_project(path).unwrap();
        assert_eq!(loaded.clips.len(), 1);
        assert_eq!(loaded.clips[0], clip);
    }

    #[test]
    fn test_delete_clip() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let clip = sample_clip("c_test1", "walk");
        save_clip(path, &clip).unwrap();
        assert!(path.join("clips/c_test1.json").exists());

        delete_clip(path, "c_test1").unwrap();
        assert!(!path.join("clips/c_test1.json").exists());
    }

    #[test]
    fn test_duplicate_clip() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let clip = sample_clip("c_test1", "walk");
        save_clip(path, &clip).unwrap();

        let dup = duplicate_clip(path, &clip, Some("walk-v2")).unwrap();
        assert_ne!(dup.id, clip.id);
        assert_eq!(dup.name, "walk-v2");

        let loaded = load_project(path).unwrap();
        assert_eq!(loaded.clips.len(), 2);
    }

    #[test]
    fn test_rename_clip() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let clip = sample_clip("c_test1", "walk");
        save_clip(path, &clip).unwrap();

        rename_clip(path, "c_test1", "run").unwrap();

        let loaded = load_project(path).unwrap();
        assert_eq!(loaded.clips[0].name, "run");
    }

    #[test]
    fn test_import_skeleton() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let skeleton = Skeleton::from_bones(
            "TestRig",
            SkeletonType::Humanoid,
            vec![
                ("Hips".into(), None, [0.0, 0.95, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("Spine".into(), Some("Hips".into()), [0.0, 0.12, 0.0], [0.0, 0.0, 0.0, 1.0]),
            ],
        );

        let saved = import_skeleton(path, skeleton).unwrap();
        assert_eq!(saved.valid_paths.len(), 2);

        let loaded = load_project(path).unwrap();
        assert!(loaded.skeleton.is_some());
        assert_eq!(loaded.skeleton.unwrap().valid_paths.len(), 2);
    }

    #[test]
    fn test_save_bone_mapping() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let skeleton = Skeleton::from_bones(
            "TestRig",
            SkeletonType::Humanoid,
            vec![
                ("mixamorig:Hips".into(), None, [0.0, 0.95, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("mixamorig:Spine".into(), Some("mixamorig:Hips".into()), [0.0, 0.12, 0.0], [0.0, 0.0, 0.0, 1.0]),
            ],
        );
        import_skeleton(path, skeleton).unwrap();

        let mut mapping = HashMap::new();
        mapping.insert("mixamorig:Hips".into(), "Hips".into());
        mapping.insert("mixamorig:Spine".into(), "Spine".into());
        save_bone_mapping(path, mapping).unwrap();

        let loaded = load_project(path).unwrap();
        let skel = loaded.skeleton.unwrap();
        assert_eq!(skel.bone_mapping.get("mixamorig:Hips"), Some(&"Hips".to_string()));
        let hips_bone = skel.bones.iter().find(|b| b.name == "mixamorig:Hips").unwrap();
        assert_eq!(hips_bone.mapped_name, Some("Hips".to_string()));
    }

    #[test]
    fn test_describe_bones() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let skeleton = Skeleton::from_bones(
            "TestRig",
            SkeletonType::Mechanical,
            vec![
                ("Lid".into(), None, [0.0, 0.5, 0.0], [0.0, 0.0, 0.0, 1.0]),
            ],
        );
        import_skeleton(path, skeleton).unwrap();

        let mut descriptions = HashMap::new();
        descriptions.insert("Lid".into(), "Lid hinge - rotates on X axis".into());
        describe_bones(path, descriptions).unwrap();

        let loaded = load_project(path).unwrap();
        let skel = loaded.skeleton.unwrap();
        assert_eq!(skel.bones[0].description, Some("Lid hinge - rotates on X axis".to_string()));
    }

    #[test]
    fn test_load_project_with_missing_optional_files() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let loaded = load_project(path).unwrap();
        assert!(loaded.skeleton.is_none());
        assert!(loaded.clips.is_empty());
        assert!(loaded.sessions.is_empty());
        assert!(loaded.style_profile.is_none());
        assert!(loaded.context_refs.is_none());
    }

    #[test]
    fn test_atomic_write_no_leftover_tmp() {
        let dir = temp_dir();
        let file_path = dir.path().join("test.json");
        atomic_write(&file_path, b"hello").unwrap();

        assert!(file_path.exists());
        // tmp file should be cleaned up (renamed away)
        let tmp_path = PathBuf::from(format!("{}.tmp", file_path.display()));
        assert!(!tmp_path.exists());
        assert_eq!(fs::read_to_string(&file_path).unwrap(), "hello");
    }

    #[test]
    fn test_save_and_load_session() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let session = SessionHistory {
            clip_id: "c_test1".to_string(),
            clip_name: "walk".to_string(),
            turns: vec![SessionTurn {
                role: TurnRole::User,
                content: Some("walk cycle".to_string()),
                action: None,
                clip_id: None,
                summary: None,
                timestamp: "2026-03-20T10:00:00Z".to_string(),
            }],
        };

        save_session(path, &session).unwrap();
        let loaded = load_project(path).unwrap();
        assert_eq!(loaded.sessions.len(), 1);
        assert_eq!(loaded.sessions["c_test1"], session);
    }

    #[test]
    fn test_full_round_trip() {
        let dir = temp_dir();
        let path = dir.path();

        create_project(path, "Full Test").unwrap();

        let skeleton = Skeleton::from_bones(
            "TestRig",
            SkeletonType::Humanoid,
            vec![
                ("Hips".into(), None, [0.0, 0.95, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("Spine".into(), Some("Hips".into()), [0.0, 0.12, 0.0], [0.0, 0.0, 0.0, 1.0]),
            ],
        );
        import_skeleton(path, skeleton).unwrap();

        save_clip(path, &sample_clip("c_test1", "walk")).unwrap();
        save_clip(path, &sample_clip("c_test2", "run")).unwrap();

        let loaded = load_project(path).unwrap();
        assert_eq!(loaded.settings.name, "Full Test");
        assert!(loaded.skeleton.is_some());
        assert_eq!(loaded.clips.len(), 2);
    }

    #[test]
    fn test_unicode_project_path() {
        let dir = temp_dir();
        let unicode_path = dir.path().join("プロジェクト");
        fs::create_dir_all(&unicode_path).unwrap();
        create_project(&unicode_path, "Unicode Test").unwrap();

        let loaded = load_project(&unicode_path).unwrap();
        assert_eq!(loaded.settings.name, "Unicode Test");
    }

    #[test]
    fn test_is_disk_full_unix_enospc() {
        let err = std::io::Error::from_raw_os_error(28);
        assert!(is_disk_full(&err), "Error code 28 (ENOSPC) should be detected as disk full");
    }

    #[test]
    fn test_is_disk_full_windows_error_disk_full() {
        let err = std::io::Error::from_raw_os_error(112);
        assert!(is_disk_full(&err), "Error code 112 (ERROR_DISK_FULL) should be detected as disk full");
    }

    #[test]
    fn test_is_disk_full_other_errors() {
        let err = std::io::Error::from_raw_os_error(2); // ENOENT / FILE_NOT_FOUND
        assert!(!is_disk_full(&err), "Error code 2 should not be detected as disk full");

        let err = std::io::Error::new(std::io::ErrorKind::PermissionDenied, "access denied");
        assert!(!is_disk_full(&err), "PermissionDenied should not be detected as disk full");
    }

    #[test]
    fn test_non_ascii_bone_names() {
        let dir = temp_dir();
        let path = dir.path();
        create_project(path, "Test").unwrap();

        let skeleton = Skeleton::from_bones(
            "日本語リグ",
            SkeletonType::Humanoid,
            vec![
                ("腰".into(), None, [0.0, 0.95, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("背骨".into(), Some("腰".into()), [0.0, 0.12, 0.0], [0.0, 0.0, 0.0, 1.0]),
            ],
        );

        let saved = import_skeleton(path, skeleton).unwrap();
        assert!(saved.valid_paths.contains(&"腰".to_string()));
        assert!(saved.valid_paths.contains(&"腰/背骨".to_string()));

        let loaded = load_project(path).unwrap();
        let skel = loaded.skeleton.unwrap();
        assert_eq!(skel.name, "日本語リグ");
    }
}
