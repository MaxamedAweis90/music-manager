use std::sync::Arc;
use tauri::{
    Manager, WebviewUrl, WebviewWindowBuilder,
    Emitter, Listener,
};

#[cfg(target_os = "linux")]
use tauri::TitleBarStyle;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default().build())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            let main_window = app.get_webview_window("main").unwrap();

            #[cfg(target_os = "linux")]
            {
                main_window.set_title_bar_style(TitleBarStyle::Overlay).ok();
            }

            // Create mini player window
            let mini_window = WebviewWindowBuilder::new(
                app,
                "mini",
                WebviewUrl::App("/mini".into())
            )
            .title("UgaasWave Mini")
            .inner_size(320.0, 320.0)
            .min_inner_size(280.0, 280.0)
            .max_inner_size(400.0, 400.0)
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()?;

            // Listen for toggle-mini event from main window
            let mini_clone = mini_window.clone();
            let main_clone = main_window.clone();
            main_window.listen("toggle-mini", move |_| {
                let visible = !mini_clone.is_visible().unwrap_or(false);
                if visible {
                    mini_clone.hide().unwrap();
                } else {
                    mini_clone.show().unwrap();
                    snap_to_corner(&mini_clone, &main_clone);
                }
            });

            // Listen for mini window position changes to persist
            let mini_clone2 = mini_window.clone();
            mini_window.on_window_event(move |event| {
                if let tauri::WindowEvent::Moved(_) = event {
                    // Position changed - could persist here
                    let _ = mini_clone2.emit("position-changed", ());
                }
            });

            // Sync playback state between windows via events
            let mini_clone3 = mini_window.clone();
            main_window.listen("playback-state", move |event| {
                let _ = mini_clone3.emit("playback-state", event.payload());
            });

            let main_clone2 = main_window.clone();
            mini_window.listen("playback-state", move |event| {
                let _ = main_clone2.emit("playback-state", event.payload());
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    // If mini player is visible, hide main instead of closing app
                    if window.label() == "main" {
                        if let Some(mini) = window.app_handle().get_webview_window("mini") {
                            if mini.is_visible().unwrap_or(false) {
                                api.prevent_close();
                                let _ = window.hide();
                            }
                        }
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_mini_visible,
            set_mini_visible,
            get_mini_position,
            set_mini_position
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn snap_to_corner(mini: &tauri::WebviewWindow, main: &tauri::WebviewWindow) {
    if let Ok(Some(monitor)) = main.current_monitor() {
        let monitor_pos = monitor.position();
        let monitor_size = monitor.size();
        let mini_size = mini.outer_size().unwrap_or(tauri::PhysicalSize::new(320, 320));
        
        let margin = 12;
        let x = monitor_pos.x + monitor_size.width as i32 - mini_size.width as i32 - margin;
        let y = monitor_pos.y + monitor_size.height as i32 - mini_size.height as i32 - margin;
        
        let _ = mini.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

#[tauri::command]
fn get_mini_visible(app: tauri::AppHandle) -> bool {
    app.get_webview_window("mini")
        .map(|w| w.is_visible().unwrap_or(false))
        .unwrap_or(false)
}

#[tauri::command]
fn set_mini_visible(app: tauri::AppHandle, visible: bool) {
    if let Some(window) = app.get_webview_window("mini") {
        if visible {
            let _ = window.show();
            if let Some(main) = app.get_webview_window("main") {
                snap_to_corner(&window, &main);
            }
        } else {
            let _ = window.hide();
        }
    }
}

#[tauri::command]
fn get_mini_position(app: tauri::AppHandle) -> Option<(i32, i32)> {
    app.get_webview_window("mini")
        .and_then(|w| w.outer_position().ok())
        .map(|p| (p.x, p.y))
}

#[tauri::command]
fn set_mini_position(app: tauri::AppHandle, x: i32, y: i32) {
    if let Some(window) = app.get_webview_window("mini") {
        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
    }
}