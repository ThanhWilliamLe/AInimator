use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::llm::ipc::EngineState;
use crate::models::*;
use crate::project::io;

// ---------------------------------------------------------------------------
// IPC response type — maps to frontend ProjectState type
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectStateResponse {
    pub name: String,
    pub path: String,
    pub created_at: String,
    pub settings: SettingsResponse,
    pub ui: UiResponse,
    pub skeleton: Option<Skeleton>,
    pub clips: Vec<AnimationClip>,
    pub context: ContextResponse,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsResponse {
    pub active_backend: String,
    pub default_export_format: String,
    pub preview_fps: u32,
    pub preview_loop: bool,
    pub context_persistence: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiResponse {
    pub sidebar_expanded: bool,
    pub panel_split_ratio: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextResponse {
    pub style_profile: Option<StyleProfile>,
    pub references: ContextReferences,
}

impl From<io::ProjectState> for ProjectStateResponse {
    fn from(state: io::ProjectState) -> Self {
        Self {
            name: state.settings.name.clone(),
            path: state.project_path.to_string_lossy().to_string(),
            created_at: state.settings.created_at.clone(),
            settings: SettingsResponse {
                active_backend: state.settings.settings.active_backend.clone(),
                default_export_format: state.settings.settings.default_export_format.clone(),
                preview_fps: state.settings.settings.preview_fps,
                preview_loop: state.settings.settings.preview_loop,
                context_persistence: state.settings.settings.context_persistence.clone(),
            },
            ui: UiResponse {
                sidebar_expanded: state.settings.ui.sidebar_expanded,
                panel_split_ratio: state.settings.ui.panel_split_ratio,
            },
            skeleton: state.skeleton,
            clips: state.clips,
            context: ContextResponse {
                style_profile: state.style_profile,
                references: state.context_refs.unwrap_or(ContextReferences {
                    clips: vec![],
                    updated_at: String::new(),
                }),
            },
        }
    }
}

// ---------------------------------------------------------------------------
// IPC Payloads
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectPayload {
    pub project_path: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadProjectPayload {
    pub project_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSettingsPayload {
    pub settings: serde_json::Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSkeletonPayload {
    pub bones: Vec<serde_json::Value>,
    pub bone_count: usize,
    #[serde(rename = "type")]
    pub skeleton_type: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportAnimPayload {
    pub file_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveClipPayload {
    pub clip_id: String,
    pub clip_data: AnimationClip,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteClipPayload {
    pub clip_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateClipPayload {
    pub source_clip_id: String,
    pub new_clip_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameClipPayload {
    pub clip_id: String,
    pub new_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBoneMappingPayload {
    pub skeleton_id: String,
    pub mappings: HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DescribeBonesPayload {
    pub descriptions: HashMap<String, String>,
}

// ---------------------------------------------------------------------------
// IPC Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn create_project(
    engine_state: State<'_, EngineState>,
    payload: CreateProjectPayload,
) -> Result<ProjectStateResponse, String> {
    let path = std::path::Path::new(&payload.project_path);
    let settings = io::create_project(path, &payload.name)?;

    // Initialize engine for this project
    init_engine(&engine_state, path).await;

    // Build response directly from the returned settings — no need to
    // re-read from disk since we just wrote a fresh, empty project.
    Ok(ProjectStateResponse {
        name: settings.name.clone(),
        path: path.to_string_lossy().to_string(),
        created_at: settings.created_at.clone(),
        settings: SettingsResponse {
            active_backend: settings.settings.active_backend,
            default_export_format: settings.settings.default_export_format,
            preview_fps: settings.settings.preview_fps,
            preview_loop: settings.settings.preview_loop,
            context_persistence: settings.settings.context_persistence,
        },
        ui: UiResponse {
            sidebar_expanded: settings.ui.sidebar_expanded,
            panel_split_ratio: settings.ui.panel_split_ratio,
        },
        skeleton: None,
        clips: vec![],
        context: ContextResponse {
            style_profile: None,
            references: ContextReferences {
                clips: vec![],
                updated_at: String::new(),
            },
        },
    })
}

#[tauri::command]
pub async fn load_project(
    engine_state: State<'_, EngineState>,
    payload: LoadProjectPayload,
) -> Result<ProjectStateResponse, String> {
    let path = std::path::Path::new(&payload.project_path);
    if !path.join("project.json").exists() {
        return Err(format!("No project found at {:?}", path));
    }
    let project = io::load_project(path)?;

    // Initialize engine for this project
    init_engine(&engine_state, path).await;

    Ok(ProjectStateResponse::from(project))
}

#[tauri::command]
pub async fn save_project_settings(
    engine_state: State<'_, EngineState>,
    payload: SaveSettingsPayload,
) -> Result<serde_json::Value, String> {
    // Scope the lock so it's released before potential re-init
    let (project_path, backend_changed) = {
        let guard = engine_state.engine.lock().await;
        let engine = guard.as_ref().ok_or("Engine not initialized")?;
        let project_path = engine.project_path().to_path_buf();

        let mut current = io::load_project(&project_path)
            .map(|p| p.settings)
            .unwrap_or_else(|_| {
                ProjectSettings {
                    name: "Project".to_string(),
                    created_at: iso_now(),
                    settings: AppSettings {
                        active_backend: "claude-api".to_string(),
                        default_export_format: "anim".to_string(),
                        preview_fps: 30,
                        preview_loop: true,
                        context_persistence: "project".to_string(),
                    },
                    ui: UiState::default(),
                }
            });

        // Track whether activeBackend actually changed (not just present)
        let old_backend = current.settings.active_backend.clone();
        let mut backend_changed = false;

        if let Some(obj) = payload.settings.as_object() {
            if let Some(backend) = obj.get("activeBackend").and_then(|v| v.as_str()) {
                if backend != old_backend {
                    backend_changed = true;
                }
                current.settings.active_backend = backend.to_string();
            }
            if let Some(fps) = obj.get("previewFps").and_then(|v| v.as_u64()) {
                current.settings.preview_fps = fps as u32;
            }
            if let Some(looping) = obj.get("previewLoop").and_then(|v| v.as_bool()) {
                current.settings.preview_loop = looping;
            }
            if let Some(fmt) = obj.get("defaultExportFormat").and_then(|v| v.as_str()) {
                current.settings.default_export_format = fmt.to_string();
            }
            if let Some(cp) = obj.get("contextPersistence").and_then(|v| v.as_str()) {
                current.settings.context_persistence = cp.to_string();
            }
        }

        io::save_project_settings(&project_path, &current)?;
        (project_path, backend_changed)
    }; // guard dropped here

    // Re-initialize engine only if backend actually changed
    if backend_changed {
        init_engine(&engine_state, &project_path).await;
    }

    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn import_skeleton(
    engine_state: State<'_, EngineState>,
    payload: ImportSkeletonPayload,
) -> Result<serde_json::Value, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    let project_path = engine.project_path();

    let skeleton_type = match payload.skeleton_type.as_str() {
        "humanoid" => SkeletonType::Humanoid,
        "mechanical" => SkeletonType::Mechanical,
        _ => SkeletonType::Generic,
    };

    // Convert bone JSON to Bone structs
    type BoneData = (String, Option<String>, [f64; 3], [f64; 4]);
    let bones: Vec<BoneData> = payload.bones
        .iter()
        .filter_map(|b| {
            let name = b.get("name")?.as_str()?.to_string();
            let parent = b.get("parent").and_then(|p| p.as_str()).map(|s| s.to_string());
            let pos = [0.0, 0.0, 0.0]; // default rest pos
            let rot = [0.0, 0.0, 0.0, 1.0]; // identity quaternion
            Some((name, parent, pos, rot))
        })
        .collect();

    let skeleton = Skeleton::from_bones("imported", skeleton_type, bones);
    let saved = io::import_skeleton(project_path, skeleton)?;
    let skeleton_id = format!("s_{}", &saved.name);

    Ok(serde_json::json!({ "skeletonId": skeleton_id }))
}

#[tauri::command]
pub async fn import_anim_file(
    engine_state: State<'_, EngineState>,
    payload: ImportAnimPayload,
) -> Result<AnimationClip, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    let project_path = engine.project_path();

    let content = std::fs::read_to_string(&payload.file_path)
        .map_err(|e| format!("Failed to read .anim file: {}", e))?;

    let clip_id = generate_clip_id();
    let clip = crate::anim::parser::parse_anim(&content, &clip_id)?;
    io::save_clip(project_path, &clip)?;
    Ok(clip)
}

#[tauri::command]
pub async fn save_clip(
    engine_state: State<'_, EngineState>,
    payload: SaveClipPayload,
) -> Result<serde_json::Value, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    io::save_clip(engine.project_path(), &payload.clip_data)?;
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn delete_clip(
    engine_state: State<'_, EngineState>,
    payload: DeleteClipPayload,
) -> Result<serde_json::Value, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    io::delete_clip(engine.project_path(), &payload.clip_id)?;
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn duplicate_clip(
    engine_state: State<'_, EngineState>,
    payload: DuplicateClipPayload,
) -> Result<serde_json::Value, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    let project_path = engine.project_path();

    let source_path = project_path.join("clips").join(format!("{}.json", payload.source_clip_id));
    let source: AnimationClip = serde_json::from_str(
        &std::fs::read_to_string(&source_path)
            .map_err(|e| format!("Failed to read source clip: {}", e))?
    ).map_err(|e| format!("Failed to parse source clip: {}", e))?;

    let new_clip = io::duplicate_clip(project_path, &source, Some(&payload.new_clip_name))?;
    Ok(serde_json::json!({ "clip": new_clip }))
}

#[tauri::command]
pub async fn rename_clip(
    engine_state: State<'_, EngineState>,
    payload: RenameClipPayload,
) -> Result<serde_json::Value, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    io::rename_clip(engine.project_path(), &payload.clip_id, &payload.new_name)?;
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn save_bone_mapping(
    engine_state: State<'_, EngineState>,
    payload: SaveBoneMappingPayload,
) -> Result<serde_json::Value, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    io::save_bone_mapping(engine.project_path(), payload.mappings)?;

    let skeleton_path = engine.project_path().join("model").join("skeleton.json");
    let updated: Skeleton = serde_json::from_str(
        &std::fs::read_to_string(&skeleton_path)
            .map_err(|e| format!("Failed to read skeleton: {}", e))?
    ).map_err(|e| format!("Failed to parse skeleton: {}", e))?;

    Ok(serde_json::json!({ "updatedSkeleton": updated }))
}

#[tauri::command]
pub async fn describe_bones(
    engine_state: State<'_, EngineState>,
    payload: DescribeBonesPayload,
) -> Result<serde_json::Value, String> {
    let engine = engine_state.engine.lock().await;
    let engine = engine.as_ref().ok_or("Engine not initialized")?;
    io::describe_bones(engine.project_path(), payload.descriptions)?;

    let skeleton_path = engine.project_path().join("model").join("skeleton.json");
    let updated: Skeleton = serde_json::from_str(
        &std::fs::read_to_string(&skeleton_path)
            .map_err(|e| format!("Failed to read skeleton: {}", e))?
    ).map_err(|e| format!("Failed to parse skeleton: {}", e))?;

    Ok(serde_json::json!({ "updatedSkeleton": updated }))
}

// ---------------------------------------------------------------------------
// API Key
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetApiKeyPayload {
    pub api_key: String,
}

#[tauri::command]
pub async fn set_api_key(
    engine_state: State<'_, EngineState>,
    payload: SetApiKeyPayload,
) -> Result<serde_json::Value, String> {
    use crate::llm::engine::{AnimationEngine, EngineConfig};
    use std::sync::Arc;

    // Only re-create engine with API key if the current backend is claude-api.
    // CLI backends don't use API keys — they handle auth independently.
    let mut guard = engine_state.engine.lock().await;
    if let Some(engine) = guard.as_ref() {
        let project_path = engine.project_path().clone();

        // Check current project settings for backend type
        let active_backend = io::load_project(&project_path)
            .map(|p| p.settings.settings.active_backend)
            .unwrap_or_else(|_| "claude-api".to_string());

        if active_backend == "claude-api" {
            let old = guard.take();
            drop(old); // clean up old engine
            *guard = Some(Arc::new(AnimationEngine::with_claude_api(
                project_path,
                payload.api_key,
                EngineConfig::default(),
            )));
        }
        // For CLI backends, API key is ignored — CLI handles its own auth
    }
    Ok(serde_json::json!({ "ok": true }))
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn iso_now() -> String {
    chrono::Utc::now().to_rfc3339()
}

/// Initialize the animation engine for a project.
///
/// Reads the project's `activeBackend` setting to determine which LLM backend
/// to use. Falls back to Claude API if the setting is missing or unrecognized.
async fn init_engine(engine_state: &EngineState, project_path: &std::path::Path) {
    use crate::llm::backend::{BackendType, CliBackendConfig};
    use crate::llm::cli_backend::CliLlmBackend;
    use crate::llm::engine::{AnimationEngine, EngineConfig};
    use std::sync::Arc;

    let active_backend = io::load_project(project_path)
        .map(|p| p.settings.settings.active_backend)
        .unwrap_or_else(|_| "claude-api".to_string());

    let engine = match active_backend.as_str() {
        "claude-code-cli" => {
            let cli = CliLlmBackend::claude_code(CliBackendConfig::default());
            AnimationEngine::with_cli_backend(
                project_path.to_path_buf(),
                cli,
                BackendType::ClaudeCodeCli,
                EngineConfig::default(),
            ).expect("ClaudeCodeCli backend init should not fail")
        }
        "gemini-cli" => {
            let cli = CliLlmBackend::gemini(CliBackendConfig::default());
            AnimationEngine::with_cli_backend(
                project_path.to_path_buf(),
                cli,
                BackendType::GeminiCli,
                EngineConfig::default(),
            ).expect("GeminiCli backend init should not fail")
        }
        _ => {
            // Claude API — API key loaded later via set_api_key
            AnimationEngine::with_claude_api(
                project_path.to_path_buf(),
                String::new(),
                EngineConfig::default(),
            )
        }
    };

    // Clean up old engine's processes before replacing
    let mut guard = engine_state.engine.lock().await;
    if let Some(old_engine) = guard.take() {
        // Best-effort cleanup — kill_on_drop handles the rest
        drop(old_engine);
    }
    *guard = Some(Arc::new(engine));
}
