//! The whole connection against a fake Clip Studio Paint on this PC.

use super::fake_csp::*;
use super::pairing::{token, Pairing, RECONNECT_MARKER};
use super::session::SavedSession;
use super::{CspStatus, PickedColor, RgbColor};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const WHEEL: &str = "SyncColorCircleUIState";
const SUB_VIEW: &str = "SyncSubViewUIState";
const POLL_HSV: &str = r#"{"IsManipulating":false,"HSVColorMainH":0,"HSVColorMainS":0,"HSVColorMainV":0,"HSVColorSubH":0,"HSVColorSubS":0,"HSVColorSubV":0,"CurrentColorIndex":0,"ColorSelectionModel":"HSV"}"#;
const GREEN: &str = r#"{"HSVColorMainH":1431655765,"HSVColorMainS":4294967295,"HSVColorMainV":4294967295,"CurrentColorIndex":0,"ColorSelectionModel":"HSV"}"#;
const BLACK: &str = r#"{"HSVColorMainH":0,"HSVColorMainS":0,"HSVColorMainV":0,"CurrentColorIndex":0}"#;
const GREEN_RGB: RgbColor = RgbColor { r: 0, g: 255, b: 0 };
/// Long enough for something that must not happen to show up.
const A_WHILE: Duration = Duration::from_millis(250);

fn plain(r: u8, g: u8, b: u8) -> PickedColor {
    PickedColor { rgb: RgbColor { r, g, b }, hue: None, saturation: None }
}

fn session(host: &str, port: u16) -> SavedSession {
    SavedSession {
        host: host.to_string(),
        port,
        password: "Zt5wQ1nB".to_string(),
        generation: "G#8".to_string(),
    }
}

/// A port on which nothing listens.
fn closed_port() -> u16 {
    FakeCsp::start().port()
}

