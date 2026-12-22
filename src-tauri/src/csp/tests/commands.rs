use super::*;

#[test]
fn login_is_a_json_array_and_escapes_odd_text() {
    let command = Command::log_in("G\"2\\\u{1e}", "aa", "bb");
    assert_eq!(command.name, "Authenticate");
    assert_eq!(command.detail, "[\"G\\\"2\\\\\\u001e\",\"aa\",\"bb\"]");
}

#[test]
fn heartbeat_text() {
    let command = Command::heartbeat();
    assert_eq!(command.name, "TellHeartbeat");
    assert_eq!(command.detail, r#"{"IdleTimerResetRequested":true}"#);
}

#[test]
fn a_color_is_set_in_hsv_integers_for_the_active_slot() {
    let color = Hsv { hue: 0.2, saturation: 1.0, value: 0.6 };
    let command = Command::set_color(color, Slot::Sub);
    assert_eq!(command.name, "SetCurrentColor");
    assert_eq!(
        command.detail,
        r#"{"ColorIndex":1,"ColorSpaceKind":"HSV","HSVColorH":858993459,"HSVColorS":4294967295,"HSVColorV":2576980377,"IsColorTransparent":false}"#
    );
    assert!(Command::set_color(color, Slot::Main).detail.starts_with(r#"{"ColorIndex":0,"#));
}

#[test]
fn asking_claims_black_or_almost_black() {
    let hsv = Command::ask_color(Model::Hsv, false, Slot::Main);
    assert_eq!(hsv.name, "SyncColorCircleUIState");
    assert_eq!(
        hsv.detail,
        r#"{"IsManipulating":false,"HSVColorMainH":0,"HSVColorMainS":0,"HSVColorMainV":0,"HSVColorSubH":0,"HSVColorSubS":0,"HSVColorSubV":0,"CurrentColorIndex":0,"ColorSelectionModel":"HSV"}"#
    );
    assert_eq!(
        Command::ask_color(Model::Hsv, true, Slot::Sub).detail,
        r#"{"IsManipulating":false,"HSVColorMainH":0,"HSVColorMainS":0,"HSVColorMainV":1,"HSVColorSubH":0,"HSVColorSubS":0,"HSVColorSubV":1,"CurrentColorIndex":1,"ColorSelectionModel":"HSV"}"#
    );

    let hls = Command::ask_color(Model::Hls, true, Slot::Main);
    assert_eq!(hls.name, "SyncColorCircleUIState");
    assert_eq!(
        hls.detail,
        r#"{"IsManipulating":false,"HLSColorMainH":0,"HLSColorMainL":1,"HLSColorMainS":0,"HLSColorSubH":0,"HLSColorSubL":1,"HLSColorSubS":0,"CurrentColorIndex":0,"ColorSelectionModel":"HLS"}"#
    );

    let rgb = Command::ask_color(Model::Rgb, true, Slot::Sub);
    assert_eq!(rgb.name, "SyncSubViewUIState");
    assert_eq!(
        rgb.detail,
        r#"{"IsManipulating":false,"CurrentColorRed":1,"CurrentColorGreen":1,"CurrentColorBlue":1}"#
    );
    assert_eq!(
        Command::ask_color(Model::Rgb, false, Slot::Main).detail,
        r#"{"IsManipulating":false,"CurrentColorRed":0,"CurrentColorGreen":0,"CurrentColorBlue":0}"#
    );
}
