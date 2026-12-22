use super::{
    classify_gesture, compute_popup_position, decide_auto_hide, eyedropper_tool_after_key,
    foreground_to_restore, matches_summon_hotkey, mouse_msg_to_vk, should_accept_csp_pick,
    AutoHideAction, ForegroundKind, GestureKind, MainWindowState, MouseDownContext, PopupInner,
    WorkArea, EYEDROPPER_RELEASE_WINDOW,
};
use crate::csp::RgbColor;
use crate::settings::{HotkeyConfig, LaunchPosition};
use std::time::{Duration, Instant};

#[test]
fn places_popup_in_all_8_launch_positions_around_cursor() {
    let work = WorkArea {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1040,
    };
    let (cx, cy, w, h) = (960, 520, 236, 274);

    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::TopLeft, work),
        (cx - w - 20, cy - h - 20)
    );
    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::Top, work),
        (cx - w / 2, cy - h - 20)
    );
    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::TopRight, work),
        (cx + 20, cy - h - 20)
    );
    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::Left, work),
        (cx - w - 20, cy - h / 2)
    );
    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::Right, work),
        (cx + 20, cy - h / 2)
    );
    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::BottomLeft, work),
        (cx - w - 20, cy + 20)
    );
    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::Bottom, work),
        (cx - w / 2, cy + 20)
    );
    assert_eq!(
        compute_popup_position(cx, cy, w, h, LaunchPosition::BottomRight, work),
        (cx + 20, cy + 20)
    );
}

#[test]
fn flips_on_overflow_and_clamps_including_negative_secondary_monitor() {
    let work = WorkArea {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1040,
    };
    let (x, y) = compute_popup_position(1850, 100, 236, 274, LaunchPosition::TopRight, work);
    assert_eq!(x, 1850 - 236 - 20);
    assert_eq!(y, 120);

    let neg = WorkArea {
        left: -1920,
        top: 0,
        right: 0,
        bottom: 1040,
    };
    let (nx, ny) = compute_popup_position(-1900, 1020, 236, 274, LaunchPosition::BottomLeft, neg);
    assert!(nx >= -1920 && nx + 236 <= 0);
    assert!(ny >= 0 && ny + 274 <= 1040);
}

#[test]
fn accepts_csp_pick_only_for_eyedropper_gesture_or_fresh_release() {
    assert!(should_accept_csp_pick(true, true, None));
    assert!(should_accept_csp_pick(
        false,
        false,
        Some(Duration::from_millis(80))
    ));
    assert!(should_accept_csp_pick(
        false,
        true,
        Some(EYEDROPPER_RELEASE_WINDOW)
    ));
    assert!(!should_accept_csp_pick(true, false, None));
    assert!(!should_accept_csp_pick(
        true,
        false,
        Some(Duration::from_millis(20))
    ));
    assert!(!should_accept_csp_pick(false, false, None));
    assert!(!should_accept_csp_pick(
        false,
        false,
        Some(EYEDROPPER_RELEASE_WINDOW + Duration::from_millis(1))
    ));
}

#[test]
fn matches_keyboard_and_mouse_summon_hotkeys() {
    let kb = HotkeyConfig::default(); // Alt+C
    assert!(matches_summon_hotkey(&kb, 0x43, true, false, false));
    assert!(!matches_summon_hotkey(&kb, 0x43, false, false, false));
    assert!(!matches_summon_hotkey(&kb, 0x43, true, true, false));

    let mouse4 = HotkeyConfig {
        vk: 0x05,
        alt: false,
        ctrl: false,
        shift: false,
        label: "Mouse4".to_string(),
    };
    assert!(matches_summon_hotkey(&mouse4, 0x05, false, false, false));
    assert!(!matches_summon_hotkey(&mouse4, 0x06, false, false, false));

    let disabled = HotkeyConfig {
        vk: 0,
        alt: false,
        ctrl: false,
        shift: false,
        label: "Disabled".to_string(),
    };
    assert!(!matches_summon_hotkey(&disabled, 0, false, false, false));
}

#[test]
fn maps_mouse_hook_messages_to_virtual_keys() {
    assert_eq!(mouse_msg_to_vk(0x0204, 0), Some(0x02)); // WM_RBUTTONDOWN
    assert_eq!(mouse_msg_to_vk(0x0205, 0), Some(0x02)); // WM_RBUTTONUP
    assert_eq!(mouse_msg_to_vk(0x0207, 0), Some(0x04)); // WM_MBUTTONDOWN
    assert_eq!(mouse_msg_to_vk(0x0208, 0), Some(0x04)); // WM_MBUTTONUP
    assert_eq!(mouse_msg_to_vk(0x020B, 1 << 16), Some(0x05)); // XBUTTON1 down
    assert_eq!(mouse_msg_to_vk(0x020C, 2 << 16), Some(0x06)); // XBUTTON2 up
    assert_eq!(mouse_msg_to_vk(0x020B, 0), None);
    assert_eq!(mouse_msg_to_vk(0x0200, 0), None); // WM_MOUSEMOVE
}

fn alt_click() -> MouseDownContext {
    MouseDownContext {
        popup_visible: false,
        inside_popup_rect: false,
        is_rbutton: false,
        alt_down: true,
        eyedropper_tool_active: false,
        trigger_alt: true,
        trigger_right_click: true,
        trigger_eyedropper_tool: false,
    }
}

