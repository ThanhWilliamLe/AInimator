use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::models::{generate_snapshot_id, AnimationClip};
use crate::project::atomic_write;

const MAX_SNAPSHOT_NAME_LEN: usize = 100;
const MAX_SNAPSHOTS_PER_CLIP: usize = 50;

/// Named snapshot stored on disk.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub schema: String,
    pub snapshot_id: String,
    pub name: String,
    pub clip_id: String,
    pub parent_snapshot_id: Option<String>,
    pub created_at: String,
    pub description: Option<String>,
    pub clip_data: AnimationClip,
}

/// Snapshot entry for UI display (without clip data).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotEntry {
    pub snapshot_id: String,
    pub name: String,
    pub parent_snapshot_id: Option<String>,
    pub created_at: String,
    pub description: Option<String>,
}

/// Disk usage statistics for a clip's version data.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskUsage {
    pub undo_bytes: u64,
    pub snapshot_bytes: u64,
    pub total_bytes: u64,
    pub snapshot_count: usize,
}

/// Snapshot manager for a single clip.
pub struct SnapshotManager {
    base_path: PathBuf,
    clip_id: String,
}

impl SnapshotManager {
    pub fn new(project_path: &Path, clip_id: &str) -> Self {
        Self {
            base_path: project_path.to_path_buf(),
            clip_id: clip_id.to_string(),
        }
    }

    fn snapshots_dir(&self) -> PathBuf {
        self.base_path
            .join("versions")
            .join(&self.clip_id)
            .join("snapshots")
    }

    fn snapshot_path(&self, snapshot_id: &str) -> PathBuf {
        self.snapshots_dir().join(format!("{}.json", snapshot_id))
    }

    fn ensure_snapshots_dir(&self) -> Result<(), String> {
        let dir = self.snapshots_dir();
        if !dir.exists() {
            fs::create_dir_all(&dir)
                .map_err(|e| format!("Failed to create snapshots directory: {}", e))?;
        }
        Ok(())
    }

    fn validate_name(name: &str) -> Result<(), String> {
        if name.is_empty() {
            return Err("Snapshot name cannot be empty.".to_string());
        }
        if name.len() > MAX_SNAPSHOT_NAME_LEN {
            return Err(format!(
                "Snapshot name too long ({} chars). Maximum is {} characters.",
                name.len(),
                MAX_SNAPSHOT_NAME_LEN
            ));
        }
        // Reject filesystem-unsafe characters
        let unsafe_chars = ['/', '\\', ':', '*', '?', '"', '<', '>', '|', '\0'];
        for c in name.chars() {
            if unsafe_chars.contains(&c) {
                return Err(format!(
                    "Snapshot name contains unsafe character '{}'. Avoid: / \\ : * ? \" < > |",
                    c
                ));
            }
        }
        Ok(())
    }

    /// Create a new named snapshot of the current clip state.
    pub fn save_snapshot(
        &self,
        name: &str,
        clip: &AnimationClip,
        parent_snapshot_id: Option<&str>,
        description: Option<&str>,
    ) -> Result<Snapshot, String> {
        Self::validate_name(name)?;
        self.ensure_snapshots_dir()?;

        // Check snapshot count limit
        let existing = self.list_snapshots()?;
        if existing.len() >= MAX_SNAPSHOTS_PER_CLIP {
            return Err(format!(
                "Maximum of {} snapshots per clip reached. Delete some before creating new ones.",
                MAX_SNAPSHOTS_PER_CLIP
            ));
        }

        // Check name uniqueness
        if existing.iter().any(|e| e.name == name) {
            return Err(format!("A snapshot named '{}' already exists for this clip.", name));
        }

        // Validate parent exists if specified
        if let Some(pid) = parent_snapshot_id {
            if !existing.iter().any(|e| e.snapshot_id == pid) {
                return Err(format!("Parent snapshot '{}' not found.", pid));
            }
        }

        let snapshot_id = generate_snapshot_id();
        let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

        let snapshot = Snapshot {
            schema: "ai-animator-snapshot-v1".to_string(),
            snapshot_id: snapshot_id.clone(),
            name: name.to_string(),
            clip_id: self.clip_id.clone(),
            parent_snapshot_id: parent_snapshot_id.map(|s| s.to_string()),
            created_at: now,
            description: description.map(|s| s.to_string()),
            clip_data: clip.clone(),
        };

        let json = serde_json::to_string_pretty(&snapshot)
            .map_err(|e| format!("Serialization failed: {}", e))?;
        atomic_write(&self.snapshot_path(&snapshot_id), json.as_bytes())?;

        Ok(snapshot)
    }

    /// Load a snapshot from disk.
    pub fn load_snapshot(&self, snapshot_id: &str) -> Result<Snapshot, String> {
        let path = self.snapshot_path(snapshot_id);
        let data = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read snapshot {}: {}", snapshot_id, e))?;
        serde_json::from_str(&data)
            .map_err(|e| format!("Failed to parse snapshot {}: {}", snapshot_id, e))
    }

