use super::*;
use std::sync::Arc;

#[test]
fn status_json_is_what_the_web_page_expects() {
    let json = |status: CspStatus| serde_json::to_string(&status).unwrap();
    let (host, port) = ("127.0.0.1".to_string(), 50311);
    assert_eq!(
        json(CspStatus::Disconnected { message: None }),
        r#"{"state":"disconnected","message":null}"#
    );
    assert_eq!(
        json(CspStatus::Disconnected { message: Some("Gone.".to_string()) }),
        r#"{"state":"disconnected","message":"Gone."}"#
    );
    assert_eq!(json(CspStatus::Scanning), r#"{"state":"scanning"}"#);
    assert_eq!(
        json(CspStatus::Connecting { host: host.clone(), port }),
        r#"{"state":"connecting","host":"127.0.0.1","port":50311}"#
    );
    assert_eq!(
        json(CspStatus::Connected { host, port }),
        r#"{"state":"connected","host":"127.0.0.1","port":50311}"#
    );
    assert_eq!(
        json(CspStatus::Error { message: "No.".to_string() }),
        r#"{"state":"error","message":"No."}"#
    );
}

#[test]
fn starts_disconnected_and_survives_a_poisoned_lock() {
    let snapshot = Arc::new(Snapshot::new());
    assert_eq!(snapshot.status(), CspStatus::Disconnected { message: None });
    assert_eq!(snapshot.last_rgb(), None);

    let other = Arc::clone(&snapshot);
    let panicked = std::thread::spawn(move || {
        let _status = other.status.lock().unwrap();
        let _rgb = other.last_rgb.lock().unwrap();
        panic!("on purpose, to poison both locks");
    })
    .join();
    assert!(panicked.is_err());

    snapshot.set_status(CspStatus::Scanning);
    snapshot.set_last_rgb(RgbColor { r: 1, g: 2, b: 3 });
    assert_eq!(snapshot.status(), CspStatus::Scanning);
    assert_eq!(snapshot.last_rgb(), Some(RgbColor { r: 1, g: 2, b: 3 }));
}
