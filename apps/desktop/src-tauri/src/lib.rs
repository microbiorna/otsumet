mod engine;

use tauri::{Manager, RunEvent};

/// Shows an exported file in Finder or Explorer.
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

/// Prints a startup failure of the interface, which otherwise only shows inside the window.
#[tauri::command]
fn report_failure(message: String) {
    eprintln!("interface: {message}");
}

/// The standard macOS menu, minus Undo and Redo: their shortcuts belong to the image editor,
/// and a native menu item would swallow them.
#[cfg(target_os = "macos")]
fn menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{AboutMetadata, MenuBuilder, SubmenuBuilder};

    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        ..Default::default()
    };
    let main = SubmenuBuilder::new(app, &info.name)
        .about(Some(about))
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .fullscreen()
        .separator()
        .close_window()
        .build()?;
    MenuBuilder::new(app)
        .items(&[&main, &edit, &window])
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .manage(engine::Engine::default())
        .invoke_handler(tauri::generate_handler![
            engine::engine_connection,
            reveal_path,
            report_failure
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_menu(menu(app.handle())?)?;
            #[cfg(not(target_os = "macos"))]
            let _ = app;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the application could not be started")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<engine::Engine>().stop();
            }
        });
}
