//! Stand-ins for Clip Studio Paint and for the app around the connection.

use super::color::{PickedColor, RgbColor};
use super::pairing::Pairing;
use super::snapshot::CspStatus;
use super::worker::App;
use super::CspBridge;
use serde_json::Value;
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, sync_channel, Receiver, Sender, SyncSender};
use std::sync::Once;
use std::time::{Duration, Instant};

/// For things that must happen. Generous, because the PC can be busy.
pub const SOON: Duration = Duration::from_secs(10);

/// More than any test causes. What comes on top is lost instead of filling the memory.
pub const MAX_EVENTS: usize = 1_000;
const MAX_UNREAD_BYTES: usize = 64 * 1024;

/// An empty folder for one test. Tests must never see the session of the person who runs them, so
/// the older folder that the app falls back to is replaced as well.
pub fn data_dir(tag: &str) -> PathBuf {
    static HIDE_REAL_APPDATA: Once = Once::new();
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let temp = std::env::temp_dir();
    HIDE_REAL_APPDATA
        .call_once(|| std::env::set_var("APPDATA", temp.join("toowey_csp_test_does_not_exist")));
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = temp.join(format!("toowey_csp_test_{tag}_{}_{seq}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// The address in a QR code that holds this text.
pub fn web_address(text: &str) -> String {
    let mask = [0x74, 0xB2, 0x92, 0x5B, 0x4A, 0x21, 0xDA];
    let bytes: Vec<u8> = text.bytes().enumerate().map(|(i, b)| b ^ mask[i % 7]).collect();
    format!("https://companion.clip-studio.com/rc/fr?s={}", hex::encode(bytes))
}

pub struct FakeCsp {
    listener: TcpListener,
}

impl FakeCsp {
    pub fn start() -> Self {
        Self::start_on("127.0.0.1")
    }

    pub fn start_on(host: &str) -> Self {
        Self { listener: TcpListener::bind((host, 0)).unwrap() }
    }

    pub fn port(&self) -> u16 {
        self.listener.local_addr().unwrap().port()
    }

    pub fn web_address(&self) -> String {
        web_address(&format!("127.0.0.1\t{}\told-pass\tG#5", self.port()))
    }

    pub fn accept(&self) -> Peer {
        self.listener.set_nonblocking(true).unwrap();
        let deadline = Instant::now() + SOON;
        loop {
            match self.listener.accept() {
                Ok((socket, _)) => {
                    socket.set_nonblocking(false).unwrap();
                    socket.set_read_timeout(Some(SOON)).unwrap();
                    socket.set_write_timeout(Some(SOON)).unwrap();
                    return Peer { socket, unread: Vec::new() };
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock && Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(5));
                }
                Err(e) => panic!("nobody connected: {e}"),
            }
        }
    }

    /// Accepts a connection and lets it log in.
    pub fn accept_login(&self) -> Peer {
        let mut peer = self.accept();
        assert_eq!(peer.next().command, "Authenticate");
        peer.reply("Authenticate", "");
        peer
    }

    pub fn is_untouched(&self) -> bool {
        self.listener.set_nonblocking(true).unwrap();
        self.listener.accept().is_err()
    }
}

/// CSP's end of one connection.
pub struct Peer {
    socket: TcpStream,
    unread: Vec<u8>,
}

pub struct Received {
    pub command: String,
    pub serial: String,
    pub detail: String,
}

impl Peer {
    /// The next message from the app, or `None` when it closed the connection.
    pub fn try_next(&mut self) -> Option<Received> {
        loop {
            if let Some(end) = self.unread.iter().position(|byte| *byte == 0) {
                let message: Vec<u8> = self.unread.drain(..=end).collect();
                let text = String::from_utf8(message).unwrap();
                let fields: Vec<&str> = text.split('\x1e').collect();
                let [version, command, serial, detail, "\0"] = fields[..] else {
                    panic!("unexpected fields: {fields:?}");
                };
                assert_eq!(version, "\x01$tcp_remote_command_protocol_version=1.0");
                let value = |field: &str, name: &str| field.strip_prefix(name).unwrap().to_string();
                return Some(Received {
                    command: value(command, "$command="),
                    serial: value(serial, "$serial="),
                    detail: value(detail, "$detail="),
                });
            }
            assert!(self.unread.len() < MAX_UNREAD_BYTES, "a message without an end");
            let mut buffer = [0; 1024];
            match self.socket.read(&mut buffer) {
                Ok(0) => return None,
                Ok(length) => self.unread.extend_from_slice(&buffer[..length]),
                Err(e) if e.kind() == ErrorKind::ConnectionReset => return None,
                Err(e) if e.kind() == ErrorKind::ConnectionAborted => return None,
                Err(e) => panic!("the app sent nothing: {e}"),
            }
        }
    }

    pub fn next(&mut self) -> Received {
        self.try_next().expect("the app closed the connection")
    }

    /// Skips messages until this command comes.
    pub fn wait_for(&mut self, command: &str) -> Received {
        let deadline = Instant::now() + SOON;
        while Instant::now() < deadline {
            let received = self.next();
            if received.command == command {
                return received;
            }
        }
        panic!("{command} did not come");
    }

    pub fn wait_until_closed(&mut self) {
        let deadline = Instant::now() + SOON;
        while self.try_next().is_some() {
            assert!(Instant::now() < deadline, "the connection is still open");
        }
    }

    pub fn write(&mut self, bytes: &[u8]) {
        self.socket.write_all(bytes).unwrap();
    }

    pub fn reply(&mut self, command: &str, detail: &str) {
        self.write(&reply(command, detail));
    }

    /// Writes to a connection that the app may have closed.
    pub fn try_reply(&mut self, command: &str, detail: &str) {
        let _ = self.socket.write_all(&reply(command, detail));
    }
}

pub fn reply(command: &str, detail: &str) -> Vec<u8> {
    format!("\x06$command={command}\x1e$serial=1\x1e$detail={detail}\x1e\0").into_bytes()
}

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Status(CspStatus),
    /// The JSON of the event.
    Color(Value),
    Reply(RgbColor, bool),
    ScanStarted,
}

struct FakeApp {
    events: SyncSender<Event>,
    scan_results: Receiver<Result<Pairing, String>>,
}

impl App for FakeApp {
    fn status_changed(&self, status: &CspStatus) {
        let _ = self.events.try_send(Event::Status(status.clone()));
    }

    fn color_changed(&self, color: &PickedColor) {
        let _ = self.events.try_send(Event::Color(serde_json::to_value(color).unwrap()));
    }

    fn color_replied(&self, rgb: RgbColor, changed: bool) {
        let _ = self.events.try_send(Event::Reply(rgb, changed));
    }

    fn scan_screen(&self) -> Result<Pairing, String> {
        let _ = self.events.try_send(Event::ScanStarted);
        self.scan_results.recv().unwrap_or_else(|_| Err("The test ended.".to_string()))
    }
}

/// A bridge that reports to the test instead of to Tauri.
pub struct Rig {
    pub bridge: CspBridge,
    pub events: Receiver<Event>,
    /// A scan waits until its result is sent here.
    pub scan_results: Sender<Result<Pairing, String>>,
    pub dir: PathBuf,
}

impl Rig {
    pub fn new(tag: &str) -> Self {
        let (events_in, events) = sync_channel(MAX_EVENTS);
        let (scan_results, results_out) = channel();
        let dir = data_dir(tag);
        let app = FakeApp { events: events_in, scan_results: results_out };
        Self { bridge: CspBridge::start(app, dir.clone()), events, scan_results, dir }
    }

    /// Connected to a fake with a code, with all events so far taken.
    pub fn connected(tag: &str) -> (Self, FakeCsp, Peer) {
        let rig = Self::new(tag);
        let csp = FakeCsp::start();
        let peer = rig.connect_to(&csp);
        (rig, csp, peer)
    }

    pub fn connect_to(&self, csp: &FakeCsp) -> Peer {
        self.bridge.connect_from_url(csp.web_address());
        let peer = csp.accept_login();
        self.wait_for_status(&connected("127.0.0.1", csp.port()));
        peer
    }

    pub fn next_event(&self) -> Event {
        self.events.recv_timeout(SOON).expect("no event came")
    }

    pub fn next_status(&self) -> CspStatus {
        match self.next_event() {
            Event::Status(status) => status,
            other => panic!("expected a status, got {other:?}"),
        }
    }

    pub fn wait_for_status(&self, expected: &CspStatus) {
        for _ in 0..MAX_EVENTS {
            if self.next_event() == Event::Status(expected.clone()) {
                return;
            }
        }
        panic!("{expected:?} did not come");
    }

    pub fn expect_no_event(&self, during: Duration) {
        if let Ok(event) = self.events.recv_timeout(during) {
            panic!("unexpected event {event:?}");
        }
    }
}

impl Drop for Rig {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

pub fn connecting(host: &str, port: u16) -> CspStatus {
    CspStatus::Connecting { host: host.to_string(), port }
}

pub fn connected(host: &str, port: u16) -> CspStatus {
    CspStatus::Connected { host: host.to_string(), port }
}
