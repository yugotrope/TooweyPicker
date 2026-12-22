use super::*;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

static TEST_SEQ: AtomicU64 = AtomicU64::new(0);

fn temp_settings_dir(tag: &str) -> PathBuf {
    let seq = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "toowey_settings_test_{tag}_{}_{seq}",
        std::process::id()
    ));
    let _ = std::fs::create_dir_all(&dir);
    dir
}

#[test]
fn defaults_match_expected_configuration() {
    let s = AppSettings::default();
    assert_eq!(s.theme, ThemeMode::Dark);
    assert!(!s.auto_hide_with_csp);
    assert!(s.live_sync);
    assert!(s.dynamic_popup_enabled);
    assert_eq!(s.default_picker_mode, PickerMode::Wheel);
    assert_eq!(s.wheel_shape, WheelShape::Triangle);
    assert_eq!(s.luma_mode, LumaMode::Focused);
    assert!(s.chromatic_luma_slider);
    assert_eq!(s.popup_size, PopupSize::Medium);
    assert_eq!(s.launch_position, LaunchPosition::TopRight);
    assert!(s.trigger_alt_click);
    assert!(s.trigger_right_click);
    assert!(!s.trigger_eyedropper_tool);
    assert_eq!(s.summon_hotkey.vk, 0x43);
    assert!(s.summon_hotkey.alt);
    assert_eq!(s.summon_hotkey.label, "Alt+C");
    assert_eq!(s.base_color_hotkey.vk, 0x42);
    assert!(s.base_color_hotkey.alt);
    assert_eq!(s.base_color_hotkey.label, "Alt+B");
}

#[test]
fn partial_json_deserializes_with_backwards_compatible_defaults() {
    let raw = r#"{"theme":"light","popupSize":"large","launchPosition":"bottomLeft"}"#;
    let parsed: AppSettings = serde_json::from_str(raw).unwrap();
    assert_eq!(parsed.theme, ThemeMode::Light);
    assert_eq!(parsed.popup_size, PopupSize::Large);
    assert_eq!(parsed.launch_position, LaunchPosition::BottomLeft);
    assert!(parsed.live_sync);
    assert!(parsed.dynamic_popup_enabled);
    assert!(parsed.chromatic_luma_slider);
    assert!(parsed.trigger_alt_click);
    assert!(!parsed.trigger_eyedropper_tool);
    assert_eq!(parsed.summon_hotkey.label, "Alt+C");
    assert_eq!(parsed.base_color_hotkey.label, "Alt+B");
}

#[test]
fn save_and_load_roundtrip_atomically() {
    let dir = temp_settings_dir("roundtrip");
    let custom = AppSettings {
        theme: ThemeMode::Light,
        auto_hide_with_csp: true,
        popup_size: PopupSize::Small,
        launch_position: LaunchPosition::Left,
        trigger_eyedropper_tool: true,
        summon_hotkey: HotkeyConfig {
            vk: 0x51,
            alt: false,
            ctrl: true,
            shift: true,
            label: "Ctrl+Shift+Q".to_string(),
        },
        ..AppSettings::default()
    };

    save_settings(&dir, &custom).unwrap();
    let loaded = load_settings(&dir);
    assert_eq!(loaded, custom);

    let _ = std::fs::remove_dir_all(&dir);
}

fn patch_of(json: &str) -> Map<String, Value> {
    serde_json::from_str(json).unwrap()
}

#[test]
fn picker_enums_keep_their_stored_json_values() {
    let s = AppSettings {
        default_picker_mode: PickerMode::Luma,
        wheel_shape: WheelShape::Square,
        luma_mode: LumaMode::Full,
        ..AppSettings::default()
    };
    let json = serde_json::to_value(&s).unwrap();
    assert_eq!(json["defaultPickerMode"], "luma");
    assert_eq!(json["wheelShape"], "square");
    assert_eq!(json["lumaMode"], "full");
    let json = serde_json::to_value(AppSettings::default()).unwrap();
    assert_eq!(json["defaultPickerMode"], "wheel");
    assert_eq!(json["wheelShape"], "triangle");
    assert_eq!(json["lumaMode"], "focused");
}

#[test]
fn an_invalid_field_falls_back_alone() {
    let dir = temp_settings_dir("tolerant");
    std::fs::write(
        dir.join("settings.json"),
        r#"{"theme":"light","wheelShape":"hexagon","popupSize":7,"liveSync":false,
            "summonHotkey":{"vk":"x"},"triggerAltClick":false,"unknownKey":1}"#,
    )
    .unwrap();

    let loaded = load_settings(&dir);
    assert_eq!(
        loaded,
        AppSettings {
            theme: ThemeMode::Light,
            live_sync: false,
            trigger_alt_click: false,
            ..AppSettings::default()
        }
    );
    assert!(!dir.join("settings.corrupt.json").exists());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn an_unparseable_file_is_backed_up() {
    for (tag, bytes) in [("syntax", &b"{\"theme\":\"light\""[..]), ("utf8", &b"\xff\xfe{"[..])] {
        let dir = temp_settings_dir(tag);
        std::fs::write(dir.join("settings.json"), bytes).unwrap();

        assert_eq!(load_settings(&dir), AppSettings::default());
        assert_eq!(
            std::fs::read(dir.join("settings.corrupt.json")).unwrap(),
            bytes
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[test]
fn patch_changes_only_its_own_fields_and_reports_both_states() {
    let dir = temp_settings_dir("patch");
    let store = SettingsStore::load(dir.clone());
    store
        .patch(&patch_of(r#"{"theme":"light"}"#), |_, _| {})
        .unwrap();

    let mut seen = None;
    let next = store
        .patch(&patch_of(r#"{"liveSync":false}"#), |a, b| {
            seen = Some((a.live_sync, b.live_sync));
        })
        .unwrap();
    assert_eq!(seen, Some((true, false)));
    assert_eq!(next.theme, ThemeMode::Light);
    assert_eq!(store.get(), next);
    assert_eq!(load_settings(&dir), next);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn an_invalid_patch_is_rejected_without_side_effects() {
    let dir = temp_settings_dir("bad_patch");
    let store = SettingsStore::load(dir.clone());
    let result = store.patch(
        &patch_of(r#"{"liveSync":false,"wheelShape":"hexagon"}"#),
        |_, _| panic!("must not notify"),
    );
    assert!(result.is_err());
    assert_eq!(store.get(), AppSettings::default());
    assert!(!dir.join("settings.json").exists());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn concurrent_patches_lose_nothing_and_notify_in_disk_order() {
    let dir = temp_settings_dir("concurrent");
    let store = SettingsStore::load(dir.clone());
    let last_notified = Mutex::new(None);
    std::thread::scope(|scope| {
        for patch in [
            r#"{"liveSync":false}"#,
            r#"{"theme":"light"}"#,
            r#"{"popupSize":"large"}"#,
            r#"{"autoHideWithCsp":true}"#,
        ] {
            let (store, last_notified) = (&store, &last_notified);
            scope.spawn(move || {
                store
                    .patch(&patch_of(patch), |_, next| {
                        *last_notified.lock().unwrap() = Some(next.clone());
                    })
                    .unwrap();
            });
        }
    });

    let expected = AppSettings {
        live_sync: false,
        theme: ThemeMode::Light,
        popup_size: PopupSize::Large,
        auto_hide_with_csp: true,
        ..AppSettings::default()
    };
    assert_eq!(store.get(), expected);
    assert_eq!(load_settings(&dir), expected);
    assert_eq!(last_notified.into_inner().unwrap(), Some(expected));

    let _ = std::fs::remove_dir_all(&dir);
}
