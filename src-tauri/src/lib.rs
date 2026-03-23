pub mod anim;
pub mod bone;
pub mod export;
pub mod llm;
pub mod menu;
pub mod models;
pub mod project;
pub mod validation;
pub mod version;

use llm::ipc::EngineState;
use tauri::Emitter;

// NOTE: CSP in tauri.conf.json includes 'unsafe-eval' because Three.js
// requires it for WebGL shader compilation at runtime. This is a known
// upstream requirement and cannot be removed without breaking 3D rendering.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(EngineState::new())
        .setup(|app| {
            let menu = menu::build_menu(app)?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let event_name = match event.id().as_ref() {
                "new-project" => Some("app:new-project"),
                "open-project" => Some("app:open-project"),
                "import-file" => Some("app:import-file"),
                "export-clips" => Some("app:export-clips"),
                "undo" => Some("app:undo"),
                "redo" => Some("app:redo"),
                "toggle-play" => Some("app:toggle-play"),
                "step-forward" => Some("app:step-forward"),
                "step-back" => Some("app:step-back"),
                "reset-camera" => Some("app:reset-camera"),
                _ => None,
            };
            if let Some(name) = event_name {
                let _ = app.emit(name, ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            // LLM commands
            llm::ipc::generate_animation,
            llm::ipc::tweak_animation,
            llm::ipc::vary_animation,
            llm::ipc::analyze_context,
            llm::ipc::clear_session,
            llm::ipc::update_context_references,
            llm::ipc::confirm_context,
            llm::ipc::export_clips,
            // Project lifecycle commands
            project::ipc::create_project,
            project::ipc::load_project,
            project::ipc::save_project_settings,
            project::ipc::import_skeleton,
            project::ipc::import_anim_file,
            project::ipc::save_clip,
            project::ipc::delete_clip,
            project::ipc::duplicate_clip,
            project::ipc::rename_clip,
            project::ipc::save_bone_mapping,
            project::ipc::describe_bones,
            project::ipc::set_api_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
