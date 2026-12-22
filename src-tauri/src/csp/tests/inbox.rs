use super::super::color::RgbColor;
use super::super::fake_csp::SOON;
use super::*;
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;
use std::time::Duration;
use Request::{Disconnect, SavedSession, Scan};

fn paste(address: &str) -> Request {
    Request::WebAddress(address.to_string())
}

fn gray(level: u8) -> PickedColor {
    PickedColor {
        rgb: RgbColor { r: level, g: level, b: level },
        hue: None,
        saturation: None,
    }
}

fn ended(reason: &str) -> News {
    News::Ended(reason.to_string())
}

fn at_once(inbox: &Inbox) -> Option<Work> {
    inbox.next(Some(Instant::now()))
}

fn left_after(ran: Request, connected: bool, queue: &[Request]) -> Vec<Request> {
    let mut queue = queue.iter().cloned().collect();
    drop_repeated_requests(&mut queue, &ran, connected);
    queue.into()
}

#[test]
fn repeats_of_the_request_that_ran_are_dropped() {
    assert_eq!(left_after(Scan, true, &[Scan, Scan]), []);
    assert_eq!(left_after(Scan, false, &[Scan, Scan]), []);
    assert_eq!(left_after(paste("a"), true, &[paste("a"), paste("b")]), [paste("b")]);
}

#[test]
fn a_saved_reconnect_is_dropped_only_after_success() {
    assert_eq!(left_after(Scan, true, &[SavedSession, Scan]), []);
    assert_eq!(left_after(Scan, false, &[SavedSession, Scan]), [SavedSession, Scan]);
    assert_eq!(left_after(SavedSession, false, &[SavedSession]), []);
}

#[test]
fn a_disconnect_ends_the_comparison() {
    assert_eq!(
        left_after(Scan, true, &[Scan, Disconnect, Scan, Scan, SavedSession]),
        [Disconnect, Scan, SavedSession]
    );
    assert_eq!(left_after(Scan, true, &[Disconnect, SavedSession]), [Disconnect, SavedSession]);
    assert_eq!(left_after(Scan, true, &[Disconnect, Disconnect]), [Disconnect, Disconnect]);
}

#[test]
fn a_different_request_is_compared_with_from_then_on() {
    assert_eq!(
        left_after(Scan, true, &[paste("a"), paste("a"), SavedSession, Scan, Scan]),
        [paste("a"), SavedSession, Scan]
    );
}

#[test]
fn requests_come_first_and_colors_are_merged() {
    let inbox = Inbox::default();
    inbox.set_color(gray(1));
    inbox.request(Scan);
    inbox.set_color(gray(2));
    inbox.request(Disconnect);
    inbox.poll_now();

    assert_eq!(at_once(&inbox), Some(Work::Request(Scan)));
    assert_eq!(at_once(&inbox), Some(Work::Request(Disconnect)));
    let updates = Updates { color: Some(gray(2)), poll_now: true, news: Vec::new() };
    assert_eq!(at_once(&inbox), Some(Work::Updates(updates)));
    assert_eq!(at_once(&inbox), Some(Work::Updates(Updates::default())));
}

#[test]
fn sleeps_until_the_deadline_or_a_request() {
    let inbox = Arc::new(Inbox::default());
    let start = Instant::now();
    inbox.next(Some(start + Duration::from_millis(80)));
    assert!(start.elapsed() >= Duration::from_millis(80));

    let other = Arc::clone(&inbox);
    let waker = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(50));
        other.request(Scan);
    });
    let far = Instant::now() + SOON;
    assert_eq!(inbox.next(Some(far)), Some(Work::Request(Scan)));
    assert!(Instant::now() < far);
    waker.join().unwrap();

    inbox.quit();
    assert_eq!(inbox.next(Some(Instant::now() + SOON)), None);
}

#[test]
fn news_of_an_old_link_is_refused_or_forgotten() {
    let inbox = Inbox::default();
    let old = inbox.open_link();
    assert!(inbox.deliver(old, ended("waiting")));
    inbox.close_link();
    assert!(!inbox.deliver(old, ended("closed")));

    let new = inbox.open_link();
    assert!(!inbox.deliver(old, ended("replaced")));
    assert!(inbox.deliver(new, ended("new")));
    let updates = Updates { news: vec![ended("new")], ..Updates::default() };
    assert_eq!(at_once(&inbox), Some(Work::Updates(updates)));
}

/// Delivers one more than fits, from another thread, and waits until the inbox is full.
fn overfill(inbox: &Arc<Inbox>, link: LinkId) -> Receiver<bool> {
    let (results_in, results) = channel();
    let other = Arc::clone(inbox);
    std::thread::spawn(move || {
        for _ in 0..=MAX_WAITING_NEWS {
            let _ = results_in.send(other.deliver(link, ended("more")));
        }
    });
    for _ in 0..MAX_WAITING_NEWS {
        assert!(results.recv_timeout(SOON).unwrap());
    }
    assert!(results.recv_timeout(Duration::from_millis(100)).is_err(), "it did not wait");
    assert_eq!(lock(&inbox.waiting).updates.news.len(), MAX_WAITING_NEWS);
    results
}

#[test]
fn a_full_inbox_makes_the_sender_wait_until_the_news_is_taken() {
    let inbox = Arc::new(Inbox::default());
    let link = inbox.open_link();
    let results = overfill(&inbox, link);
    let Some(Work::Updates(updates)) = at_once(&inbox) else {
        panic!("expected the news");
    };
    assert_eq!(updates.news.len(), MAX_WAITING_NEWS);
    assert!(results.recv_timeout(SOON).unwrap());
}

#[test]
fn closing_the_link_releases_a_sender_that_waits() {
    let inbox = Arc::new(Inbox::default());
    let link = inbox.open_link();
    let results = overfill(&inbox, link);
    inbox.close_link();
    assert!(!results.recv_timeout(SOON).unwrap());
    assert!(!inbox.is_open(link));
}
