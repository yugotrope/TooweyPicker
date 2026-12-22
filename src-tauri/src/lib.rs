pub mod csp;
pub mod settings;
mod storage;
mod tray;
mod win32;

use base64::{engine::general_purpose::STANDARD, Engine};
use csp::{CspBridge, CspStatus, PickedColor, RgbColor};
use serde::Serialize;
use serde_json::{Map, Value};
use settings::{AppSettings, LumaMode, PickerMode, SettingsStore, WheelShape};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, State};
use win32::PopupCoordinator;

struct AppState {
    csp: CspBridge,
    auto_hide_with_csp: Arc<AtomicBool>,
    settings: Arc<SettingsStore>,
    popup: PopupCoordinator,
    data_dir: PathBuf,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PickerPrefsPayload {
    source: String,
    value_locked: bool,
    wheel_shape: WheelShape,
    luma_mode: LumaMode,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PickerColorPayload {
    source: String,
    #[serde(flatten)]
    color: PickedColor,
}

#[tauri::command]
fn csp_get_status(state: State<AppState>) -> CspStatus {
    state.csp.current_status()
}

#[tauri::command]
fn csp_scan_and_connect(state: State<AppState>) {
    state.csp.scan_and_connect();
}

#[tauri::command]
fn csp_connect_url(state: State<AppState>, url: String) {
    state.csp.connect_from_url(url);
}

#[tauri::command]
fn csp_reconnect(state: State<AppState>) {
    state.csp.reconnect_saved();
}

#[tauri::command]
fn csp_disconnect(state: State<AppState>) {
    state.csp.disconnect();
}

#[tauri::command]
fn csp_set_color(
    state: State<AppState>,
    r: u8,
    g: u8,
    b: u8,
    hue: Option<f64>,
    saturation: Option<f64>,
) {
    let rgb = RgbColor { r, g, b };
    state.csp.set_color(PickedColor { rgb, hue, saturation });
}

#[tauri::command]
fn set_window_focusable(window: tauri::WebviewWindow, focusable: bool) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = window.hwnd() {
        win32::set_allow_activate(hwnd.0 as isize, focusable);
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (window, focusable);
}

#[tauri::command]
fn show_window_no_activate(window: tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = window.hwnd() {
        win32::apply_overlay_styles(hwnd.0 as isize);
        win32::reveal_main_window(hwnd.0 as isize);
    }
    #[cfg(not(target_os = "windows"))]
    let _ = window.show();
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> AppSettings {
    state.settings.get()
}

fn on_settings_saved(app: &AppHandle, previous: &AppSettings, next: &AppSettings) {
    let state = app.state::<AppState>();
    if previous.auto_hide_with_csp != next.auto_hide_with_csp {
        state
            .auto_hide_with_csp
            .store(next.auto_hide_with_csp, Ordering::SeqCst);
        win32::on_auto_hide_toggled(next.auto_hide_with_csp);
    }

    if !next.dynamic_popup_enabled {
        state.popup.hide();
    }

    if previous.popup_size != next.popup_size {
        if let Some(popup_win) = app.get_webview_window("popup") {
            let (w, h) = next.popup_size.window_dimensions();
            let _ = popup_win.set_size(LogicalSize::new(f64::from(w), f64::from(h)));
        }
    }

    let _ = app.emit("settings:changed", next.clone());
    if previous.default_picker_mode != next.default_picker_mode
        || previous.wheel_shape != next.wheel_shape
        || previous.luma_mode != next.luma_mode
    {
        let _ = app.emit(
            "picker:prefs-sync",
            PickerPrefsPayload {
                source: "settings".to_string(),
                value_locked: next.default_picker_mode == PickerMode::Luma,
                wheel_shape: next.wheel_shape,
                luma_mode: next.luma_mode,
            },
        );
    }
}

#[tauri::command]
async fn patch_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    patch: Map<String, Value>,
) -> Result<AppSettings, String> {
    let settings = Arc::clone(&state.settings);
    tauri::async_runtime::spawn_blocking(move || {
        settings.patch(&patch, |previous, next| {
            on_settings_saved(&app, previous, next)
        })
    })
    .await
    .map_err(|e| format!("Save settings task failed: {e}"))?
}

fn show_settings_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// Closing Settings only hides it, and the page cannot tell, so it gets an event.
fn hide_settings_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.hide();
        let _ = app.emit_to("settings", "settings:hidden", ());
    }
}

#[tauri::command]
fn open_settings_window(app: AppHandle, tab: Option<String>) {
    show_settings_window(&app);
    if let Some(t) = tab {
        let _ = app.emit_to("settings", "settings:open-tab", t);
    }
}

#[tauri::command]
fn close_settings_window(app: AppHandle) {
    hide_settings_window(&app);
}

