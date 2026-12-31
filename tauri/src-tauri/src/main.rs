use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow};

#[cfg(target_os = "linux")]
use tauri::TitleBarStyle;

#[derive(Default)]
struct MiniWindowState {
    position: Mutex<Option<(i32, i32)>>,
}

fn position_file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("mini-window-position.json"))
}

fn load_saved_position(app: &AppHandle) -> Option<(i32, i32)> {
    let path = position_file(app)?;
    let contents = std::fs::read_to_string(path).ok()?;
    serde_json::from_str::<(i32, i32)>(&contents).ok()
}

fn save_position(app: &AppHandle, position: (i32, i32)) {
    let Some(path) = position_file(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(contents) = serde_json::to_string(&position) {
        let _ = std::fs::write(path, contents);
    }
}

fn record_mini_position(app: &AppHandle, mini: &WebviewWindow) {
    if let Ok(position) = mini.outer_position() {
        if let Ok(mut guard) = app.state::<MiniWindowState>().position.lock() {
            *guard = Some((position.x, position.y));
        }
        save_position(app, (position.x, position.y));
    }
}

fn snap_to_corner(mini: &WebviewWindow, main: &WebviewWindow) {
    if let Ok(Some(monitor)) = main.current_monitor() {
        let monitor_pos = monitor.position();
        let monitor_size = monitor.size();
        let mini_size = mini
            .outer_size()
            .unwrap_or(tauri::PhysicalSize::new(320, 320));

        let margin = 12;
        let x = monitor_pos.x + monitor_size.width as i32 - mini_size.width as i32 - margin;
        let y = monitor_pos.y + monitor_size.height as i32 - mini_size.height as i32 - margin;

        let _ = mini.set_position(PhysicalPosition::new(x, y));
    }
}

fn set_mini_visibility(app: &AppHandle, visible: bool) -> bool {
    let Some(mini) = app.get_webview_window("mini") else {
        return false;
    };

    if visible {
        let saved = app
            .state::<MiniWindowState>()
            .position
            .lock()
            .ok()
            .and_then(|guard| *guard);
        if let Some((x, y)) = saved {
            let _ = mini.set_position(PhysicalPosition::new(x, y));
        } else if let Some(main) = app.get_webview_window("main") {
            snap_to_corner(&mini, &main);
        }
        let _ = mini.show();
    } else {
        let was_visible = mini.is_visible().unwrap_or(false);
        record_mini_position(app, &mini);
        let _ = mini.hide();
        if was_visible {
            if let Some(main) = app.get_webview_window("main") {
                if !main.is_visible().unwrap_or(true) && !main.is_minimized().unwrap_or(false) {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
            }
        }
    }

    let _ = app.emit_to("main", "mini-visibility", visible);
    visible
}

#[tauri::command]
fn get_mini_visible(app: AppHandle) -> bool {
    app.get_webview_window("mini")
        .map(|window| window.is_visible().unwrap_or(false))
        .unwrap_or(false)
}

#[tauri::command]
fn set_mini_visible(app: AppHandle, visible: bool) -> bool {
    set_mini_visibility(&app, visible)
}

#[tauri::command]
fn toggle_mini_window(app: AppHandle) -> bool {
    let visible = get_mini_visible(app.clone());
    set_mini_visibility(&app, !visible)
}

#[tauri::command]
fn get_mini_position(app: AppHandle) -> Option<(i32, i32)> {
    app.get_webview_window("mini")
        .and_then(|window| window.outer_position().ok())
        .map(|position| (position.x, position.y))
}

#[tauri::command]
fn set_mini_position(app: AppHandle, x: i32, y: i32) {
    if let Some(window) = app.get_webview_window("mini") {
        let _ = window.set_position(PhysicalPosition::new(x, y));
        if let Ok(mut guard) = app.state::<MiniWindowState>().position.lock() {
            *guard = Some((x, y));
        }
        save_position(&app, (x, y));
    }
}

fn main() {
    tauri::Builder::default()
        .manage(MiniWindowState::default())
        .plugin(tauri_plugin_log::Builder::default().build())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["mini"])
                .build(),
        )
        .setup(|app| {
            let main_window = app
                .get_webview_window("main")
                .expect("main window should be configured");

            #[cfg(target_os = "linux")]
            {
                main_window.set_title_bar_style(TitleBarStyle::Overlay).ok();
            }

            let handle = app.handle().clone();
            if let Ok(mut guard) = app.state::<MiniWindowState>().position.lock() {
                *guard = load_saved_position(&handle);
            }

            if let Some(mini_window) = app.get_webview_window("mini") {
                // Omarchy/Hyprland pins windows titled exactly "Picture-in-Picture"
                // as borderless always-on-top popups (see its apps/pip.lua rule).
                #[cfg(target_os = "linux")]
                mini_window.set_title("Picture-in-Picture").ok();

                let app_for_move = app.handle().clone();
                mini_window.on_window_event(move |event| {
                    if let tauri::WindowEvent::Moved(position) = event {
                        if let Ok(mut guard) =
                            app_for_move.state::<MiniWindowState>().position.lock()
                        {
                            *guard = Some((position.x, position.y));
                        }
                    }
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                match window.label() {
                    "main" => {
                        if let Some(mini) = app.get_webview_window("mini") {
                            if mini.is_visible().unwrap_or(false) {
                                api.prevent_close();
                                let _ = window.hide();
                            }
                        }
                    }
                    "mini" => {
                        api.prevent_close();
                        set_mini_visibility(app, false);
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_mini_visible,
            set_mini_visible,
            toggle_mini_window,
            get_mini_position,
            set_mini_position
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
