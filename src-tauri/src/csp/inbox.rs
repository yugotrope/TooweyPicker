use super::color::PickedColor;
use super::snapshot::lock;
use super::wire::Message;
use std::collections::VecDeque;
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::Instant;

/// When this much news waits, the reader stops reading until the worker catches up.
const MAX_WAITING_NEWS: usize = 64;

#[derive(Clone, PartialEq, Eq)]
#[cfg_attr(test, derive(Debug))]
pub enum Request {
    Scan,
    WebAddress(String),
    SavedSession,
    Disconnect,
}

#[derive(Debug, PartialEq)]
pub enum News {
    Message(Message),
    /// The connection ended by itself, with the reason for the user.
    Ended(String),
}

/// Tells one connection from the ones before it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LinkId(u64);

/// What came in while the worker was busy or asleep. All of it is empty when a deadline passed.
#[derive(Default)]
#[cfg_attr(test, derive(Debug, PartialEq))]
pub struct Updates {
    pub color: Option<PickedColor>,
    pub poll_now: bool,
    pub news: Vec<News>,
}

#[cfg_attr(test, derive(Debug, PartialEq))]
pub enum Work {
    Request(Request),
    Updates(Updates),
}

/// Everything that can wake the worker. Posting to it is quick, whatever the worker is doing.
#[derive(Default)]
pub struct Inbox {
    waiting: Mutex<Waiting>,
    /// Something for the worker arrived.
    arrived: Condvar,
    /// The news was taken, or its connection ended.
    room: Condvar,
}

#[derive(Default)]
struct Waiting {
    requests: VecDeque<Request>,
    updates: Updates,
    open_link: Option<LinkId>,
    links_opened: u64,
    quitting: bool,
}

impl Waiting {
    fn is_empty(&self) -> bool {
        let Updates { color, poll_now, news } = &self.updates;
        !self.quitting
            && self.requests.is_empty()
            && color.is_none()
            && !poll_now
            && news.is_empty()
    }
}

impl Inbox {
    pub fn request(&self, request: Request) {
        lock(&self.waiting).requests.push_back(request);
        self.arrived.notify_one();
    }

    /// Replaces a color that was not sent yet.
    pub fn set_color(&self, color: PickedColor) {
        lock(&self.waiting).updates.color = Some(color);
        self.arrived.notify_one();
    }

    pub fn poll_now(&self) {
        lock(&self.waiting).updates.poll_now = true;
        self.arrived.notify_one();
    }

    pub fn quit(&self) {
        lock(&self.waiting).quitting = true;
        self.arrived.notify_one();
    }

    /// Sleeps until there is work or the deadline passes. Requests come first and one by one, so a
    /// color that waits with a connect request is sent after connecting. `None` means quit.
    pub fn next(&self, deadline: Option<Instant>) -> Option<Work> {
        let mut waiting = lock(&self.waiting);
        while waiting.is_empty() {
            waiting = match deadline {
                None => self.arrived.wait(waiting).unwrap_or_else(PoisonError::into_inner),
                Some(deadline) => {
                    let left = deadline.saturating_duration_since(Instant::now());
                    if left.is_zero() {
                        break;
                    }
                    self.arrived
                        .wait_timeout(waiting, left)
                        .unwrap_or_else(PoisonError::into_inner)
                        .0
                }
            };
        }
        if waiting.quitting {
            return None;
        }
        if let Some(request) = waiting.requests.pop_front() {
            return Some(Work::Request(request));
        }
        self.room.notify_all();
        Some(Work::Updates(std::mem::take(&mut waiting.updates)))
    }

    /// Call after a connect request ran.
    pub fn drop_repeats_of(&self, request: &Request, connected: bool) {
        drop_repeated_requests(&mut lock(&self.waiting).requests, request, connected);
    }

    /// From now on only news with the returned id is accepted.
    pub fn open_link(&self) -> LinkId {
        let mut waiting = lock(&self.waiting);
        waiting.links_opened += 1;
        let link = LinkId(waiting.links_opened);
        waiting.open_link = Some(link);
        link
    }

    /// Forgets the news that is still waiting and refuses any that comes later.
    pub fn close_link(&self) {
        let mut waiting = lock(&self.waiting);
        waiting.open_link = None;
        waiting.updates.news.clear();
        self.room.notify_all();
    }

    pub fn is_open(&self, link: LinkId) -> bool {
        lock(&self.waiting).open_link == Some(link)
    }

    /// Waits while there is too much news. `false` means that the connection is over.
    pub fn deliver(&self, link: LinkId, news: News) -> bool {
        let mut waiting = lock(&self.waiting);
        while waiting.open_link == Some(link) && waiting.updates.news.len() >= MAX_WAITING_NEWS {
            waiting = self.room.wait(waiting).unwrap_or_else(PoisonError::into_inner);
        }
        let is_open = waiting.open_link == Some(link);
        if is_open {
            waiting.updates.news.push(news);
            self.arrived.notify_one();
        }
        is_open
    }
}

/// Scanning takes a while, and impatient clicks queue up meanwhile. Running them again would drop
/// the connection that was just made.
fn drop_repeated_requests(queue: &mut VecDeque<Request>, ran: &Request, connected: bool) {
    let mut latest = ran.clone();
    let mut connected = connected;
    queue.retain(|request| {
        let is_repeat = *request == latest || (connected && *request == Request::SavedSession);
        if is_repeat && *request != Request::Disconnect {
            return false;
        }
        latest = request.clone();
        connected = false;
        true
    });
}

#[cfg(test)]
#[path = "tests/inbox.rs"]
mod tests;