    /// Restore a snapshot: returns the clip data from the snapshot.
    pub fn restore_snapshot(&self, snapshot_id: &str) -> Result<AnimationClip, String> {
        let snapshot = self.load_snapshot(snapshot_id)?;
        Ok(snapshot.clip_data)
    }

    /// Delete a snapshot, re-parenting children to the deleted snapshot's parent.
    /// Returns the list of re-parented child snapshot IDs.
    pub fn delete_snapshot(&self, snapshot_id: &str) -> Result<Vec<String>, String> {
        let snapshot = self.load_snapshot(snapshot_id)?;
        let all_snapshots = self.list_all_snapshot_files()?;
        let mut reparented = Vec::new();

        // Find children and re-parent them
        for child_id in &all_snapshots {
            if child_id == snapshot_id {
                continue;
            }
            let child_path = self.snapshot_path(child_id);
            let data = fs::read_to_string(&child_path)
                .map_err(|e| format!("Failed to read child snapshot: {}", e))?;
            let mut child: Snapshot = serde_json::from_str(&data)
                .map_err(|e| format!("Failed to parse child snapshot: {}", e))?;

            if child.parent_snapshot_id.as_deref() == Some(snapshot_id) {
                child.parent_snapshot_id = snapshot.parent_snapshot_id.clone();
                let json = serde_json::to_string_pretty(&child)
                    .map_err(|e| format!("Serialization failed: {}", e))?;
                atomic_write(&child_path, json.as_bytes())?;
                reparented.push(child_id.clone());
            }
        }

        // Delete the snapshot file
        let path = self.snapshot_path(snapshot_id);
        fs::remove_file(&path)
            .map_err(|e| format!("Failed to delete snapshot file: {}", e))?;

        Ok(reparented)
    }

    /// Rename a snapshot.
    pub fn rename_snapshot(&self, snapshot_id: &str, new_name: &str) -> Result<(), String> {
        Self::validate_name(new_name)?;

        let path = self.snapshot_path(snapshot_id);
        let data = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read snapshot: {}", e))?;
        let mut snapshot: Snapshot = serde_json::from_str(&data)
            .map_err(|e| format!("Failed to parse snapshot: {}", e))?;

        snapshot.name = new_name.to_string();

        let json = serde_json::to_string_pretty(&snapshot)
            .map_err(|e| format!("Serialization failed: {}", e))?;
        atomic_write(&path, json.as_bytes())
    }

    /// Branch from an existing snapshot: create a new snapshot with the parent reference.
    pub fn branch_from(
        &self,
        parent_snapshot_id: &str,
        name: &str,
        description: Option<&str>,
    ) -> Result<(Snapshot, AnimationClip), String> {
        let parent = self.load_snapshot(parent_snapshot_id)?;
        let new_snapshot = self.save_snapshot(
            name,
            &parent.clip_data,
            Some(parent_snapshot_id),
            description,
        )?;
        let clip = parent.clip_data;
        Ok((new_snapshot, clip))
    }

    /// List all snapshot entries (without clip data, for UI display).
    pub fn list_snapshots(&self) -> Result<Vec<SnapshotEntry>, String> {
        let dir = self.snapshots_dir();
        if !dir.exists() {
            return Ok(Vec::new());
        }

        let mut entries = Vec::new();
        let dir_entries = fs::read_dir(&dir)
            .map_err(|e| format!("Failed to read snapshots directory: {}", e))?;

        for entry in dir_entries {
            let entry = entry.map_err(|e| format!("Failed to read dir entry: {}", e))?;
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                let data = fs::read_to_string(&path)
                    .map_err(|e| format!("Failed to read snapshot file: {}", e))?;
                let snapshot: Snapshot = serde_json::from_str(&data)
                    .map_err(|e| format!("Failed to parse snapshot file: {}", e))?;
                entries.push(SnapshotEntry {
                    snapshot_id: snapshot.snapshot_id,
                    name: snapshot.name,
                    parent_snapshot_id: snapshot.parent_snapshot_id,
                    created_at: snapshot.created_at,
                    description: snapshot.description,
                });
            }
        }

