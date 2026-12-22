use super::super::fake_csp::{data_dir, reply, FakeCsp, MAX_EVENTS, SOON};
use super::*;
use std::sync::mpsc::{sync_channel, SyncSender};
use std::time::Duration;

/// Notes what the shared values are at the moment of each event.
struct Witness {
    snapshot: Arc<Snapshot>,
    seen: SyncSender<String>,
}

impl Witness {
    fn note(&self, what: &str, is_stored: bool) {
        let _ = self.seen.try_send(format!("{what} {is_stored}"));
    }
}

impl App for Witness {
    fn status_changed(&self, status: &CspStatus) {
        self.note("status", self.snapshot.status() == *status);
    }

    fn color_changed(&self, color: &PickedColor) {
        self.note("color", self.snapshot.last_rgb() == Some(color.rgb));
    }

    fn color_replied(&self, rgb: RgbColor, _changed: bool) {
        self.note("reply", self.snapshot.last_rgb() == Some(rgb));
    }

    fn scan_screen(&self) -> Result<Pairing, String> {
        Err("There is no screen.".to_string())
    }
}

#[test]
fn values_are_stored_before_their_event_and_the_event_comes_before_the_reply() {
    let inbox = Arc::new(Inbox::default());
    let snapshot = Arc::new(Snapshot::new());
    let (seen, notes) = sync_channel(MAX_EVENTS);
    let app = Witness { snapshot: Arc::clone(&snapshot), seen };
    let dir = data_dir("witness");
    let worker = Worker::new(app, dir.clone(), Arc::clone(&inbox), snapshot);
    std::thread::spawn(move || worker.run());

    let csp = FakeCsp::start();
    inbox.request(Request::WebAddress(csp.web_address()));
    let mut peer = csp.accept_login();
    for red in [10, 20] {
        let level = u32::MAX / 255 * red;
        let detail = format!(
            r#"{{"CurrentColorRed":{level},"CurrentColorGreen":0,"CurrentColorBlue":0}}"#
        );
        peer.write(&reply("SyncSubViewUIState", &detail));
    }
    for expected in ["status true", "status true", "color true", "color true", "reply true"] {
        assert_eq!(notes.recv_timeout(SOON).unwrap(), expected);
    }

    inbox.quit();
    peer.wait_until_closed();
    // Both threads hold a reference until they end.
    let deadline = Instant::now() + SOON;
    while Arc::strong_count(&inbox) > 1 {
        assert!(Instant::now() < deadline, "a thread is still running");
        std::thread::sleep(Duration::from_millis(5));
    }
    let _ = std::fs::remove_dir_all(&dir);
}