#[test]
fn hidden_popup_does_not_swallow_gestures_where_it_last_appeared() {
    let hidden = MouseDownContext {
        inside_popup_rect: true,
        ..alt_click()
    };
    assert_eq!(classify_gesture(hidden, || true), GestureKind::Explicit);

    let visible = MouseDownContext {
        popup_visible: true,
        ..hidden
    };
    assert_eq!(classify_gesture(visible, || true), GestureKind::None);

    let beside = MouseDownContext {
        inside_popup_rect: false,
        ..visible
    };
    assert_eq!(classify_gesture(beside, || true), GestureKind::Explicit);
}

#[test]
fn classifies_each_trigger_and_its_cursor_requirement() {
    let alt_disabled = MouseDownContext {
        trigger_alt: false,
        ..alt_click()
    };
    assert_eq!(classify_gesture(alt_disabled, || false), GestureKind::None);

    let right = MouseDownContext {
        is_rbutton: true,
        ..alt_click()
    };
    assert_eq!(classify_gesture(right, || false), GestureKind::Explicit);
    assert_eq!(classify_gesture(right, || true), GestureKind::None);
    let right_disabled = MouseDownContext {
        trigger_right_click: false,
        ..right
    };
    assert_eq!(classify_gesture(right_disabled, || false), GestureKind::None);

    let tool = MouseDownContext {
        alt_down: false,
        eyedropper_tool_active: true,
        trigger_eyedropper_tool: true,
        ..alt_click()
    };
    assert_eq!(classify_gesture(tool, || false), GestureKind::ToolI);
    assert_eq!(classify_gesture(tool, || true), GestureKind::None);
    let tool_disabled = MouseDownContext {
        trigger_eyedropper_tool: false,
        ..tool
    };
    assert_eq!(classify_gesture(tool_disabled, || false), GestureKind::None);
}

fn idle_popup() -> PopupInner {
    PopupInner {
        visible: false,
        hide_requested: false,
        button_down: false,
        gesture_kind: GestureKind::None,
        last_eyedropper_release_at: None,
        awaiting_explicit_open: None,
        pending_rgb: None,
        cached_rgb: None,
        manual_open: None,
    }
}

#[test]
fn csp_reply_is_wanted_only_for_a_changed_color_after_a_gesture() {
    let now = Some(Instant::now());
    assert!(!idle_popup().accepts_reply(true));

    let awaiting = PopupInner {
        awaiting_explicit_open: now,
        ..idle_popup()
    };
    assert!(awaiting.accepts_reply(true));
    assert!(!awaiting.accepts_reply(false));

    let released = PopupInner {
        last_eyedropper_release_at: now,
        ..idle_popup()
    };
    assert!(released.accepts_reply(true));
    assert!(!PopupInner {
        visible: true,
        ..released
    }
    .accepts_reply(true));
}

#[test]
fn popup_is_idle_only_when_a_click_has_nothing_to_cancel() {
    let now = Some(Instant::now());
    assert!(idle_popup().is_idle());
    for busy in [
        PopupInner {
            button_down: true,
            ..idle_popup()
        },
        PopupInner {
            last_eyedropper_release_at: now,
            ..idle_popup()
        },
        PopupInner {
            awaiting_explicit_open: now,
            ..idle_popup()
        },
        PopupInner {
            pending_rgb: Some(RgbColor { r: 1, g: 2, b: 3 }),
            ..idle_popup()
        },
    ] {
        assert!(!busy.is_idle());
    }
}

#[test]
fn tool_keys_track_the_eyedropper() {
    assert_eq!(eyedropper_tool_after_key(0x49), Some(true)); // I
    assert_eq!(eyedropper_tool_after_key(0x42), Some(false)); // B
    assert_eq!(eyedropper_tool_after_key(0x5A), Some(false)); // Z
    assert_eq!(eyedropper_tool_after_key(0x43), None); // C
    assert_eq!(eyedropper_tool_after_key(0x58), None); // X
    assert_eq!(eyedropper_tool_after_key(0x20), None); // Space
}

#[test]
fn auto_hide_only_restores_what_it_hid() {
    use AutoHideAction::{Hide, Keep, Show};
    use ForegroundKind::{Csp, Foreign, OwnWindow};
    let shown = MainWindowState {
        revealed: true,
        ..MainWindowState::default()
    };
    let hidden = MainWindowState {
        auto_hidden: true,
        ..shown
    };
    assert_eq!(decide_auto_hide(Foreign, shown), Hide);
    assert_eq!(decide_auto_hide(Foreign, hidden), Keep);
    assert_eq!(decide_auto_hide(Csp, hidden), Show);
    assert_eq!(decide_auto_hide(OwnWindow, hidden), Show);
    assert_eq!(decide_auto_hide(Csp, shown), Keep);

    let not_yet_revealed = MainWindowState::default();
    assert_eq!(decide_auto_hide(Foreign, not_yet_revealed), Keep);
    assert_eq!(decide_auto_hide(Csp, not_yet_revealed), Keep);

    for kind in [Csp, OwnWindow, Foreign] {
        for state in [shown, hidden] {
            let minimized = MainWindowState {
                minimized: true,
                ..state
            };
            assert_eq!(decide_auto_hide(kind, minimized), Keep);
        }
    }

    let summoned = MainWindowState {
        pinned_by_user: true,
        ..shown
    };
    assert_eq!(decide_auto_hide(Foreign, summoned), Keep);
}

#[test]
fn focus_returns_to_the_previous_app_only_from_our_own_window() {
    assert_eq!(foreground_to_restore(10, 1, 1), Some(10));
    assert_eq!(foreground_to_restore(10, 99, 1), None);
    assert_eq!(foreground_to_restore(0, 1, 1), None);
    assert_eq!(foreground_to_restore(1, 1, 1), None);
}