        entries.sort_by(|a, b| a.created_at.cmp(&b.created_at));
        Ok(entries)
    }

    /// Compute disk usage for this clip's version data.
    pub fn get_disk_usage(&self) -> Result<DiskUsage, String> {
        let versions_dir = self.base_path.join("versions").join(&self.clip_id);

        let undo_bytes = dir_size(&versions_dir.join("undo"));
        let snapshot_bytes = dir_size(&versions_dir.join("snapshots"));
        let snapshot_count = self.list_snapshots()?.len();

        Ok(DiskUsage {
            undo_bytes,
            snapshot_bytes,
            total_bytes: undo_bytes + snapshot_bytes,
            snapshot_count,
        })
    }

    fn list_all_snapshot_files(&self) -> Result<Vec<String>, String> {
        let dir = self.snapshots_dir();
        if !dir.exists() {
            return Ok(Vec::new());
        }

        let mut ids = Vec::new();
        let entries = fs::read_dir(&dir)
            .map_err(|e| format!("Failed to read snapshots directory: {}", e))?;

        for entry in entries {
            let entry = entry.map_err(|e| format!("Failed to read dir entry: {}", e))?;
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    ids.push(stem.to_string());
                }
            }
        }
        Ok(ids)
    }
}

fn dir_size(path: &Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    let mut total = 0;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            if let Ok(metadata) = entry.metadata() {
                total += metadata.len();
            }
        }
    }
    total
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::*;
    use crate::project::create_project;
    use tempfile::TempDir;

    fn temp_project() -> (TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        create_project(&path, "Test").unwrap();
        (dir, path)
    }

    fn sample_clip(name: &str) -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: name.to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: false,
            rotation_order: "ZXY".to_string(),
            curves: vec![],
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
    fn test_save_and_restore_snapshot() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");
        let clip = sample_clip("walk");

        let snap = mgr.save_snapshot("before-fix", &clip, None, Some("test desc")).unwrap();
        assert_eq!(snap.name, "before-fix");
        assert!(snap.snapshot_id.starts_with("n_"));

        let restored = mgr.restore_snapshot(&snap.snapshot_id).unwrap();
        assert_eq!(restored.name, "walk");
    }

    #[test]
    fn test_list_snapshots() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        assert!(mgr.list_snapshots().unwrap().is_empty());

        mgr.save_snapshot("snap1", &sample_clip("v1"), None, None).unwrap();
        mgr.save_snapshot("snap2", &sample_clip("v2"), None, None).unwrap();

        let list = mgr.list_snapshots().unwrap();
        assert_eq!(list.len(), 2);
    }

    #[test]
    fn test_delete_leaf_snapshot() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let snap = mgr.save_snapshot("to-delete", &sample_clip("v1"), None, None).unwrap();
        assert_eq!(mgr.list_snapshots().unwrap().len(), 1);

        mgr.delete_snapshot(&snap.snapshot_id).unwrap();
        assert!(mgr.list_snapshots().unwrap().is_empty());
    }

    #[test]
    fn test_delete_snapshot_reparents_children() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let root = mgr.save_snapshot("root", &sample_clip("v0"), None, None).unwrap();
        let middle = mgr.save_snapshot("middle", &sample_clip("v1"), Some(&root.snapshot_id), None).unwrap();
        let child = mgr.save_snapshot("child", &sample_clip("v2"), Some(&middle.snapshot_id), None).unwrap();

        // Delete middle — child should be re-parented to root
        mgr.delete_snapshot(&middle.snapshot_id).unwrap();

        let remaining = mgr.list_snapshots().unwrap();
        assert_eq!(remaining.len(), 2);

        let child_entry = remaining.iter().find(|e| e.snapshot_id == child.snapshot_id).unwrap();
        assert_eq!(child_entry.parent_snapshot_id.as_deref(), Some(root.snapshot_id.as_str()));
    }

    #[test]
    fn test_delete_root_makes_children_root() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let root = mgr.save_snapshot("root", &sample_clip("v0"), None, None).unwrap();
        let child = mgr.save_snapshot("child", &sample_clip("v1"), Some(&root.snapshot_id), None).unwrap();

        mgr.delete_snapshot(&root.snapshot_id).unwrap();

        let remaining = mgr.list_snapshots().unwrap();
        let child_entry = remaining.iter().find(|e| e.snapshot_id == child.snapshot_id).unwrap();
        assert!(child_entry.parent_snapshot_id.is_none(), "Child should become root");
    }

    #[test]
    fn test_rename_snapshot() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let snap = mgr.save_snapshot("old-name", &sample_clip("v1"), None, None).unwrap();
        mgr.rename_snapshot(&snap.snapshot_id, "new-name").unwrap();

        let loaded = mgr.load_snapshot(&snap.snapshot_id).unwrap();
        assert_eq!(loaded.name, "new-name");
    }

    #[test]
    fn test_branch_from() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let parent = mgr.save_snapshot("parent", &sample_clip("v1"), None, None).unwrap();
        let (branch, clip) = mgr.branch_from(&parent.snapshot_id, "experiment", Some("trying something")).unwrap();

        assert_eq!(branch.parent_snapshot_id.as_deref(), Some(parent.snapshot_id.as_str()));
        assert_eq!(branch.name, "experiment");
        assert_eq!(clip.name, "v1");
    }

    #[test]
    fn test_snapshot_tree_structure() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let root = mgr.save_snapshot("initial", &sample_clip("v0"), None, None).unwrap();
        let branch_a = mgr.save_snapshot("branch-a", &sample_clip("v1"), Some(&root.snapshot_id), None).unwrap();
        let branch_b = mgr.save_snapshot("branch-b", &sample_clip("v2"), Some(&root.snapshot_id), None).unwrap();
        let _leaf = mgr.save_snapshot("leaf", &sample_clip("v3"), Some(&branch_a.snapshot_id), None).unwrap();

        let list = mgr.list_snapshots().unwrap();
        assert_eq!(list.len(), 4);

        // Verify tree structure
        let root_entry = list.iter().find(|e| e.snapshot_id == root.snapshot_id).unwrap();
        assert!(root_entry.parent_snapshot_id.is_none());

        let a_entry = list.iter().find(|e| e.snapshot_id == branch_a.snapshot_id).unwrap();
        assert_eq!(a_entry.parent_snapshot_id.as_deref(), Some(root.snapshot_id.as_str()));

        let b_entry = list.iter().find(|e| e.snapshot_id == branch_b.snapshot_id).unwrap();
        assert_eq!(b_entry.parent_snapshot_id.as_deref(), Some(root.snapshot_id.as_str()));
    }

    #[test]
    fn test_name_validation_too_long() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");
        let long_name = "a".repeat(101);
        let result = mgr.save_snapshot(&long_name, &sample_clip("v1"), None, None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("too long"));
    }

    #[test]
    fn test_name_validation_empty() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");
        let result = mgr.save_snapshot("", &sample_clip("v1"), None, None);
        assert!(result.is_err());
    }

    #[test]
    fn test_name_validation_unsafe_chars() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");
        let result = mgr.save_snapshot("path/injection", &sample_clip("v1"), None, None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("unsafe character"));
    }

    #[test]
    fn test_disk_usage() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let usage = mgr.get_disk_usage().unwrap();
        assert_eq!(usage.snapshot_count, 0);
        assert_eq!(usage.total_bytes, 0);

        mgr.save_snapshot("snap1", &sample_clip("v1"), None, None).unwrap();
        let usage = mgr.get_disk_usage().unwrap();
        assert_eq!(usage.snapshot_count, 1);
        assert!(usage.snapshot_bytes > 0);
    }

    #[test]
    fn test_snapshot_persistence() {
        let (_dir, path) = temp_project();

        let snap_id;
        {
            let mgr = SnapshotManager::new(&path, "c_test1");
            let snap = mgr.save_snapshot("persisted", &sample_clip("v1"), None, None).unwrap();
            snap_id = snap.snapshot_id;
        }

        // Create new manager (simulating restart)
        let mgr2 = SnapshotManager::new(&path, "c_test1");
        let loaded = mgr2.load_snapshot(&snap_id).unwrap();
        assert_eq!(loaded.name, "persisted");
        assert_eq!(loaded.clip_data.name, "v1");
    }

    #[test]
    fn test_snapshot_serde_roundtrip() {
        let snapshot = Snapshot {
            schema: "ai-animator-snapshot-v1".to_string(),
            snapshot_id: "n_test1".to_string(),
            name: "test-snap".to_string(),
            clip_id: "c_test1".to_string(),
            parent_snapshot_id: Some("n_parent".to_string()),
            created_at: "2026-03-20T14:30:00Z".to_string(),
            description: Some("Test snapshot".to_string()),
            clip_data: sample_clip("v1"),
        };

        let json = serde_json::to_string_pretty(&snapshot).unwrap();
        let deserialized: Snapshot = serde_json::from_str(&json).unwrap();
        assert_eq!(snapshot, deserialized);
    }

    #[test]
    fn test_name_uniqueness() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");
        mgr.save_snapshot("unique", &sample_clip("v1"), None, None).unwrap();
        let result = mgr.save_snapshot("unique", &sample_clip("v2"), None, None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("already exists"));
    }

    #[test]
    fn test_invalid_parent() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");
        let result = mgr.save_snapshot("child", &sample_clip("v1"), Some("n_nonexistent"), None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("not found"));
    }

    #[test]
    fn test_delete_returns_reparented() {
        let (_dir, path) = temp_project();
        let mgr = SnapshotManager::new(&path, "c_test1");

        let root = mgr.save_snapshot("root", &sample_clip("v0"), None, None).unwrap();
        let mid = mgr.save_snapshot("mid", &sample_clip("v1"), Some(&root.snapshot_id), None).unwrap();
        let _child = mgr.save_snapshot("child", &sample_clip("v2"), Some(&mid.snapshot_id), None).unwrap();

        let reparented = mgr.delete_snapshot(&mid.snapshot_id).unwrap();
        assert_eq!(reparented.len(), 1);
    }
}
