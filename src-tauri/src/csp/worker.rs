use super::color::{PickedColor, RgbColor};
use super::commands::Command;
use super::inbox::{Inbox, News, Request, Updates, Work};
use super::link::{reason, Link};
use super::local_hosts::{local_hosts, LocalHosts};
use super::pairing::{new_password, token, Pairing, RECONNECT_MARKER};
use super::session::SavedSession;
use super::snapshot::{CspStatus, Snapshot};
use super::sync::{Change, Heard, Sync};
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

/// The rest of the app, as the connection sees it. Called from the worker's thread.
pub trait App: Send + 'static {
    fn status_changed(&self, status: &CspStatus);
    fn color_changed(&self, color: &PickedColor);
    fn color_replied(&self, rgb: RgbColor, changed: bool);
    /// Finds the QR code on the screen. Can take seconds.
    fn scan_screen(&self) -> Result<Pairing, String>;
}

/// Does all network and screen work, on one thread.
pub struct Worker<A: App> {
    app: A,
    data_dir: PathBuf,
    inbox: Arc<Inbox>,
    snapshot: Arc<Snapshot>,
    live: Option<Live>,
}

struct Live {
    link: Link,
    sync: Sync,
}

impl<A: App> Worker<A> {
    pub fn new(app: A, data_dir: PathBuf, inbox: Arc<Inbox>, snapshot: Arc<Snapshot>) -> Self {
        Self { app, data_dir, inbox, snapshot, live: None }
    }

    pub fn run(mut self) {
        while let Some(work) = self.inbox.next(self.live.as_ref().map(|l| l.sync.next_deadline())) {
            match work {
                Work::Request(request) => self.run_request(request),
                Work::Updates(updates) => {
                    if let Err(reason) = self.update(updates) {
                        self.close();
                        let message = Some(format!("The connection was lost: {reason}."));
                        self.set_status(CspStatus::Disconnected { message });
                    }
                }
            }
        }
        self.close();
    }

    fn run_request(&mut self, request: Request) {
        let end = match &request {
            Request::Disconnect => {
                self.close();
                self.set_status(CspStatus::Disconnected { message: None });
                return;
            }
            Request::Scan => {
                self.close();
                self.set_status(CspStatus::Scanning);
                let pairing = self.app.scan_screen();
                self.connect_with_code(pairing)
            }
            Request::WebAddress(address) => {
                self.close();
                self.connect_with_code(Pairing::from_web_address(address))
            }
            Request::SavedSession => match SavedSession::load(&self.data_dir) {
                Some(session) => {
                    self.close();
                    self.connect_with_session(session)
                }
                None => return,
            },
        };
        let connected = matches!(end, CspStatus::Connected { .. });
        // Before the status shows the result: what the user asks for after seeing it is new.
        self.inbox.drop_repeats_of(&request, connected);
        self.set_status(end);
    }

    fn connect_with_code(&mut self, pairing: Result<Pairing, String>) -> CspStatus {
        let connected = pairing.and_then(|pairing| {
            let Pairing { addresses, port, password, generation } = pairing;
            self.set_status(CspStatus::Connecting { host: Ipv4Addr::LOCALHOST.to_string(), port });
            let next_password = new_password();
            let log_in = Command::log_in(&generation, &token(&password), &token(&next_password));
            let session = |host| SavedSession { host, port, password: next_password, generation };
            self.connect(&addresses, port, &log_in, session)
                .map_err(|why| format!("Could not connect to Clip Studio Paint {why}"))
        });
        connected.unwrap_or_else(|message| CspStatus::Error { message })
    }

    fn connect_with_session(&mut self, session: SavedSession) -> CspStatus {
        let (host, port) = (session.host.clone(), session.port);
        self.set_status(CspStatus::Connecting { host: host.clone(), port });
        let log_in = Command::log_in(
            &session.generation,
            &token(RECONNECT_MARKER),
            &token(&session.password),
        );
        self.connect(&[host], port, &log_in, |host| SavedSession { host, ..session })
            .unwrap_or_else(|why| CspStatus::Disconnected {
                message: Some(format!(
                    "Could not reconnect to Clip Studio Paint {why} Open Companion Mode there and \
                     scan the QR code."
                )),
            })
    }

    /// Tries the addresses in order. The error continues the sentence "Could not connect".
    fn connect(
        &mut self,
        addresses: &[String],
        port: u16,
        log_in: &Command,
        session: impl FnOnce(String) -> SavedSession,
    ) -> Result<CspStatus, String> {
        let LocalHosts { hosts, skipped } = local_hosts(addresses);
        let mut last_reason = String::new();
        for host in hosts {
            match self.open(host, port, log_in) {
                Ok(live) => {
                    self.live = Some(live);
                    let host = host.to_string();
                    if let Err(e) = session(host.clone()).save(&self.data_dir) {
                        eprintln!("Could not save the Clip Studio Paint session: {e}");
                    }
                    return Ok(CspStatus::Connected { host, port });
                }
                Err(reason) => last_reason = reason,
            }
        }
        let note = if skipped { " Addresses outside the local network were skipped." } else { "" };
        Err(format!("on port {port}: {last_reason}.{note}"))
    }

    fn open(&self, host: Ipv4Addr, port: u16, log_in: &Command) -> Result<Live, String> {
        let (link, incoming) = Link::open(host, port, log_in)?;
        let id = self.inbox.open_link();
        if let Err(e) = incoming.listen(Arc::clone(&self.inbox), id) {
            self.inbox.close_link();
            return Err(reason(&e));
        }
        Ok(Live { link, sync: Sync::new(Instant::now()) })
    }

    /// Without a connection there is nothing to do, and a color is dropped.
    fn update(&mut self, updates: Updates) -> Result<(), String> {
        let Some(Live { link, sync }) = &mut self.live else {
            return Ok(());
        };
        let mut send = |command: &Command| link.send(command).map_err(|e| reason(&e));

        if let Some(color) = updates.color {
            send(&sync.send_color(color, Instant::now()))?;
            self.snapshot.set_last_rgb(color.rgb);
        }
        for news in updates.news {
            match news {
                News::Message(message) => {
                    if let Some(heard) = sync.hear(&message, Instant::now()) {
                        announce(&self.app, &self.snapshot, heard);
                    }
                }
                News::Ended(reason) => return Err(reason),
            }
        }
        // After the news, which can still hold replies from before a color was sent.
        if updates.poll_now {
            sync.poll_now();
        }
        sync.due(Instant::now()).iter().try_for_each(send)
    }

    fn close(&mut self) {
        self.inbox.close_link();
        self.live = None;
    }

    fn set_status(&self, status: CspStatus) {
        self.snapshot.set_status(status.clone());
        self.app.status_changed(&status);
    }
}

fn announce(app: &impl App, snapshot: &Snapshot, heard: Heard) {
    let Heard { color, change, color_was_known } = heard;
    snapshot.set_last_rgb(color.rgb);
    if change != Change::Nothing {
        app.color_changed(&color);
    }
    if color_was_known {
        app.color_replied(color.rgb, change == Change::Color);
    }
}

#[cfg(test)]
#[path = "tests/worker.rs"]
mod tests;
