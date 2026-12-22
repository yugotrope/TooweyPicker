use crate::storage::{read_with_legacy_fallback, write_atomic};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum PopupSize {
    Small,
    #[default]
    Medium,
    Large,
}

impl PopupSize {
    pub fn window_dimensions(self) -> (u32, u32) {
        match self {
            PopupSize::Small => (208, 246),
            PopupSize::Medium => (236, 274),
            PopupSize::Large => (276, 314),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum LaunchPosition {
    TopLeft,
    Top,
    #[default]
    TopRight,
    Left,
    Right,
    BottomLeft,
    Bottom,
    BottomRight,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum PickerMode {
    #[default]
    Wheel,
    Luma,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum WheelShape {
    #[default]
    Triangle,
    Square,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum LumaMode {
    #[default]
    Focused,
    Full,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyConfig {
    pub vk: u32,
    pub alt: bool,
    pub ctrl: bool,
    pub shift: bool,
    pub label: String,
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            vk: 0x43, // 'C'
            alt: true,
            ctrl: false,
            shift: false,
            label: "Alt+C".to_string(),
        }
    }
}

fn default_true() -> bool {
    true
}

fn default_base_color_hotkey() -> HotkeyConfig {
    HotkeyConfig {
        vk: 0x42, // 'B'
        alt: true,
        ctrl: false,
        shift: false,
        label: "Alt+B".to_string(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub theme: ThemeMode,
    pub auto_hide_with_csp: bool,
    #[serde(default = "default_true")]
    pub live_sync: bool,
    #[serde(default = "default_true")]
    pub dynamic_popup_enabled: bool,
    pub default_picker_mode: PickerMode,
    pub wheel_shape: WheelShape,
    pub luma_mode: LumaMode,
    #[serde(default = "default_true")]
    pub chromatic_luma_slider: bool,
    pub popup_size: PopupSize,
    pub launch_position: LaunchPosition,
    #[serde(default = "default_true")]
    pub trigger_alt_click: bool,
    #[serde(default = "default_true")]
    pub trigger_right_click: bool,
    pub trigger_eyedropper_tool: bool,
    pub summon_hotkey: HotkeyConfig,
    #[serde(default = "default_base_color_hotkey")]
    pub base_color_hotkey: HotkeyConfig,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: ThemeMode::Dark,
            auto_hide_with_csp: false,
            live_sync: true,
            dynamic_popup_enabled: true,
            default_picker_mode: PickerMode::Wheel,
            wheel_shape: WheelShape::Triangle,
            luma_mode: LumaMode::Focused,
            chromatic_luma_slider: true,
            popup_size: PopupSize::Medium,
            launch_position: LaunchPosition::TopRight,
            trigger_alt_click: true,
            trigger_right_click: true,
            trigger_eyedropper_tool: false,
            summon_hotkey: HotkeyConfig::default(),
            base_color_hotkey: default_base_color_hotkey(),
        }
    }
}

fn to_map(settings: &AppSettings) -> Result<Map<String, Value>, String> {
    match serde_json::to_value(settings) {
        Ok(Value::Object(map)) => Ok(map),
        Ok(_) => Err("Settings did not serialize to an object".to_string()),
        Err(e) => Err(format!("Failed to serialize settings: {e}")),
    }
}

/// Merges `patch` over `current`, rejecting the whole patch if any value is invalid.
pub fn apply_patch(
    current: &AppSettings,
    patch: &Map<String, Value>,
) -> Result<AppSettings, String> {
    let mut merged = to_map(current)?;
    merged.extend(patch.clone());
    serde_json::from_value(Value::Object(merged)).map_err(|e| format!("Invalid settings: {e}"))
}

/// Applies each stored field on its own, so an invalid one only falls back to its own default.
/// Returns `None` when `raw` is not a JSON object at all.
fn parse_settings(raw: &str) -> Option<AppSettings> {
    let stored: Map<String, Value> = serde_json::from_str(raw).ok()?;
    let mut settings = AppSettings::default();
    for (key, value) in stored {
        let field = Map::from_iter([(key, value)]);
        if let Ok(next) = apply_patch(&settings, &field) {
            settings = next;
        }
    }
    Some(settings)
}

pub fn load_settings(data_dir: &Path) -> AppSettings {
    match read_with_legacy_fallback(data_dir, "settings.json") {
        Ok(None) => AppSettings::default(),
        Ok(Some(raw)) => parse_settings(&raw).unwrap_or_else(|| {
            backup_unparseable(data_dir);
            AppSettings::default()
        }),
        Err(_) => {
            backup_unparseable(data_dir);
            AppSettings::default()
        }
    }
}

// The next save replaces settings.json, so keep the original for the user to recover.
fn backup_unparseable(data_dir: &Path) {
    let source = data_dir.join("settings.json");
    if source.exists() {
        if let Err(e) = std::fs::copy(&source, data_dir.join("settings.corrupt.json")) {
            eprintln!("Could not back up unreadable settings.json: {e}");
        }
    }
}

pub fn save_settings(data_dir: &Path, settings: &AppSettings) -> Result<(), String> {
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    write_atomic(&data_dir.join("settings.json"), &json)
}

pub struct SettingsStore {
    data_dir: PathBuf,
    current: Arc<RwLock<AppSettings>>,
    write_lock: Mutex<()>,
}

impl SettingsStore {
    pub fn load(data_dir: PathBuf) -> Self {
        let current = Arc::new(RwLock::new(load_settings(&data_dir)));
        Self {
            data_dir,
            current,
            write_lock: Mutex::new(()),
        }
    }

    pub fn shared(&self) -> Arc<RwLock<AppSettings>> {
        Arc::clone(&self.current)
    }

    pub fn get(&self) -> AppSettings {
        self.current.read().map(|g| g.clone()).unwrap_or_default()
    }

    /// Saves `patch` and then calls `on_saved(previous, next)`. The write lock covers both, so
    /// neither the file nor the notifications can land out of order. The `current` lock is not
    /// held during disk IO because the input hooks read it.
    pub fn patch(
        &self,
        patch: &Map<String, Value>,
        on_saved: impl FnOnce(&AppSettings, &AppSettings),
    ) -> Result<AppSettings, String> {
        let _writing = self
            .write_lock
            .lock()
            .map_err(|_| "Settings writer is unavailable".to_string())?;
        let previous = self.get();
        let next = apply_patch(&previous, patch)?;
        save_settings(&self.data_dir, &next)?;
        *self
            .current
            .write()
            .map_err(|_| "Settings state is unavailable".to_string())? = next.clone();
        on_saved(&previous, &next);
        Ok(next)
    }
}

#[cfg(test)]
#[path = "tests/settings.rs"]
mod tests;
