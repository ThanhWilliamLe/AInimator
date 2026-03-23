// src-tauri/src/menu.rs
//
// Native menu bar for AI Animator.
// Builds File / Edit / View / Help menus with accelerators.
// Menu-item clicks are handled in lib.rs via on_menu_event.

use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};

pub fn build_menu(app: &tauri::App) -> Result<Menu<tauri::Wry>, tauri::Error> {
    // ── File ──────────────────────────────────────────────
    // Accelerators are omitted from custom items — the frontend keydown handler
    // manages Ctrl+N/O/I/E to avoid dual-fire (native accelerator + DOM handler).
    // The shortcut hint is shown in the label instead.
    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &MenuItem::with_id(app, "new-project", "New Project\tCtrl+N", true, None::<&str>)?,
            &MenuItem::with_id(app, "open-project", "Open Project\tCtrl+O", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "import-file", "Import File\tCtrl+I", true, None::<&str>)?,
            &MenuItem::with_id(app, "export-clips", "Export Clips\tCtrl+E", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some("Quit"))?,
        ],
    )?;

    // ── Edit ──────────────────────────────────────────────
    // Undo/Redo accelerators omitted — handled by frontend keydown handler.
    // Cut/Copy/Paste keep OS-native accelerators via PredefinedMenuItem.
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &MenuItem::with_id(app, "undo", "Undo\tCtrl+Z", true, None::<&str>)?,
            &MenuItem::with_id(app, "redo", "Redo\tCtrl+Shift+Z", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("Cut"))?,
            &PredefinedMenuItem::copy(app, Some("Copy"))?,
            &PredefinedMenuItem::paste(app, Some("Paste"))?,
        ],
    )?;

    // ── View ──────────────────────────────────────────────
    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[
            // No accelerators on view items — Space/Arrow keys must not be captured
            // globally (they need to work in text inputs). The keyboard-shortcut
            // handler already provides contextual Space/Arrow support.
            &MenuItem::with_id(app, "toggle-play", "Play / Pause", true, None::<&str>)?,
            &MenuItem::with_id(app, "step-forward", "Step Forward", true, None::<&str>)?,
            &MenuItem::with_id(app, "step-back", "Step Back", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "reset-camera", "Reset Camera", true, None::<&str>)?,
        ],
    )?;

    // ── Help ──────────────────────────────────────────────
    let about_meta = AboutMetadata {
        name: Some("AInimator".into()),
        version: Some(env!("CARGO_PKG_VERSION").into()),
        comments: Some("Generate and tweak animation clips with LLMs".into()),
        ..Default::default()
    };
    let help_menu = Submenu::with_items(
        app,
        "Help",
        true,
        &[&PredefinedMenuItem::about(app, Some("About AInimator"), Some(about_meta))?],
    )?;

    Menu::with_items(app, &[&file_menu, &edit_menu, &view_menu, &help_menu])
}