#[test]
fn logs_in_with_a_code_and_saves_the_session() {
    let rig = Rig::new("login");
    let csp = FakeCsp::start();
    rig.bridge.connect_from_url(csp.web_address());

    let mut peer = csp.accept();
    let login = peer.next();
    assert_eq!((login.command.as_str(), login.serial.as_str()), ("Authenticate", "1"));
    assert_eq!(rig.next_status(), connecting("127.0.0.1", csp.port()));
    peer.reply("Authenticate", "{}");
    assert_eq!(rig.next_status(), connected("127.0.0.1", csp.port()));
    assert_eq!(rig.bridge.current_status(), connected("127.0.0.1", csp.port()));

    let saved = SavedSession::load(&rig.dir).unwrap();
    assert_eq!((saved.host.as_str(), saved.port), ("127.0.0.1", csp.port()));
    assert_eq!(saved.generation, "G#5");
    assert_ne!(saved.password, "old-pass");
    let detail: Value = serde_json::from_str(&login.detail).unwrap();
    assert_eq!(detail, json!(["G#5", token("old-pass"), token(&saved.password)]));

    let heartbeat = peer.next();
    assert_eq!((heartbeat.command.as_str(), heartbeat.serial.as_str()), ("TellHeartbeat", "2"));
    assert_eq!(heartbeat.detail, r#"{"IdleTimerResetRequested":true}"#);
    let poll = peer.next();
    assert_eq!((poll.command.as_str(), poll.serial.as_str()), (WHEEL, "3"));
    assert_eq!(poll.detail, POLL_HSV);
}

#[test]
fn reconnects_with_a_saved_session() {
    let rig = Rig::new("reconnect");
    let csp = FakeCsp::start();
    session("192.168.77.1", csp.port()).save(&rig.dir).unwrap();
    rig.bridge.reconnect_saved();

    let mut peer = csp.accept();
    let login: Value = serde_json::from_str(&peer.next().detail).unwrap();
    assert_eq!(login, json!(["G#8", token(RECONNECT_MARKER), token("Zt5wQ1nB")]));
    peer.reply("Authenticate", "");
    assert_eq!(rig.next_status(), connecting("192.168.77.1", csp.port()));
    assert_eq!(rig.next_status(), connected("127.0.0.1", csp.port()));
    assert_eq!(SavedSession::load(&rig.dir), Some(session("127.0.0.1", csp.port())));
}

#[test]
fn the_login_reply_can_come_in_pieces_and_with_other_messages() {
    let rig = Rig::new("pieces");
    let csp = FakeCsp::start();
    rig.bridge.connect_from_url(csp.web_address());
    let mut peer = csp.accept();
    peer.next();

    let login = reply("Authenticate", "");
    let (start, end) = login.split_at(9);
    peer.write(&[b"\x01$command=Authenticate\x1e\0", &reply("Hello", "{}")[..], start].concat());
    std::thread::sleep(Duration::from_millis(30));
    let color = reply(WHEEL, GREEN);
    let (color_start, color_end) = color.split_at(40);
    peer.write(&[end, &color, color_start].concat());
    rig.wait_for_status(&connected("127.0.0.1", csp.port()));
    assert!(matches!(rig.next_event(), Event::Color(_)));

    peer.write(color_end);
    assert_eq!(rig.next_event(), Event::Reply(GREEN_RGB, false));
}

#[test]
fn a_refused_login_is_an_error_without_secrets() {
    let rig = Rig::new("refused");
    let csp = FakeCsp::start();
    rig.bridge.connect_from_url(csp.web_address());
    let mut peer = csp.accept();
    peer.next();
    peer.write(b"\x15$command=Authenticate\x1e$serial=1\x1e\0");
    peer.wait_until_closed();

    rig.next_status();
    let port = csp.port();
    let message = format!(
        "Could not connect to Clip Studio Paint on port {port}: Clip Studio Paint refused the login."
    );
    assert_eq!(rig.next_status(), CspStatus::Error { message });
    assert_eq!(SavedSession::load(&rig.dir), None);
}

#[test]
fn a_failed_saved_reconnect_is_not_an_error() {
    let rig = Rig::new("refused_saved");
    let csp = FakeCsp::start();
    session("127.0.0.1", csp.port()).save(&rig.dir).unwrap();
    rig.bridge.reconnect_saved();
    let mut peer = csp.accept();
    peer.next();
    peer.write(b"\x15$command=Authenticate\x1e\0");

    rig.next_status();
    let CspStatus::Disconnected { message: Some(message) } = rig.next_status() else {
        panic!("expected a message");
    };
    assert!(message.contains(&csp.port().to_string()), "{message}");
    assert!(message.contains("refused the login"), "{message}");
    assert!(message.contains("scan the QR code"), "{message}");
    assert!(!message.contains("Zt5wQ1nB"), "{message}");
}

#[test]
fn a_silent_server_is_given_up_after_three_seconds() {
    let rig = Rig::new("silent");
    let csp = FakeCsp::start();
    let start = Instant::now();
    rig.bridge.connect_from_url(csp.web_address());
    let mut peer = csp.accept();
    peer.next();
    // Other messages do not extend the limit.
    while start.elapsed() < Duration::from_secs(2) {
        peer.reply("Hello", "{}");
        std::thread::sleep(Duration::from_millis(100));
    }
    rig.next_status();
    let CspStatus::Error { message } = rig.next_status() else {
        panic!("expected an error");
    };
    assert!(message.contains("there was no answer"), "{message}");
    assert!(start.elapsed() > Duration::from_secs(3));
    assert!(start.elapsed() < Duration::from_millis(4_800));
    peer.wait_until_closed();
}

#[test]
fn a_connection_closed_by_csp_is_reported_with_the_reason() {
    let (rig, csp, mut peer) = Rig::connected("closed");
    peer.reply(WHEEL, GREEN);
    assert!(matches!(rig.next_event(), Event::Color(_)));
    drop((peer, csp));

    let CspStatus::Disconnected { message: Some(message) } = rig.next_status() else {
        panic!("expected a reason");
    };
    assert_eq!(message, "The connection was lost: Clip Studio Paint closed the connection.");
    assert_eq!(rig.bridge.last_known_rgb(), Some(GREEN_RGB));

    rig.bridge.set_color(plain(1, 2, 3));
    rig.expect_no_event(A_WHILE);
    assert_eq!(rig.bridge.last_known_rgb(), Some(GREEN_RGB));
}

#[test]
fn disconnecting_closes_the_connection_without_a_message() {
    let (rig, _csp, mut peer) = Rig::connected("disconnect");
    rig.bridge.disconnect();
    assert_eq!(rig.next_status(), CspStatus::Disconnected { message: None });
    peer.wait_until_closed();
    rig.expect_no_event(A_WHILE);
}

#[test]
fn a_dropped_bridge_ends_its_connection() {
    let (rig, _csp, mut peer) = Rig::connected("dropped");
    let copy = rig.bridge.clone();
    drop(rig);
    peer.wait_for("TellHeartbeat");
    drop(copy);
    peer.wait_until_closed();
}

#[test]
fn a_color_is_sent_and_its_reply_is_no_change() {
    let (rig, _csp, mut peer) = Rig::connected("send");
    peer.wait_for(WHEEL);
    rig.bridge.set_color(PickedColor {
        hue: Some(72.0),
        saturation: Some(100.0),
        ..plain(0, 0, 0)
    });
    let sent = peer.wait_for("SetCurrentColor");
    assert_eq!(
        sent.detail,
        r#"{"ColorIndex":0,"ColorSpaceKind":"HSV","HSVColorH":858993459,"HSVColorS":4294967295,"HSVColorV":0,"IsColorTransparent":false}"#
    );
    // The next poll knows that the color is black now.
    let poll = peer.wait_for(WHEEL);
    assert!(poll.detail.contains(r#""HSVColorMainV":1"#), "{}", poll.detail);
    assert_eq!(rig.bridge.last_known_rgb(), Some(RgbColor::BLACK));
    peer.reply(WHEEL, BLACK);
    assert_eq!(rig.next_event(), Event::Reply(RgbColor::BLACK, false));
}

#[test]
fn a_received_color_is_announced_and_later_replies_are_passed_to_the_popup() {
    let (rig, _csp, mut peer) = Rig::connected("receive");
    peer.wait_for(WHEEL);
    peer.reply(WHEEL, GREEN);
    let green = json!({ "r": 0, "g": 255, "b": 0, "hue": 120.0, "saturation": 100.0 });
    assert_eq!(rig.next_event(), Event::Color(green));
    assert_eq!(rig.bridge.last_known_rgb(), Some(GREEN_RGB));

    peer.wait_for(WHEEL);
    peer.reply(WHEEL, GREEN);
    assert_eq!(rig.next_event(), Event::Reply(GREEN_RGB, false));

    peer.wait_for(WHEEL);
    peer.reply(WHEEL, BLACK);
    let black = json!({ "r": 0, "g": 0, "b": 0, "hue": 0.0, "saturation": 0.0 });
    assert_eq!(rig.next_event(), Event::Color(black));
    assert_eq!(rig.next_event(), Event::Reply(RgbColor::BLACK, true));
}

#[test]
fn polls_change_with_what_csp_shows() {
    let (_rig, _csp, mut peer) = Rig::connected("polls");
    assert_eq!(peer.wait_for(WHEEL).detail, POLL_HSV);
    peer.reply(WHEEL, BLACK);
    let black = POLL_HSV.replace("MainV\":0", "MainV\":1").replace("SubV\":0", "SubV\":1");
    assert_eq!(peer.wait_for(WHEEL).detail, black);

    peer.reply(WHEEL, r#"{"HLSColorSubH":0,"HLSColorSubL":2147483648,"HLSColorSubS":0,"CurrentColorIndex":1,"ColorSelectionModel":"HLS"}"#);
    assert_eq!(
        peer.wait_for(WHEEL).detail,
        r#"{"IsManipulating":false,"HLSColorMainH":0,"HLSColorMainL":0,"HLSColorMainS":0,"HLSColorSubH":0,"HLSColorSubL":0,"HLSColorSubS":0,"CurrentColorIndex":1,"ColorSelectionModel":"HLS"}"#
    );

    peer.reply(WHEEL, r#"{"ColorSelectionModel":"CMYK"}"#);
    assert_eq!(
        peer.wait_for(SUB_VIEW).detail,
        r#"{"IsManipulating":false,"CurrentColorRed":0,"CurrentColorGreen":0,"CurrentColorBlue":0}"#
    );
}

#[test]
fn an_idle_connection_polls_calmly() {
    let (rig, _csp, mut peer) = Rig::connected("calm");
    peer.wait_for(WHEEL);
    // No change is ever reported, because the first color is the one that was sent.
    rig.bridge.set_color(plain(0, 255, 0));
    peer.wait_for("SetCurrentColor");
    let start = Instant::now();
    let mut polls = 0;
    while start.elapsed() < Duration::from_millis(900) {
        peer.wait_for(WHEEL);
        peer.reply(WHEEL, GREEN);
        polls += 1;
    }
    assert!((2..=16).contains(&polls), "{polls} polls");
}

#[test]
fn poll_now_asks_at_once() {
    let (rig, _csp, mut peer) = Rig::connected("poll_now");
    rig.bridge.set_color(plain(0, 0, 9));
    peer.wait_for("SetCurrentColor");
    rig.bridge.poll_now();
    peer.wait_for(WHEEL);
    peer.reply(WHEEL, GREEN);
    // Accepted, although a color was sent less than 100 ms ago or the wait is over anyway.
    assert!(matches!(rig.next_event(), Event::Color(_)));
}

#[test]
fn a_new_connection_hears_nothing_from_the_old_one() {
    let (rig, old_csp, mut old_peer) = Rig::connected("replaced");
    let new_csp = FakeCsp::start();
    let mut new_peer = rig.connect_to(&new_csp);
    old_peer.try_reply(WHEEL, GREEN);
    old_peer.wait_until_closed();
    drop((old_peer, old_csp));

    rig.expect_no_event(A_WHILE);
    assert_eq!(rig.bridge.current_status(), connected("127.0.0.1", new_csp.port()));
    new_peer.wait_for(WHEEL);
    new_peer.reply(WHEEL, BLACK);
    assert!(matches!(rig.next_event(), Event::Color(_)));
}

#[test]
fn a_color_that_waits_with_a_connect_request_is_sent_after_it() {
    let rig = Rig::new("color_waits");
    let csp = FakeCsp::start();
    rig.bridge.scan_and_connect();
    assert_eq!(rig.next_status(), CspStatus::Scanning);
    rig.bridge.set_color(plain(200, 0, 0));
    rig.bridge.set_color(plain(0, 0, 0));
    rig.scan_results.send(Pairing::from_web_address(&csp.web_address())).unwrap();

    let mut peer = csp.accept_login();
    let sent = peer.wait_for("SetCurrentColor");
    assert!(sent.detail.contains(r#""HSVColorV":0,"#), "{}", sent.detail);
}

#[test]
fn impatient_clicks_scan_only_once() {
    let rig = Rig::new("clicks");
    let csp = FakeCsp::start();
    rig.bridge.scan_and_connect();
    assert_eq!(rig.next_status(), CspStatus::Scanning);
    assert_eq!(rig.next_event(), Event::ScanStarted);
    rig.bridge.scan_and_connect();
    rig.bridge.reconnect_saved();
    rig.bridge.scan_and_connect();
    rig.scan_results.send(Pairing::from_web_address(&csp.web_address())).unwrap();

    let _peer = csp.accept_login();
    assert_eq!(rig.next_status(), connecting("127.0.0.1", csp.port()));
    assert_eq!(rig.next_status(), connected("127.0.0.1", csp.port()));
    rig.expect_no_event(A_WHILE);
    assert!(csp.is_untouched());
}

#[test]
fn a_failed_scan_or_address_is_an_error_and_ends_the_connection() {
    let (rig, _csp, mut peer) = Rig::connected("failed_scan");
    rig.scan_results.send(Err("No code.".to_string())).unwrap();
    rig.bridge.scan_and_connect();
    assert_eq!(rig.next_status(), CspStatus::Scanning);
    assert_eq!(rig.next_event(), Event::ScanStarted);
    assert_eq!(rig.next_status(), CspStatus::Error { message: "No code.".to_string() });
    peer.wait_until_closed();

    rig.bridge.connect_from_url("my secret text".to_string());
    let CspStatus::Error { message } = rig.next_status() else {
        panic!("expected an error");
    };
    assert!(!message.contains("secret"), "{message}");
}

#[test]
fn reconnecting_without_a_readable_session_does_nothing() {
    let (rig, csp, mut peer) = Rig::connected("no_session");
    std::fs::write(rig.dir.join("csp_session.json"), "{ not json").unwrap();
    rig.bridge.reconnect_saved();
    rig.expect_no_event(A_WHILE);
    std::fs::remove_file(rig.dir.join("csp_session.json")).unwrap();
    rig.bridge.reconnect_saved();
    rig.expect_no_event(A_WHILE);
    assert_eq!(rig.bridge.current_status(), connected("127.0.0.1", csp.port()));
    rig.bridge.set_color(plain(4, 5, 6));
    peer.wait_for("SetCurrentColor");
}

#[test]
fn the_next_address_is_tried_and_reported() {
    let rig = Rig::new("second_address");
    let csp = FakeCsp::start_on("127.0.0.2");
    rig.bridge.connect_from_url(web_address(&format!("127.0.0.2\t{}\tpw\tg", csp.port())));
    let _peer = csp.accept_login();
    assert_eq!(rig.next_status(), connecting("127.0.0.1", csp.port()));
    assert_eq!(rig.next_status(), connected("127.0.0.2", csp.port()));
    assert_eq!(SavedSession::load(&rig.dir).unwrap().host, "127.0.0.2");
}

#[test]
fn addresses_outside_the_local_network_are_only_mentioned() {
    let rig = Rig::new("outside");
    let port = closed_port();
    rig.bridge.connect_from_url(web_address(&format!("203.0.113.5\t{port}\tpw\tg")));
    let start = Instant::now();
    rig.next_status();
    let CspStatus::Error { message } = rig.next_status() else {
        panic!("expected an error");
    };
    assert!(start.elapsed() < Duration::from_millis(2_300), "one address takes 1.2 s");
    assert!(message.contains(&format!("on port {port}: ")), "{message}");
    assert!(
        message.ends_with(" Addresses outside the local network were skipped."),
        "{message}"
    );
}
