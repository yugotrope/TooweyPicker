use super::color::RgbColor;
use serde::Serialize;
use std::sync::{Mutex, MutexGuard, PoisonError};

/// The state of the connection. The web pages read this JSON.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum CspStatus {
    Disconnected { message: Option<String> },
    Scanning,
    Connecting { host: String, port: u16 },
    Connected { host: String, port: u16 },
    Error { message: String },
}

/// The latest facts about the connection, for callers that cannot wait for its thread.
pub struct Snapshot {
    status: Mutex<CspStatus>,
    last_rgb: Mutex<Option<RgbColor>>,
}

impl Snapshot {
    pub fn new() -> Self {
        Self {
            status: Mutex::new(CspStatus::Disconnected { message: None }),
            last_rgb: Mutex::new(None),
        }
    }

    pub fn status(&self) -> CspStatus {
        lock(&self.status).clone()
    }

    pub fn set_status(&self, status: CspStatus) {
        *lock(&self.status) = status;
    }

    pub fn last_rgb(&self) -> Option<RgbColor> {
        *lock(&self.last_rgb)
    }

    pub fn set_last_rgb(&self, rgb: RgbColor) {
        *lock(&self.last_rgb) = Some(rgb);
    }
}

/// The data behind these locks is valid at any time, so a panic elsewhere does not spoil it.
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
#[path = "tests/snapshot.rs"]
mod tests;
