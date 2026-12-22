use super::*;
use crate::csp::fake_csp::data_dir;

fn session() -> SavedSession {
    SavedSession {
        host: "192.168.4.20".to_string(),
        port: 50999,
        password: "Hx81kPq2".to_string(),
        generation: "G#3".to_string(),
    }
}

#[test]
fn an_existing_file_loads() {
    let dir = data_dir("session_existing");
    let json = r#"{ "host": "192.168.4.20", "port": 50999, "password": "Hx81kPq2", "generation": "G#3" }"#;
    std::fs::write(dir.join("csp_session.json"), json).unwrap();
    assert_eq!(SavedSession::load(&dir), Some(session()));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_saved_session_loads_again_and_keeps_its_names() {
    let dir = data_dir("session_roundtrip");
    session().save(&dir).unwrap();
    assert_eq!(SavedSession::load(&dir), Some(session()));

    let file = std::fs::read_to_string(dir.join("csp_session.json")).unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&file).unwrap(),
        serde_json::json!({
            "host": "192.168.4.20", "port": 50999, "password": "Hx81kPq2", "generation": "G#3"
        })
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_missing_or_unreadable_file_counts_as_none() {
    let dir = data_dir("session_bad");
    assert_eq!(SavedSession::load(&dir), None);
    for bad in ["", "{", "[]", r#"{"host":"10.0.0.1","port":70000,"password":"a","generation":"b"}"#] {
        std::fs::write(dir.join("csp_session.json"), bad).unwrap();
        assert_eq!(SavedSession::load(&dir), None, "{bad}");
    }
    std::fs::write(dir.join("csp_session.json"), [0xff, 0xfe, 0x00]).unwrap();
    assert_eq!(SavedSession::load(&dir), None);
    let _ = std::fs::remove_dir_all(&dir);
}
