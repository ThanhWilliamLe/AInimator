use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSettings {
    pub name: String,
    pub created_at: String,
    pub settings: AppSettings,
    #[serde(default)]
    pub ui: UiState,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_backend")]
    pub active_backend: String,
    #[serde(default = "default_export_format")]
    pub default_export_format: String,
    #[serde(default = "default_fps")]
    pub preview_fps: u32,
    #[serde(default = "default_true")]
    pub preview_loop: bool,
    #[serde(default = "default_context_persistence")]
    pub context_persistence: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UiState {
    #[serde(default = "default_true")]
    pub sidebar_expanded: bool,
    #[serde(default = "default_split_ratio")]
    pub panel_split_ratio: f64,
}

impl Default for UiState {
    fn default() -> Self {
        Self {
            sidebar_expanded: true,
            panel_split_ratio: 0.5,
        }
    }
}

fn default_backend() -> String { "claude-api".to_string() }
fn default_export_format() -> String { "anim".to_string() }
fn default_fps() -> u32 { 30 }
fn default_true() -> bool { true }
fn default_context_persistence() -> String { "project".to_string() }
fn default_split_ratio() -> f64 { 0.5 }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_project_settings_roundtrip() {
        let settings = ProjectSettings {
            name: "Test Project".to_string(),
            created_at: "2026-03-20T09:00:00Z".to_string(),
            settings: AppSettings {
                active_backend: "claude-api".to_string(),
                default_export_format: "anim".to_string(),
                preview_fps: 30,
                preview_loop: true,
                context_persistence: "project".to_string(),
            },
            ui: UiState {
                sidebar_expanded: true,
                panel_split_ratio: 0.5,
            },
        };

        let json = serde_json::to_string_pretty(&settings).unwrap();
        let deserialized: ProjectSettings = serde_json::from_str(&json).unwrap();
        assert_eq!(settings, deserialized);
    }

    #[test]
    fn test_defaults_applied() {
        let json = r#"{
            "name": "Test",
            "createdAt": "2026-03-20T09:00:00Z",
            "settings": {}
        }"#;
        let settings: ProjectSettings = serde_json::from_str(json).unwrap();
        assert_eq!(settings.settings.active_backend, "claude-api");
        assert_eq!(settings.settings.preview_fps, 30);
        assert!(settings.ui.sidebar_expanded);
    }
}
