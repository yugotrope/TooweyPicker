use crate::storage::{read_with_legacy_fallback, write_atomic};
use serde::{Deserialize, Serialize};
use std::path::Path;

const FILE_NAME: &str = "csp_session.json";

/// What the next start needs to log in without a QR code.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(Debug))]
pub struct SavedSession {
    pub host: String,
    pub port: u16,
    pub password: String,
    pub generation: String,
}

impl SavedSession {
    pub fn load(data_dir: &Path) -> Option<Self> {
        let json = read_with_legacy_fallback(data_dir, FILE_NAME).ok()??;
        serde_json::from_str(&json).ok()
    }

    pub fn save(&self, data_dir: &Path) -> Result<(), String> {
        let json = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        write_atomic(&data_dir.join(FILE_NAME), &json)
    }
}

#[cfg(test)]
#[path = "tests/session.rs"]
mod tests;
