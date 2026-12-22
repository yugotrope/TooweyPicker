use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn legacy_data_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|base| PathBuf::from(base).join("TooweyPicker"))
}

pub fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create data directory: {e}"))?;
    }
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data.json");
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_path = path.with_file_name(format!(".{file_name}.tmp.{}.{seq}", std::process::id()));
    std::fs::write(&tmp_path, contents)
        .map_err(|e| format!("Failed to write temp file: {e}"))?;
    std::fs::rename(&tmp_path, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp_path);
        format!("Failed to commit file atomically: {e}")
    })
}

pub fn read_with_legacy_fallback(data_dir: &Path, file_name: &str) -> Result<Option<String>, String> {
    let primary = data_dir.join(file_name);
    if primary.exists() {
        return std::fs::read_to_string(&primary)
            .map(Some)
            .map_err(|e| format!("Failed to read {file_name}: {e}"));
    }

    if let Some(legacy_dir) = legacy_data_dir() {
        let legacy_path = legacy_dir.join(file_name);
        if legacy_path != primary && legacy_path.exists() {
            return std::fs::read_to_string(&legacy_path)
                .map(Some)
                .map_err(|e| format!("Failed to read legacy {file_name}: {e}"));
        }
    }

    Ok(None)
}

pub fn load_presets_json(data_dir: &Path) -> Result<Option<String>, String> {
    read_with_legacy_fallback(data_dir, "presets.json")
}

pub fn save_presets_json(data_dir: &Path, json: &str) -> Result<(), String> {
    serde_json::from_str::<serde::de::IgnoredAny>(json)
        .map_err(|e| format!("Presets are not valid JSON: {e}"))?;
    write_atomic(&data_dir.join("presets.json"), json)
}

#[cfg(test)]
#[path = "tests/storage.rs"]
mod tests;
