use super::color::{PickedColor, RgbColor};
use super::inbox::{Inbox, Request};
use super::pairing::Pairing;
use super::scan::scan_screen;
use super::snapshot::{CspStatus, Snapshot};
use super::worker::{App, Worker};
use crate::win32::PopupCoordinator;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

/// The app's handle on the connection. No method waits for the network or the screen.
#[derive(Clone)]
pub struct CspBridge {
    shared: Arc<Shared>,
}

struct Shared {
    inbox: Arc<Inbox>,
    snapshot: Arc<Snapshot>,
}

impl Drop for Shared {
    fn drop(&mut self) {
        self.inbox.quit();
    }
}

impl CspBridge {
    pub fn new(app: AppHandle, data_dir: PathBuf, popup: PopupCoordinator) -> Self {
        Self::start(TauriApp { app, popup }, data_dir)
    }

    pub(super) fn start(app: impl App, data_dir: PathBuf) -> Self {
        let inbox = Arc::new(Inbox::default());
        let snapshot = Arc::new(Snapshot::new());
        let worker = Worker::new(app, data_dir, Arc::clone(&inbox), Arc::clone(&snapshot));
        let thread = std::thread::Builder::new().name("csp-worker".into());
        if let Err(e) = thread.spawn(move || worker.run()) {
            let message = format!("Could not start the connection to Clip Studio Paint: {e}");
            snapshot.set_status(CspStatus::Error { message });
        }
        Self { shared: Arc::new(Shared { inbox, snapshot }) }
    }

    pub fn current_status(&self) -> CspStatus {
        self.shared.snapshot.status()
    }

    /// The last color sent or received, also after disconnecting.
    pub fn last_known_rgb(&self) -> Option<RgbColor> {
        self.shared.snapshot.last_rgb()
    }

    pub fn scan_and_connect(&self) {
        self.shared.inbox.request(Request::Scan);
    }

    pub fn connect_from_url(&self, url: String) {
        self.shared.inbox.request(Request::WebAddress(url));
    }

    pub fn reconnect_saved(&self) {
        self.shared.inbox.request(Request::SavedSession);
    }

    pub fn disconnect(&self) {
        self.shared.inbox.request(Request::Disconnect);
    }

    pub fn set_color(&self, color: PickedColor) {
        self.shared.inbox.set_color(color);
    }

    pub fn poll_now(&self) {
        self.shared.inbox.poll_now();
    }
}

struct TauriApp {
    app: AppHandle,
    popup: PopupCoordinator,
}

impl App for TauriApp {
    fn status_changed(&self, status: &CspStatus) {
        let _ = self.app.emit("csp:status-changed", status);
    }

    fn color_changed(&self, color: &PickedColor) {
        let _ = self.app.emit("csp:color-changed", color);
    }

    fn color_replied(&self, rgb: RgbColor, changed: bool) {
        self.popup.notify_csp_reply(rgb, changed);
    }

    fn scan_screen(&self) -> Result<Pairing, String> {
        scan_screen()
    }
}