#[tauri::command]
fn broadcast_picker_prefs(
    app: AppHandle,
    source: String,
    value_locked: bool,
    wheel_shape: WheelShape,
    luma_mode: LumaMode,
) {
    let _ = app.emit(
        "picker:prefs-sync",
        PickerPrefsPayload {
            source,
            value_locked,
            wheel_shape,
            luma_mode,
        },
    );
}

#[tauri::command]
fn broadcast_picker_color(
    app: AppHandle,
    source: String,
    r: u8,
    g: u8,
    b: u8,
    hue: Option<f64>,
    saturation: Option<f64>,
) {
    let rgb = RgbColor { r, g, b };
    let color = PickedColor { rgb, hue, saturation };
    let _ = app.emit("picker:color-sync", PickerColorPayload { source, color });
}

#[tauri::command]
async fn copy_png_base64_to_clipboard(data_url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let b64 = data_url
            .split_once(',')
            .map(|(_, rest)| rest)
            .unwrap_or(&data_url);
        let bytes = STANDARD
            .decode(b64)
            .map_err(|e| format!("Invalid base64 image: {e}"))?;
        win32::copy_png_to_clipboard(&bytes)
    })
    .await
    .map_err(|e| format!("Clipboard task failed: {e}"))?
}

#[tauri::command]
async fn load_presets(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || storage::load_presets_json(&dir))
        .await
        .map_err(|e| format!("Load presets task failed: {e}"))?
}

#[tauri::command]
async fn save_presets(state: State<'_, AppState>, json: String) -> Result<(), String> {
    let dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || storage::save_presets_json(&dir, &json))
        .await
        .map_err(|e| format!("Save presets task failed: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must stay the first plugin so a second launch exits before creating windows or hooks.
        .plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {
            win32::summon_main_window();
        }))
        .on_window_event(|window, event| match window.label() {
            "main"
                if matches!(
                    event,
                    tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
                ) =>
            {
                window.app_handle().exit(0);
            }
            "settings" => {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    hide_settings_window(window.app_handle());
                }
            }
            label => {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    win32::cache_window_handle(label, 0);
                }
            }
        })
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;

            #[cfg(target_os = "windows")]
            for (label, window) in app.webview_windows() {
                if let Ok(hwnd) = window.hwnd() {
                    win32::cache_window_handle(&label, hwnd.0 as isize);
                }
            }

            let settings = Arc::new(SettingsStore::load(data_dir.clone()));
            let settings_state = settings.shared();
            let initial_settings = settings.get();
            let auto_hide = Arc::new(AtomicBool::new(initial_settings.auto_hide_with_csp));

            let popup = PopupCoordinator::new(app.handle().clone(), Arc::clone(&settings_state));
            let bridge = CspBridge::new(app.handle().clone(), data_dir.clone(), popup.clone());

            // Try to reconnect to a previously saved CSP session silently on startup
            bridge.reconnect_saved();

            let bridge_for_poll = bridge.clone();
            let bridge_for_rgb = bridge.clone();
            let popup_for_hook = popup.clone();

            app.manage(AppState {
                csp: bridge,
                auto_hide_with_csp: Arc::clone(&auto_hide),
                settings,
                popup,
                data_dir,
            });

            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                if let Ok(hwnd) = window.hwnd() {
                    win32::apply_overlay_styles(hwnd.0 as isize);
                }
            }

            if let Some(popup_win) = app.get_webview_window("popup") {
                let (w, h) = initial_settings.popup_size.window_dimensions();
                let _ = popup_win.set_size(LogicalSize::new(f64::from(w), f64::from(h)));
                #[cfg(target_os = "windows")]
                if let Ok(hwnd) = popup_win.hwnd() {
                    win32::apply_popup_styles(hwnd.0 as isize);
                }
            }

            if let Err(e) = tray::create(app.handle()) {
                eprintln!("Could not create the tray icon: {e}");
            }

            win32::start_csp_focus_watcher(
                app.handle().clone(),
                auto_hide,
                popup_for_hook,
                settings_state,
                Arc::new(move || bridge_for_poll.poll_now()),
                Arc::new(move || bridge_for_rgb.last_known_rgb()),
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            csp_get_status,
            csp_scan_and_connect,
            csp_connect_url,
            csp_reconnect,
            csp_disconnect,
            csp_set_color,
            set_window_focusable,
            show_window_no_activate,
            get_settings,
            patch_settings,
            open_settings_window,
            close_settings_window,
            broadcast_picker_prefs,
            broadcast_picker_color,
            copy_png_base64_to_clipboard,
            load_presets,
            save_presets,
        ])
        .run(tauri::generate_context!())
        .expect("error while running TooweyPicker");
}
