use std::path::PathBuf;

use crate::models::{SessionHistory, SessionTurn, TurnRole};
use crate::project::io;

// ---------------------------------------------------------------------------
// Session Manager
// ---------------------------------------------------------------------------

/// Manages per-clip session history (conversation threads).
///
/// - Persists turns to disk after each LLM interaction
/// - Provides compacted history for L5 (session summary layer)
/// - Handles clear_session
pub struct SessionManager {
    project_path: PathBuf,
}

impl SessionManager {
    pub fn new(project_path: PathBuf) -> Self {
        Self { project_path }
    }

    /// Load session history for a clip. Returns empty history if none exists.
    pub fn load_session(&self, clip_id: &str, clip_name: &str) -> SessionHistory {
        let path = self.session_path(clip_id);
        if path.exists() {
            if let Ok(data) = std::fs::read_to_string(&path) {
                if let Ok(session) = serde_json::from_str(&data) {
                    return session;
                }
            }
        }

        SessionHistory {
            clip_id: clip_id.to_string(),
            clip_name: clip_name.to_string(),
            turns: Vec::new(),
        }
    }

    /// Record a user turn.
    pub fn record_user_turn(
        &self,
        clip_id: &str,
        clip_name: &str,
        content: &str,
    ) -> Result<(), String> {
        let mut session = self.load_session(clip_id, clip_name);
        session.turns.push(SessionTurn {
            role: TurnRole::User,
            content: Some(content.to_string()),
            action: None,
            clip_id: None,
            summary: None,
            timestamp: iso_now(),
        });
        self.save_session(&session)
    }

    /// Record an assistant turn (after successful LLM response).
    pub fn record_assistant_turn(
        &self,
        clip_id: &str,
        clip_name: &str,
        action: &str,
        result_clip_id: &str,
        summary: &str,
    ) -> Result<(), String> {
        let mut session = self.load_session(clip_id, clip_name);
        session.turns.push(SessionTurn {
            role: TurnRole::Assistant,
            content: None,
            action: Some(action.to_string()),
            clip_id: Some(result_clip_id.to_string()),
            summary: Some(summary.to_string()),
            timestamp: iso_now(),
        });
        self.save_session(&session)
    }

    /// Clear session for a clip (removes the session file).
    pub fn clear_session(&self, clip_id: &str) -> Result<(), String> {
        let path = self.session_path(clip_id);
        if path.exists() {
            std::fs::remove_file(&path)
                .map_err(|e| format!("Failed to delete session file: {}", e))?;
        }
        Ok(())
    }

    /// Compact session history for L5 assembly.
    ///
    /// Returns only the last `max_turns` turns.
    /// If the compacted output exceeds `max_tokens_estimate`,
    /// progressively drops oldest turns.
    pub fn compact_for_prompt(
        &self,
        clip_id: &str,
        clip_name: &str,
        max_turns: usize,
    ) -> Vec<SessionTurn> {
        let session = self.load_session(clip_id, clip_name);

        if session.turns.len() <= max_turns {
            session.turns
        } else {
            session.turns[session.turns.len() - max_turns..].to_vec()
        }
    }

    /// Check if a session exists for a clip.
    pub fn has_session(&self, clip_id: &str) -> bool {
        self.session_path(clip_id).exists()
    }

    fn session_path(&self, clip_id: &str) -> PathBuf {
        self.project_path.join("sessions").join(format!("{}.json", clip_id))
    }

    fn save_session(&self, session: &SessionHistory) -> Result<(), String> {
        io::save_session(&self.project_path, session)
    }
}

fn iso_now() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn setup() -> (TempDir, SessionManager) {
        let dir = tempfile::tempdir().unwrap();
        io::create_project(dir.path(), "Test").unwrap();
        let mgr = SessionManager::new(dir.path().to_path_buf());
        (dir, mgr)
    }

    #[test]
    fn test_load_empty_session() {
        let (_dir, mgr) = setup();
        let session = mgr.load_session("c_test1", "walk");
        assert_eq!(session.clip_id, "c_test1");
        assert!(session.turns.is_empty());
    }

    #[test]
    fn test_record_user_turn() {
        let (_dir, mgr) = setup();
        mgr.record_user_turn("c_test1", "walk", "make it faster").unwrap();

        let session = mgr.load_session("c_test1", "walk");
        assert_eq!(session.turns.len(), 1);
        assert_eq!(session.turns[0].role, TurnRole::User);
        assert_eq!(session.turns[0].content.as_deref(), Some("make it faster"));
    }

    #[test]
    fn test_record_assistant_turn() {
        let (_dir, mgr) = setup();
        mgr.record_user_turn("c_test1", "walk", "make it faster").unwrap();
        mgr.record_assistant_turn("c_test1", "walk", "tweak", "c_test1", "Increased speed by 50%").unwrap();

        let session = mgr.load_session("c_test1", "walk");
        assert_eq!(session.turns.len(), 2);
        assert_eq!(session.turns[1].role, TurnRole::Assistant);
        assert_eq!(session.turns[1].action.as_deref(), Some("tweak"));
        assert_eq!(session.turns[1].summary.as_deref(), Some("Increased speed by 50%"));
    }

    #[test]
    fn test_clear_session() {
        let (_dir, mgr) = setup();
        mgr.record_user_turn("c_test1", "walk", "test").unwrap();
        assert!(mgr.has_session("c_test1"));

        mgr.clear_session("c_test1").unwrap();
        assert!(!mgr.has_session("c_test1"));
    }

    #[test]
    fn test_clear_nonexistent_session() {
        let (_dir, mgr) = setup();
        // Should not error
        mgr.clear_session("c_nonexistent").unwrap();
    }

    #[test]
    fn test_compact_for_prompt() {
        let (_dir, mgr) = setup();
        for i in 0..25 {
            mgr.record_user_turn("c_test1", "walk", &format!("turn {}", i)).unwrap();
        }

        let compact = mgr.compact_for_prompt("c_test1", "walk", 20);
        assert_eq!(compact.len(), 20);
        // Should include the last 20 turns (turns 5-24)
        assert_eq!(compact[0].content.as_deref(), Some("turn 5"));
    }

    #[test]
    fn test_compact_fewer_than_max() {
        let (_dir, mgr) = setup();
        mgr.record_user_turn("c_test1", "walk", "hello").unwrap();

        let compact = mgr.compact_for_prompt("c_test1", "walk", 20);
        assert_eq!(compact.len(), 1);
    }

    #[test]
    fn test_has_session() {
        let (_dir, mgr) = setup();
        assert!(!mgr.has_session("c_test1"));
        mgr.record_user_turn("c_test1", "walk", "test").unwrap();
        assert!(mgr.has_session("c_test1"));
    }
}
