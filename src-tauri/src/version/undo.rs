use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::models::AnimationClip;
use crate::project::atomic_write;

/// Undo buffer metadata stored in undo-meta.json.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UndoMeta {
    pub max_slots: u32,
    pub head: u32,
    pub current: u32,
    pub count: u32,
    pub entries: Vec<UndoEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UndoEntry {
    pub slot: u32,
    pub description: String,
    pub timestamp: String,
    pub clip_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoSlot {
    pub clip_data: AnimationClip,
}

pub struct UndoResult {
    pub clip: AnimationClip,
    pub description: String,
}

/// Undo buffer (ring buffer) for a single clip.
///
/// Semantics: entries are indexed logically 0..head. The ring maps logical
/// index `i` to file slot `i % max_slots`. `current` points to the logical
/// index of the entry whose state the clip currently reflects. When
/// `current == head - 1`, the user is at the latest state.
///
/// - push: writes at `head`, increments head, sets `current = head - 1`
/// - undo: decrements current, restores that entry's clip state
/// - redo: increments current, restores that entry's clip state
const DEFAULT_MAX_SLOTS: u32 = 20;
const MIN_MAX_SLOTS: u32 = 5;
const MAX_MAX_SLOTS: u32 = 100;

pub struct UndoBuffer {
    base_path: PathBuf,
    clip_id: String,
    max_slots: u32,
}

impl UndoBuffer {
    pub fn new(project_path: &Path, clip_id: &str) -> Self {
        Self {
            base_path: project_path.to_path_buf(),
            clip_id: clip_id.to_string(),
            max_slots: DEFAULT_MAX_SLOTS,
        }
    }

    pub fn with_max_slots(project_path: &Path, clip_id: &str, max_slots: u32) -> Self {
        Self {
            base_path: project_path.to_path_buf(),
            clip_id: clip_id.to_string(),
            max_slots: max_slots.clamp(MIN_MAX_SLOTS, MAX_MAX_SLOTS),
        }
    }

    fn undo_dir(&self) -> PathBuf {
        self.base_path.join("versions").join(&self.clip_id).join("undo")
    }

    fn meta_path(&self) -> PathBuf {
        self.undo_dir().join("undo-meta.json")
    }

    fn slot_path(&self, slot: u32) -> PathBuf {
        self.undo_dir().join(format!("{:03}.json", slot))
    }

    fn clip_path(&self) -> PathBuf {
        self.base_path.join("clips").join(format!("{}.json", self.clip_id))
    }

    fn ensure_undo_dir(&self) -> Result<(), String> {
        let dir = self.undo_dir();
        if !dir.exists() {
            fs::create_dir_all(&dir)
                .map_err(|e| format!("Failed to create undo directory: {}", e))?;
        }
        Ok(())
    }

    fn read_meta(&self) -> Result<UndoMeta, String> {
        let path = self.meta_path();
        if !path.exists() {
            return Ok(UndoMeta {
                max_slots: self.max_slots,
                head: 0,
                current: 0,
                count: 0,
                entries: Vec::new(),
            });
        }
        let data = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read undo-meta.json: {}", e))?;
        serde_json::from_str(&data)
            .map_err(|e| format!("Failed to parse undo-meta.json: {}", e))
    }

    fn write_meta(&self, meta: &UndoMeta) -> Result<(), String> {
        let json = serde_json::to_string_pretty(meta)
            .map_err(|e| format!("Serialization failed: {}", e))?;
        atomic_write(&self.meta_path(), json.as_bytes())
    }

    fn write_slot(&self, slot: u32, clip: &AnimationClip) -> Result<(), String> {
        let slot_data = UndoSlot { clip_data: clip.clone() };
        let json = serde_json::to_string_pretty(&slot_data)
            .map_err(|e| format!("Serialization failed: {}", e))?;
        atomic_write(&self.slot_path(slot), json.as_bytes())
    }

    fn read_slot(&self, slot: u32) -> Result<AnimationClip, String> {
        let path = self.slot_path(slot);
        let data = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read undo slot {:03}: {}", slot, e))?;
        let slot_data: UndoSlot = serde_json::from_str(&data)
            .map_err(|e| format!("Failed to parse undo slot {:03}: {}", slot, e))?;
        Ok(slot_data.clip_data)
    }

    fn write_clip_file(&self, clip: &AnimationClip) -> Result<(), String> {
        let json = serde_json::to_string_pretty(clip)
            .map_err(|e| format!("Serialization failed: {}", e))?;
        atomic_write(&self.clip_path(), json.as_bytes())
    }

    /// Oldest logical index that is still in the buffer.
    fn oldest_valid(meta: &UndoMeta) -> u32 {
        meta.head.saturating_sub(meta.max_slots)
    }

    /// Push a new undo entry after a clip-modifying operation.
    pub fn push(&self, clip: &AnimationClip, description: &str) -> Result<(), String> {
        self.ensure_undo_dir()?;
        let mut meta = self.read_meta()?;

        // If mid-history (current < head-1), discard redo: reset head
        if meta.head > 0 && meta.current < meta.head - 1 {
            meta.head = meta.current + 1;
            // Recount: entries from oldest_valid..head
            let oldest = Self::oldest_valid(&meta);
            meta.count = meta.head - oldest;
        }

        let slot = meta.head % meta.max_slots;
        let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

        // Write slot file first (crash-safe order)
        self.write_slot(slot, clip)?;

        let entry = UndoEntry {
            slot,
            description: description.to_string(),
            timestamp: now,
            clip_id: self.clip_id.clone(),
        };

        if let Some(existing) = meta.entries.iter_mut().find(|e| e.slot == slot) {
            *existing = entry;
        } else {
            meta.entries.push(entry);
        }

        meta.head += 1;
        meta.current = meta.head - 1; // point to newly written entry
        if meta.count < meta.max_slots {
            meta.count += 1;
        }

        // Trim entries beyond max_slots
        while meta.entries.len() > meta.max_slots as usize {
            meta.entries.remove(0);
        }

        self.write_meta(&meta)?;
        Ok(())
    }

    /// Undo: navigate backward in history.
    pub fn undo(&self) -> Result<Option<UndoResult>, String> {
        let mut meta = self.read_meta()?;

        if meta.count == 0 || meta.head == 0 {
            return Ok(None);
        }

        let oldest = Self::oldest_valid(&meta);

        // Can't undo past the oldest entry
        if meta.current <= oldest {
            return Ok(None);
        }

        meta.current -= 1;
        let slot = meta.current % meta.max_slots;

        let clip = self.read_slot(slot)?;
        self.write_clip_file(&clip)?;
        self.write_meta(&meta)?;

        let description = meta.entries.iter()
            .find(|e| e.slot == slot)
            .map(|e| e.description.clone())
            .unwrap_or_default();

        Ok(Some(UndoResult { clip, description }))
    }

    /// Redo: navigate forward in history.
    pub fn redo(&self) -> Result<Option<UndoResult>, String> {
        let mut meta = self.read_meta()?;

        if meta.head == 0 || meta.current >= meta.head - 1 {
            return Ok(None); // Empty or already at latest
        }

        meta.current += 1;
        let slot = meta.current % meta.max_slots;

        let clip = self.read_slot(slot)?;
        self.write_clip_file(&clip)?;
        self.write_meta(&meta)?;

        let description = meta.entries.iter()
            .find(|e| e.slot == slot)
            .map(|e| e.description.clone())
            .unwrap_or_default();

        Ok(Some(UndoResult { clip, description }))
    }

    pub fn get_state(&self) -> Result<UndoMeta, String> {
        self.read_meta()
    }

    pub fn can_undo(&self) -> Result<bool, String> {
        let meta = self.read_meta()?;
        if meta.count == 0 || meta.head == 0 {
            return Ok(false);
        }
        Ok(meta.current > Self::oldest_valid(&meta))
    }

    pub fn can_redo(&self) -> Result<bool, String> {
        let meta = self.read_meta()?;
        if meta.head == 0 {
            return Ok(false);
        }
        Ok(meta.current < meta.head - 1)
    }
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

    fn sample_clip(id: &str, name: &str) -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: id.to_string(),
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

    fn setup_buffer(path: &Path) -> UndoBuffer {
        let clip = sample_clip("c_test1", "initial");
        crate::project::save_clip(path, &clip).unwrap();
        UndoBuffer::new(path, "c_test1")
    }

    #[test]
    fn test_push_creates_undo_dir() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);
        let clip = sample_clip("c_test1", "v0");
        buf.push(&clip, "Initial").unwrap();
        assert!(path.join("versions/c_test1/undo/undo-meta.json").exists());
        assert!(path.join("versions/c_test1/undo/000.json").exists());
    }

    #[test]
    fn test_basic_undo() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);

        let clip0 = sample_clip("c_test1", "v0");
        buf.push(&clip0, "First").unwrap();

        let clip1 = sample_clip("c_test1", "v1");
        buf.push(&clip1, "Second").unwrap();

        let result = buf.undo().unwrap().unwrap();
        assert_eq!(result.clip.name, "v0");
        assert_eq!(result.description, "First");
    }

    #[test]
    fn test_basic_redo() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);

        let clip0 = sample_clip("c_test1", "v0");
        buf.push(&clip0, "First").unwrap();

        let clip1 = sample_clip("c_test1", "v1");
        buf.push(&clip1, "Second").unwrap();

        buf.undo().unwrap(); // back to v0
        let result = buf.redo().unwrap().unwrap();
        assert_eq!(result.clip.name, "v1");
        assert_eq!(result.description, "Second");
    }

    #[test]
    fn test_undo_at_oldest_returns_none() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);

        buf.push(&sample_clip("c_test1", "v0"), "Only").unwrap();
        assert!(buf.undo().unwrap().is_none());
    }

    #[test]
    fn test_redo_at_head_returns_none() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);
        buf.push(&sample_clip("c_test1", "v0"), "First").unwrap();
        assert!(buf.redo().unwrap().is_none());
    }

    #[test]
    fn test_redo_empty_buffer() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);
        assert!(buf.redo().unwrap().is_none());
    }

    #[test]
    fn test_discard_redo_on_new_change() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);

        buf.push(&sample_clip("c_test1", "v0"), "Op 0").unwrap();
        buf.push(&sample_clip("c_test1", "v1"), "Op 1").unwrap();
        buf.push(&sample_clip("c_test1", "v2"), "Op 2").unwrap();

        // Undo twice: back to v0
        buf.undo().unwrap(); // at v1
        buf.undo().unwrap(); // at v0

        // New change should discard v1, v2
        buf.push(&sample_clip("c_test1", "v3_new"), "Op 3 (new)").unwrap();

        // Redo should return None
        assert!(buf.redo().unwrap().is_none());

        // Undo goes back to v0
        let result = buf.undo().unwrap().unwrap();
        assert_eq!(result.clip.name, "v0");
    }

    #[test]
    fn test_ring_buffer_wrap() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);

        // Push 25 operations into a 20-slot buffer
        for i in 0..25 {
            buf.push(&sample_clip("c_test1", &format!("v{}", i)), &format!("Op {}", i)).unwrap();
        }

        let meta = buf.get_state().unwrap();
        assert_eq!(meta.head, 25);
        assert_eq!(meta.count, 20);

        // Current is at head-1 = 24 (v24)
        // Oldest valid = 25-20 = 5
        // Can undo from 24 down to 5 = 19 undos
        let mut undo_count = 0;
        while buf.undo().unwrap().is_some() {
            undo_count += 1;
        }
        assert_eq!(undo_count, 19, "Should undo 19 times with 20-slot buffer");
    }

    #[test]
    fn test_can_undo_redo() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);

        assert!(!buf.can_undo().unwrap());
        assert!(!buf.can_redo().unwrap());

        buf.push(&sample_clip("c_test1", "v0"), "First").unwrap();
        assert!(!buf.can_undo().unwrap()); // Only one entry
        assert!(!buf.can_redo().unwrap());

        buf.push(&sample_clip("c_test1", "v1"), "Second").unwrap();
        assert!(buf.can_undo().unwrap());
        assert!(!buf.can_redo().unwrap());

        buf.undo().unwrap();
        assert!(!buf.can_undo().unwrap());
        assert!(buf.can_redo().unwrap());
    }

    #[test]
    fn test_multiple_undo_redo_cycle() {
        let (_dir, path) = temp_project();
        let buf = setup_buffer(&path);

        buf.push(&sample_clip("c_test1", "v0"), "Op 0").unwrap();
        buf.push(&sample_clip("c_test1", "v1"), "Op 1").unwrap();
        buf.push(&sample_clip("c_test1", "v2"), "Op 2").unwrap();

        // Undo all the way
        let r = buf.undo().unwrap().unwrap();
        assert_eq!(r.clip.name, "v1");
        let r = buf.undo().unwrap().unwrap();
        assert_eq!(r.clip.name, "v0");
        assert!(buf.undo().unwrap().is_none());

        // Redo all the way
        let r = buf.redo().unwrap().unwrap();
        assert_eq!(r.clip.name, "v1");
        let r = buf.redo().unwrap().unwrap();
        assert_eq!(r.clip.name, "v2");
        assert!(buf.redo().unwrap().is_none());
    }

    #[test]
    fn test_persistence_across_reload() {
        let (_dir, path) = temp_project();
        let clip = sample_clip("c_test1", "v0");
        crate::project::save_clip(&path, &clip).unwrap();

        {
            let buf = UndoBuffer::new(&path, "c_test1");
            buf.push(&clip, "Persisted").unwrap();
        }

        let buf2 = UndoBuffer::new(&path, "c_test1");
        let meta = buf2.get_state().unwrap();
        assert_eq!(meta.count, 1);
        assert_eq!(meta.entries[0].description, "Persisted");
    }
}
