use crate::csp::RgbColor;
use crate::settings::{AppSettings, HotkeyConfig, LaunchPosition};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
#[cfg(not(target_os = "windows"))]
use tauri::Manager;

static LAST_EXTERNAL_HWND: AtomicIsize = AtomicIsize::new(0);

// Raw handles cached at setup: Tauri's `hwnd()` round-trips through the UI thread, which would
// stall every click system-wide if called from a low-level hook.
static MAIN_HWND: AtomicIsize = AtomicIsize::new(0);
static POPUP_HWND: AtomicIsize = AtomicIsize::new(0);
static SETTINGS_HWND: AtomicIsize = AtomicIsize::new(0);

static MAIN_REVEALED: AtomicBool = AtomicBool::new(false);
static MAIN_AUTO_HIDDEN: AtomicBool = AtomicBool::new(false);
static MAIN_PINNED_BY_USER: AtomicBool = AtomicBool::new(false);

pub const EYEDROPPER_RELEASE_WINDOW: Duration = Duration::from_millis(450);
const EXPLICIT_OPEN_FALLBACK: Duration = Duration::from_millis(65);

#[derive(Debug, Clone, Copy)]
pub struct WorkArea {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// Positions the popup relative to the cursor according to `LaunchPosition`
/// (20px offset), flipping to the opposite side if it would clip the work area,
/// then clamping strictly inside `work`.
pub fn compute_popup_position(
    cursor_x: i32,
    cursor_y: i32,
    popup_w: i32,
    popup_h: i32,
    pos: LaunchPosition,
    work: WorkArea,
) -> (i32, i32) {
    const OFFSET: i32 = 20;

    let mut x = match pos {
        LaunchPosition::TopLeft | LaunchPosition::Left | LaunchPosition::BottomLeft => {
            let candidate = cursor_x - popup_w - OFFSET;
            if candidate < work.left {
                cursor_x + OFFSET
            } else {
                candidate
            }
        }
        LaunchPosition::TopRight | LaunchPosition::Right | LaunchPosition::BottomRight => {
            let candidate = cursor_x + OFFSET;
            if candidate + popup_w > work.right {
                cursor_x - popup_w - OFFSET
            } else {
                candidate
            }
        }
        LaunchPosition::Top | LaunchPosition::Bottom => cursor_x - popup_w / 2,
    };

    let mut y = match pos {
        LaunchPosition::TopLeft | LaunchPosition::Top | LaunchPosition::TopRight => {
            let candidate = cursor_y - popup_h - OFFSET;
            if candidate < work.top {
                cursor_y + OFFSET
            } else {
                candidate
            }
        }
        LaunchPosition::BottomLeft | LaunchPosition::Bottom | LaunchPosition::BottomRight => {
            let candidate = cursor_y + OFFSET;
            if candidate + popup_h > work.bottom {
                cursor_y - popup_h - OFFSET
            } else {
                candidate
            }
        }
        LaunchPosition::Left | LaunchPosition::Right => cursor_y - popup_h / 2,
    };

    let max_x = (work.right - popup_w).max(work.left);
    let max_y = (work.bottom - popup_h).max(work.top);
    x = x.clamp(work.left, max_x);
    y = y.clamp(work.top, max_y);
    (x, y)
}

/// Accepts a CSP color change as a popup trigger only when it originates from
/// an active eyedropper press or within the post-release window (never CSP UI panels or hotkeys).
pub fn should_accept_csp_pick(
    button_down: bool,
    gesture_is_eyedropper: bool,
    since_eyedropper_release: Option<Duration>,
) -> bool {
    if button_down {
        return gesture_is_eyedropper;
    }
    since_eyedropper_release.is_some_and(|d| d <= EYEDROPPER_RELEASE_WINDOW)
}

pub fn matches_summon_hotkey(
    hk: &HotkeyConfig,
    vk: u32,
    alt: bool,
    ctrl: bool,
    shift: bool,
) -> bool {
    hk.vk != 0 && vk == hk.vk && hk.alt == alt && hk.ctrl == ctrl && hk.shift == shift
}

pub fn mouse_msg_to_vk(msg: u32, mouse_data: u32) -> Option<u32> {
    match msg {
        0x0204 | 0x0205 => Some(0x02), // WM_RBUTTONDOWN / WM_RBUTTONUP -> VK_RBUTTON
        0x0207 | 0x0208 => Some(0x04), // WM_MBUTTONDOWN / WM_MBUTTONUP -> VK_MBUTTON
        0x020B | 0x020C => match (mouse_data >> 16) & 0xFFFF {
            1 => Some(0x05), // XBUTTON1 -> VK_XBUTTON1
            2 => Some(0x06), // XBUTTON2 -> VK_XBUTTON2
            _ => None,
        },
        _ => None,
    }
}

/// Records (or, with 0, forgets) the raw handle of one of the app windows.
pub fn cache_window_handle(label: &str, hwnd_raw: isize) {
    let slot = match label {
        "main" => &MAIN_HWND,
        "popup" => &POPUP_HWND,
        "settings" => &SETTINGS_HWND,
        _ => return,
    };
    slot.store(hwnd_raw, Ordering::Release);
}

fn cached_handle(slot: &AtomicIsize) -> Option<isize> {
    Some(slot.load(Ordering::Acquire)).filter(|h| *h != 0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ForegroundKind {
    Csp,
    OwnWindow,
    Foreign,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutoHideAction {
    Keep,
    Show,
    Hide,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct MainWindowState {
    pub revealed: bool,
    pub auto_hidden: bool,
    pub pinned_by_user: bool,
    pub minimized: bool,
}

/// Minimized windows are left alone in both directions, only windows auto-hide itself hid are
/// shown again, and a window the user summoned stays up until CSP is next in the foreground.
pub fn decide_auto_hide(foreground: ForegroundKind, window: MainWindowState) -> AutoHideAction {
    if window.minimized {
        return AutoHideAction::Keep;
    }
    match foreground {
        ForegroundKind::Csp | ForegroundKind::OwnWindow if window.auto_hidden => {
            AutoHideAction::Show
        }
        ForegroundKind::Foreign
            if window.revealed && !window.auto_hidden && !window.pinned_by_user =>
        {
            AutoHideAction::Hide
        }
        _ => AutoHideAction::Keep,
    }
}

/// Focus goes back to the previous app only while we still hold it, so clicking a third app
/// to leave the hex field is not overridden.
pub fn foreground_to_restore(previous: isize, foreground: isize, ours: isize) -> Option<isize> {
    (previous != 0 && previous != ours && foreground == ours).then_some(previous)
}

/// Tool-switch letters: `I` selects the eyedropper, the other CSP tool keys leave it.
fn eyedropper_tool_after_key(vk: u32) -> Option<bool> {
    match vk {
        0x49 => Some(true),
        0x41 | 0x42 | 0x44..=0x48 | 0x4A..=0x57 | 0x59 | 0x5A => Some(false),
        _ => None,
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows::Win32::Foundation::{
        CloseHandle, HWND, LPARAM, LRESULT, MAX_PATH, POINT, RECT, WPARAM,
    };
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_ESCAPE, VK_MENU, VK_SHIFT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetCursorInfo, GetCursorPos, GetForegroundWindow,
        GetMessageW, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic,
        LoadCursorW, SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, SetWindowsHookExW,
        ShowWindow, ShowWindowAsync, TranslateMessage, UnhookWindowsHookEx, CURSORINFO, EVENT_SYSTEM_FOREGROUND, GWL_EXSTYLE,
        HHOOK, HWND_TOPMOST, IDC_ARROW, IDC_HAND, IDC_IBEAM, IDC_NO, IDC_SIZEALL, IDC_SIZENESW,
        IDC_SIZENS, IDC_SIZENWSE, IDC_SIZEWE, IDC_WAIT, KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNOACTIVATE, WH_KEYBOARD_LL, WH_MOUSE_LL,
        WINEVENT_OUTOFCONTEXT, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN,
        WM_MBUTTONUP, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN,
        WM_XBUTTONUP, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    };

    static WATCHER_APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();
    static WATCHER_ENABLED: std::sync::OnceLock<Arc<AtomicBool>> = std::sync::OnceLock::new();
    static WATCHER_POPUP: std::sync::OnceLock<PopupCoordinator> = std::sync::OnceLock::new();
    static WATCHER_SETTINGS: std::sync::OnceLock<Arc<RwLock<AppSettings>>> =
        std::sync::OnceLock::new();
    static WATCHER_POLL_NOW: std::sync::OnceLock<Arc<dyn Fn() + Send + Sync>> =
        std::sync::OnceLock::new();
    static WATCHER_LAST_RGB: std::sync::OnceLock<Arc<dyn Fn() -> Option<RgbColor> + Send + Sync>> =
        std::sync::OnceLock::new();
    static STANDARD_CURSORS: std::sync::OnceLock<Vec<isize>> = std::sync::OnceLock::new();
    static SUMMON_KEY_HELD: AtomicBool = AtomicBool::new(false);
    static SUMMON_VK_HELD: AtomicU32 = AtomicU32::new(0);
    static BASE_KEY_HELD: AtomicBool = AtomicBool::new(false);
    static BASE_VK_HELD: AtomicU32 = AtomicU32::new(0);

    pub fn apply_overlay_styles(hwnd_raw: isize) {
        unsafe {
            let hwnd = HWND(hwnd_raw as *mut _);
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            // Windows hides WS_EX_NOACTIVATE windows from the taskbar unless WS_EX_APPWINDOW is set.
            let new_ex = (ex & !(WS_EX_TOOLWINDOW.0 as isize))
                | (WS_EX_TOPMOST.0 as isize)
                | (WS_EX_NOACTIVATE.0 as isize)
                | (WS_EX_APPWINDOW.0 as isize);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }

    pub fn apply_popup_styles(hwnd_raw: isize) {
        unsafe {
            let hwnd = HWND(hwnd_raw as *mut _);
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let new_ex = ex
                | (WS_EX_TOPMOST.0 as isize)
                | (WS_EX_NOACTIVATE.0 as isize)
                | (WS_EX_TOOLWINDOW.0 as isize);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }

    // Every show and hide of the main window is posted, so they apply in order and the hook thread
    // never waits on the UI thread.
    fn post_show_main(hwnd_raw: isize) {
        unsafe {
            let _ = ShowWindowAsync(HWND(hwnd_raw as *mut _), SW_SHOWNOACTIVATE);
        }
    }

    /// First reveal after the frontend has rendered.
    pub fn reveal_main_window(hwnd_raw: isize) {
        MAIN_AUTO_HIDDEN.store(false, Ordering::SeqCst);
        MAIN_REVEALED.store(true, Ordering::SeqCst);
        post_show_main(hwnd_raw);
    }

    /// Explicit user request (tray, second launch): un-minimizes and outranks auto-hide.
    pub fn summon_main_window() {
        let Some(hwnd) = cached_handle(&MAIN_HWND) else {
            return;
        };
        MAIN_PINNED_BY_USER.store(true, Ordering::SeqCst);
        reveal_main_window(hwnd);
    }

    pub fn on_auto_hide_toggled(enabled: bool) {
        MAIN_PINNED_BY_USER.store(false, Ordering::SeqCst);
        if !enabled {
            show_if_auto_hidden();
        }
    }

    fn show_if_auto_hidden() {
        let Some(hwnd_raw) = cached_handle(&MAIN_HWND) else {
            return;
        };
        if MAIN_AUTO_HIDDEN.swap(false, Ordering::SeqCst) {
            post_show_main(hwnd_raw);
        }
    }

    pub fn hide_window(hwnd_raw: isize) {
        unsafe {
            let hwnd = HWND(hwnd_raw as *mut _);
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
    }

    pub fn set_allow_activate(hwnd_raw: isize, allow: bool) {
        unsafe {
            let hwnd = HWND(hwnd_raw as *mut _);
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            if allow {
                let fg = GetForegroundWindow();
                if fg.0 != hwnd.0 && !fg.0.is_null() {
                    LAST_EXTERNAL_HWND.store(fg.0 as isize, Ordering::SeqCst);
                }
                let new_ex = ex & !(WS_EX_NOACTIVATE.0 as isize);
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
                let _ = SetWindowPos(
                    hwnd,
                    HWND::default(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED,
                );
                let _ = SetForegroundWindow(hwnd);
            } else {
                let fg = GetForegroundWindow().0 as isize;
                let new_ex = ex | (WS_EX_NOACTIVATE.0 as isize);
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
                let _ = SetWindowPos(
                    hwnd,
                    HWND::default(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED,
                );
                let prev = LAST_EXTERNAL_HWND.swap(0, Ordering::SeqCst);
                if let Some(prev) = foreground_to_restore(prev, fg, hwnd_raw) {
                    let _ = SetForegroundWindow(HWND(prev as *mut _));
                }
            }
        }
    }

    fn process_exe_name(hwnd: HWND) -> Option<String> {
        unsafe {
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 {
                return None;
            }
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; MAX_PATH as usize];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buf.as_mut_ptr()),
                &mut size,
            );
            let _ = CloseHandle(handle);
            if ok.is_ok() && size > 0 {
                let path = OsString::from_wide(&buf[..size as usize])
                    .to_string_lossy()
                    .into_owned();
                path.rsplit('\\').next().map(|s| s.to_lowercase())
            } else {
                None
            }
        }
    }

    pub fn is_csp_foreground() -> bool {
        unsafe {
            let fg = GetForegroundWindow();
            if fg.0.is_null() {
                return false;
            }
            process_exe_name(fg).as_deref() == Some("clipstudiopaint.exe")
        }
    }

    pub fn is_csp_or_self_foreground() -> bool {
        unsafe {
            let fg = GetForegroundWindow();
            if fg.0.is_null() {
                return false;
            }
            matches!(
                process_exe_name(fg).as_deref(),
                Some("clipstudiopaint.exe") | Some("toowey-picker.exe")
            )
        }
    }

    pub fn is_settings_window_foreground() -> bool {
        let fg = unsafe { GetForegroundWindow() }.0 as isize;
        cached_handle(&SETTINGS_HWND) == Some(fg)
    }

    pub fn is_alt_down() -> bool {
        unsafe { (GetAsyncKeyState(VK_MENU.0 as i32) as u16 & 0x8000) != 0 }
    }

    pub fn is_ctrl_down() -> bool {
        unsafe { (GetAsyncKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0 }
    }

    pub fn is_shift_down() -> bool {
        unsafe { (GetAsyncKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0 }
    }

    pub fn is_escape_down() -> bool {
        unsafe { (GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000) != 0 }
    }

    pub fn is_standard_ui_cursor() -> bool {
        let std_list = STANDARD_CURSORS.get_or_init(|| {
            let ids = [
                IDC_ARROW,
                IDC_IBEAM,
                IDC_HAND,
                IDC_WAIT,
                IDC_NO,
                IDC_SIZEALL,
                IDC_SIZENS,
                IDC_SIZEWE,
                IDC_SIZENWSE,
                IDC_SIZENESW,
            ];
            let mut out = Vec::with_capacity(ids.len());
            for id in ids {
                if let Ok(h) = unsafe { LoadCursorW(None, id) } {
                    out.push(h.0 as isize);
                }
            }
            out
        });

        unsafe {
            let mut ci = CURSORINFO {
                cbSize: std::mem::size_of::<CURSORINFO>() as u32,
                ..Default::default()
            };
            if GetCursorInfo(&mut ci).is_err() {
                return false;
            }
            std_list.contains(&(ci.hCursor.0 as isize))
        }
    }

    pub fn is_point_inside_window(hwnd_raw: isize, x: i32, y: i32) -> bool {
        unsafe {
            let hwnd = HWND(hwnd_raw as *mut _);
            let mut rect = RECT::default();
            if GetWindowRect(hwnd, &mut rect).is_err() {
                return false;
            }
            x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
        }
    }

    pub fn show_popup_near_cursor(hwnd_raw: isize, launch_pos: LaunchPosition) {
        unsafe {
            let hwnd = HWND(hwnd_raw as *mut _);
            let mut pt = POINT::default();
            if GetCursorPos(&mut pt).is_err() {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                return;
            }

            let mut win_rect = RECT::default();
            let (popup_w, popup_h) = if GetWindowRect(hwnd, &mut win_rect).is_ok() {
                (
                    (win_rect.right - win_rect.left).max(1),
                    (win_rect.bottom - win_rect.top).max(1),
                )
            } else {
                (236, 274)
            };

            let monitor = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            let work = if GetMonitorInfoW(monitor, &mut info).as_bool() {
                WorkArea {
                    left: info.rcWork.left,
                    top: info.rcWork.top,
                    right: info.rcWork.right,
                    bottom: info.rcWork.bottom,
                }
            } else {
                WorkArea {
                    left: 0,
                    top: 0,
                    right: 1920,
                    bottom: 1080,
                }
            };

            let (x, y) = compute_popup_position(pt.x, pt.y, popup_w, popup_h, launch_pos, work);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                x,
                y,
                0,
                0,
                SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }

    unsafe extern "system" fn win_event_proc(
        _hook: HWINEVENTHOOK,
        _event: u32,
        hwnd: HWND,
        _id_object: i32,
        _id_child: i32,
        _event_thread: u32,
        _event_time: u32,
    ) {
        let Some(enabled) = WATCHER_ENABLED.get() else {
            return;
        };
        if !enabled.load(Ordering::Relaxed) {
            return;
        }
        let Some(our_hwnd_raw) = cached_handle(&MAIN_HWND) else {
            return;
        };
        if hwnd.0 as isize == our_hwnd_raw {
            return;
        }
        let Some(exe) = process_exe_name(hwnd) else {
            return;
        };
        let foreground = match exe.as_str() {
            "clipstudiopaint.exe" => ForegroundKind::Csp,
            "toowey-picker.exe" => ForegroundKind::OwnWindow,
            _ => ForegroundKind::Foreign,
        };
        if foreground == ForegroundKind::Csp {
            MAIN_PINNED_BY_USER.store(false, Ordering::SeqCst);
        }

        let our_hwnd = HWND(our_hwnd_raw as *mut _);
        let window = MainWindowState {
            revealed: MAIN_REVEALED.load(Ordering::SeqCst),
            auto_hidden: MAIN_AUTO_HIDDEN.load(Ordering::SeqCst),
            pinned_by_user: MAIN_PINNED_BY_USER.load(Ordering::SeqCst),
            minimized: IsIconic(our_hwnd).as_bool(),
        };
        match decide_auto_hide(foreground, window) {
            AutoHideAction::Keep => {}
            AutoHideAction::Show => show_if_auto_hidden(),
            AutoHideAction::Hide => {
                MAIN_AUTO_HIDDEN.store(true, Ordering::SeqCst);
                let _ = ShowWindowAsync(our_hwnd, SW_HIDE);
                // Auto-hide may have been switched off, and its restore already run, since the
                // check at the top.
                if !enabled.load(Ordering::SeqCst) {
                    show_if_auto_hidden();
                }
            }
        }
    }

    fn hotkey_pressed(select: fn(&AppSettings) -> &HotkeyConfig, vk: u32) -> bool {
        let matched = WATCHER_SETTINGS
            .get()
            .and_then(|s| s.read().ok())
            .is_some_and(|g| {
                let hk = select(&g);
                hk.vk == vk
                    && matches_summon_hotkey(hk, vk, is_alt_down(), is_ctrl_down(), is_shift_down())
            });
        matched && !is_settings_window_foreground() && is_csp_or_self_foreground()
    }

    fn try_trigger_summon_hotkey(vk: u32) -> bool {
        if !hotkey_pressed(|s| &s.summon_hotkey, vk) {
            return false;
        }
        if !SUMMON_KEY_HELD.swap(true, Ordering::Relaxed) {
            SUMMON_VK_HELD.store(vk, Ordering::Relaxed);
            if let Some(popup) = WATCHER_POPUP.get() {
                let last_rgb = WATCHER_LAST_RGB.get().and_then(|f| f());
                popup.toggle_at_cursor(last_rgb);
            }
            if let Some(poll_now) = WATCHER_POLL_NOW.get() {
                poll_now();
            }
        }
        true
    }

    fn release_summon_hotkey(vk: u32) -> bool {
        if vk != 0 && SUMMON_VK_HELD.load(Ordering::Relaxed) == vk {
            SUMMON_VK_HELD.store(0, Ordering::Relaxed);
            SUMMON_KEY_HELD.store(false, Ordering::Relaxed);
            return true;
        }
        false
    }

    fn try_trigger_base_color_hotkey(vk: u32) -> bool {
        if !hotkey_pressed(|s| &s.base_color_hotkey, vk) {
            return false;
        }
        if !BASE_KEY_HELD.swap(true, Ordering::Relaxed) {
            BASE_VK_HELD.store(vk, Ordering::Relaxed);
            if let Some(app) = WATCHER_APP.get() {
                let last_rgb = WATCHER_LAST_RGB.get().and_then(|f| f());
                let _ = app.emit_to("main", "viewport:set-base-color", last_rgb);
            }
            if let Some(poll_now) = WATCHER_POLL_NOW.get() {
                poll_now();
            }
        }
        true
    }

    fn release_base_color_hotkey(vk: u32) -> bool {
        if vk != 0 && BASE_VK_HELD.load(Ordering::Relaxed) == vk {
            BASE_VK_HELD.store(0, Ordering::Relaxed);
            BASE_KEY_HELD.store(false, Ordering::Relaxed);
            return true;
        }
        false
    }

    unsafe extern "system" fn low_level_mouse_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code >= 0 {
            let msg = wparam.0 as u32;
            match msg {
                WM_LBUTTONDOWN => {
                    if let Some(popup) = WATCHER_POPUP.get() {
                        let msll = &*(lparam.0 as *const MSLLHOOKSTRUCT);
                        popup.on_mouse_down(msll.pt.x, msll.pt.y, false);
                    }
                }
                WM_RBUTTONDOWN => {
                    if !try_trigger_summon_hotkey(0x02) && !try_trigger_base_color_hotkey(0x02) {
                        if let Some(popup) = WATCHER_POPUP.get() {
                            let msll = &*(lparam.0 as *const MSLLHOOKSTRUCT);
                            popup.on_mouse_down(msll.pt.x, msll.pt.y, true);
                        }
                    }
                }
                WM_LBUTTONUP => {
                    if let Some(popup) = WATCHER_POPUP.get() {
                        if popup.on_mouse_up() {
                            if let Some(poll_now) = WATCHER_POLL_NOW.get() {
                                poll_now();
                            }
                        }
                    }
                }
                WM_RBUTTONUP => {
                    let claimed = release_summon_hotkey(0x02) | release_base_color_hotkey(0x02);
                    if !claimed {
                        if let Some(popup) = WATCHER_POPUP.get() {
                            if popup.on_mouse_up() {
                                if let Some(poll_now) = WATCHER_POLL_NOW.get() {
                                    poll_now();
                                }
                            }
                        }
                    }
                }
                WM_MBUTTONDOWN | WM_XBUTTONDOWN => {
                    let msll = &*(lparam.0 as *const MSLLHOOKSTRUCT);
                    if let Some(vk) = mouse_msg_to_vk(msg, msll.mouseData) {
                        if !try_trigger_summon_hotkey(vk) {
                            try_trigger_base_color_hotkey(vk);
                        }
                    }
                }
                WM_MBUTTONUP | WM_XBUTTONUP => {
                    let msll = &*(lparam.0 as *const MSLLHOOKSTRUCT);
                    if let Some(vk) = mouse_msg_to_vk(msg, msll.mouseData) {
                        release_summon_hotkey(vk);
                        release_base_color_hotkey(vk);
                    }
                }
                _ => {}
            }
        }
        CallNextHookEx(HHOOK::default(), code, wparam, lparam)
    }

    unsafe extern "system" fn low_level_keyboard_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code >= 0 {
            let msg = wparam.0 as u32;
            match msg {
                WM_KEYDOWN | WM_SYSKEYDOWN => {
                    let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
                    let vk = kb.vkCode;

                    if !try_trigger_summon_hotkey(vk) && !try_trigger_base_color_hotkey(vk) {
                        if let (Some(popup), Some(active)) =
                            (WATCHER_POPUP.get(), eyedropper_tool_after_key(vk))
                        {
                            // Only a real tool change is worth the process lookup.
                            if popup.eyedropper_tool_active() != active
                                && !is_alt_down()
                                && !is_ctrl_down()
                                && is_csp_foreground()
                            {
                                popup.set_eyedropper_tool_active(active);
                            }
                        }
                    }
                }
                WM_KEYUP | WM_SYSKEYUP => {
                    let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
                    release_summon_hotkey(kb.vkCode);
                    release_base_color_hotkey(kb.vkCode);
                }
                _ => {}
            }
        }
        CallNextHookEx(HHOOK::default(), code, wparam, lparam)
    }

    pub fn start_csp_focus_watcher(
        app: AppHandle,
        enabled: Arc<AtomicBool>,
        popup: PopupCoordinator,
        settings: Arc<RwLock<AppSettings>>,
        poll_now: Arc<dyn Fn() + Send + Sync>,
        last_rgb: Arc<dyn Fn() -> Option<RgbColor> + Send + Sync>,
    ) {
        let _ = WATCHER_APP.set(app);
        let _ = WATCHER_ENABLED.set(enabled);
        let _ = WATCHER_POPUP.set(popup);
        let _ = WATCHER_SETTINGS.set(settings);
        let _ = WATCHER_POLL_NOW.set(poll_now);
        let _ = WATCHER_LAST_RGB.set(last_rgb);
        std::thread::spawn(|| unsafe {
            let fg_hook = SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(win_event_proc),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            );
            let mouse_hook = SetWindowsHookExW(WH_MOUSE_LL, Some(low_level_mouse_proc), None, 0);
            let kb_hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(low_level_keyboard_proc), None, 0);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            if let Ok(kh) = kb_hook {
                if !kh.is_invalid() {
                    let _ = UnhookWindowsHookEx(kh);
                }
            }
            if let Ok(mh) = mouse_hook {
                if !mh.is_invalid() {
                    let _ = UnhookWindowsHookEx(mh);
                }
            }
            if !fg_hook.is_invalid() {
                let _ = UnhookWinEvent(fg_hook);
            }
        });
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;
    pub fn apply_overlay_styles(_hwnd_raw: isize) {}
    pub fn apply_popup_styles(_hwnd_raw: isize) {}
    pub fn reveal_main_window(_hwnd_raw: isize) {}
    pub fn summon_main_window() {}
    pub fn on_auto_hide_toggled(_enabled: bool) {}
    pub fn hide_window(_hwnd_raw: isize) {}
    pub fn set_allow_activate(_hwnd_raw: isize, _allow: bool) {}
    pub fn is_csp_foreground() -> bool {
        false
    }
    pub fn is_csp_or_self_foreground() -> bool {
        false
    }
    pub fn is_alt_down() -> bool {
        false
    }
    pub fn is_escape_down() -> bool {
        false
    }
    pub fn is_standard_ui_cursor() -> bool {
        true
    }
    pub fn is_point_inside_window(_hwnd_raw: isize, _x: i32, _y: i32) -> bool {
        false
    }
    pub fn show_popup_near_cursor(_hwnd_raw: isize, _launch_pos: LaunchPosition) {}
    pub fn start_csp_focus_watcher(
        _app: AppHandle,
        _enabled: Arc<AtomicBool>,
        _popup: PopupCoordinator,
        _settings: Arc<RwLock<AppSettings>>,
        _poll_now: Arc<dyn Fn() + Send + Sync>,
        _last_rgb: Arc<dyn Fn() -> Option<RgbColor> + Send + Sync>,
    ) {
    }
}

pub use imp::{
    apply_overlay_styles, apply_popup_styles, hide_window, is_alt_down, is_csp_foreground,
    is_csp_or_self_foreground, is_escape_down, is_point_inside_window, is_standard_ui_cursor,
    on_auto_hide_toggled, reveal_main_window, set_allow_activate, show_popup_near_cursor,
    start_csp_focus_watcher, summon_main_window,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GestureKind {
    None,
    Explicit,
    ToolI,
}

/// Everything the gesture decision needs except the cursor shape, which is a slower lookup.
#[derive(Debug, Clone, Copy)]
struct MouseDownContext {
    popup_visible: bool,
    /// Inside the popup's window rectangle, which outlives the popup being hidden.
    inside_popup_rect: bool,
    is_rbutton: bool,
    alt_down: bool,
    eyedropper_tool_active: bool,
    trigger_alt: bool,
    trigger_right_click: bool,
    trigger_eyedropper_tool: bool,
}

impl MouseDownContext {
    fn is_on_popup(&self) -> bool {
        self.popup_visible && self.inside_popup_rect
    }
}

fn classify_gesture(
    ctx: MouseDownContext,
    is_standard_cursor: impl Fn() -> bool,
) -> GestureKind {
    if ctx.is_on_popup() {
        return GestureKind::None;
    }
    if ctx.is_rbutton {
        return if ctx.trigger_right_click && !is_standard_cursor() {
            GestureKind::Explicit
        } else {
            GestureKind::None
        };
    }
    if ctx.trigger_alt && ctx.alt_down {
        GestureKind::Explicit
    } else if ctx.trigger_eyedropper_tool && ctx.eyedropper_tool_active && !is_standard_cursor() {
        GestureKind::ToolI
    } else {
        GestureKind::None
    }
}

struct PopupInner {
    visible: bool,
    hide_requested: bool,
    button_down: bool,
    gesture_kind: GestureKind,
    last_eyedropper_release_at: Option<Instant>,
    awaiting_explicit_open: Option<Instant>,
    pending_rgb: Option<RgbColor>,
    cached_rgb: Option<RgbColor>,
    manual_open: Option<Option<RgbColor>>,
}

impl PopupInner {
    /// Nothing a plain click could cancel or overwrite.
    fn is_idle(&self) -> bool {
        !self.button_down
            && self.last_eyedropper_release_at.is_none()
            && self.awaiting_explicit_open.is_none()
            && self.pending_rgb.is_none()
    }

    fn accepts_reply(&self, color_changed: bool) -> bool {
        color_changed
            && !self.visible
            && (self.awaiting_explicit_open.is_some()
                || should_accept_csp_pick(
                    self.button_down,
                    self.gesture_kind != GestureKind::None,
                    self.last_eyedropper_release_at.map(|t| t.elapsed()),
                ))
    }
}

#[derive(Clone)]
pub struct PopupCoordinator {
    app: AppHandle,
    settings: Arc<RwLock<AppSettings>>,
    eyedropper_tool_active: Arc<AtomicBool>,
    state: Arc<(Mutex<PopupInner>, Condvar)>,
}

impl PopupCoordinator {
    pub fn new(app: AppHandle, settings: Arc<RwLock<AppSettings>>) -> Self {
        let state = Arc::new((
            Mutex::new(PopupInner {
                visible: false,
                hide_requested: false,
                button_down: false,
                gesture_kind: GestureKind::None,
                last_eyedropper_release_at: None,
                awaiting_explicit_open: None,
                pending_rgb: None,
                cached_rgb: None,
                manual_open: None,
            }),
            Condvar::new(),
        ));

        let coord = Self {
            app,
            settings,
            eyedropper_tool_active: Arc::new(AtomicBool::new(false)),
            state,
        };
        coord.spawn_watcher();
        coord
    }

    fn is_enabled(&self) -> bool {
        self.settings
            .read()
            .map(|s| s.dynamic_popup_enabled)
            .unwrap_or(true)
    }

    pub fn set_eyedropper_tool_active(&self, active: bool) {
        self.eyedropper_tool_active.store(active, Ordering::Relaxed);
    }

    pub fn eyedropper_tool_active(&self) -> bool {
        self.eyedropper_tool_active.load(Ordering::Relaxed)
    }

    pub fn toggle_at_cursor(&self, current_rgb: Option<RgbColor>) {
        let (lock, cvar) = &*self.state;
        if let Ok(mut guard) = lock.lock() {
            if guard.visible {
                guard.visible = false;
                guard.hide_requested = true;
                guard.pending_rgb = None;
                guard.awaiting_explicit_open = None;
                guard.manual_open = None;
                cvar.notify_one();
            } else if self.is_enabled() {
                guard.hide_requested = false;
                guard.manual_open = Some(current_rgb.or(guard.cached_rgb));
                cvar.notify_one();
            }
        }
    }

    pub fn on_mouse_down(&self, pt_x: i32, pt_y: i32, is_rbutton: bool) {
        let (lock, cvar) = &*self.state;
        let Ok((popup_visible, idle)) = lock.lock().map(|g| (g.visible, g.is_idle())) else {
            return;
        };
        let Ok((enabled, trigger_alt, trigger_right_click, trigger_eyedropper_tool)) =
            self.settings.read().map(|s| {
                (
                    s.dynamic_popup_enabled,
                    s.trigger_alt_click,
                    s.trigger_right_click,
                    s.trigger_eyedropper_tool,
                )
            })
        else {
            return;
        };
        if !enabled && !popup_visible {
            return;
        }

        let ctx = MouseDownContext {
            popup_visible,
            inside_popup_rect: popup_visible
                && Self::popup_hwnd().is_some_and(|h| is_point_inside_window(h, pt_x, pt_y)),
            is_rbutton,
            alt_down: is_alt_down(),
            eyedropper_tool_active: self.eyedropper_tool_active(),
            trigger_alt,
            trigger_right_click,
            trigger_eyedropper_tool,
        };
        if ctx.is_on_popup() {
            return;
        }
        let gesture_kind = classify_gesture(ctx, is_standard_ui_cursor);
        let csp_fg = (gesture_kind != GestureKind::None || !idle) && is_csp_foreground();

        let mut should_wake = false;
        if let Ok(mut guard) = lock.lock() {
            if guard.visible {
                guard.visible = false;
                guard.hide_requested = true;
                guard.pending_rgb = None;
                guard.awaiting_explicit_open = None;
                guard.manual_open = None;
                should_wake = true;
            }
            if csp_fg {
                guard.button_down = true;
                guard.gesture_kind = gesture_kind;
                guard.last_eyedropper_release_at = None;
                guard.awaiting_explicit_open = None;
            }
        }
        if should_wake {
            cvar.notify_one();
        }
    }

    pub fn on_mouse_up(&self) -> bool {
        let (lock, cvar) = &*self.state;
        let mut released_eyedropper = false;
        if let Ok(mut guard) = lock.lock() {
            if guard.button_down {
                let kind = guard.gesture_kind;
                guard.button_down = false;
                if kind != GestureKind::None {
                    released_eyedropper = true;
                    let now = Instant::now();
                    guard.last_eyedropper_release_at = Some(now);
                    if kind == GestureKind::Explicit && self.is_enabled() {
                        guard.awaiting_explicit_open = Some(now);
                    }
                }
            }
        }
        if released_eyedropper {
            cvar.notify_one();
        }
        released_eyedropper
    }

    pub fn notify_csp_reply(&self, rgb: RgbColor, color_changed: bool) {
        let (lock, cvar) = &*self.state;
        let wanted = lock.lock().is_ok_and(|mut guard| {
            guard.cached_rgb = Some(rgb);
            guard.accepts_reply(color_changed)
        });
        // Runs on every poll reply, and the mouse hook contends for the lock: the process lookup
        // comes last and unlocked, so the state is checked again afterwards.
        if !wanted || !self.is_enabled() || !is_csp_foreground() {
            return;
        }
        if let Ok(mut guard) = lock.lock() {
            if guard.accepts_reply(color_changed) {
                guard.awaiting_explicit_open = None;
                guard.pending_rgb = Some(rgb);
                cvar.notify_one();
            }
        }
    }

    pub fn hide(&self) {
        let (lock, cvar) = &*self.state;
        if let Ok(mut guard) = lock.lock() {
            guard.visible = false;
            guard.hide_requested = false;
            guard.pending_rgb = None;
            guard.awaiting_explicit_open = None;
            guard.manual_open = None;
            cvar.notify_one();
        }
        Self::hide_popup_window(&self.app);
    }

    fn popup_hwnd() -> Option<isize> {
        cached_handle(&POPUP_HWND)
    }

    fn hide_popup_window(app: &AppHandle) {
        #[cfg(target_os = "windows")]
        {
            let _ = app;
            if let Some(hwnd) = Self::popup_hwnd() {
                hide_window(hwnd);
            }
        }
        #[cfg(not(target_os = "windows"))]
        if let Some(win) = app.get_webview_window("popup") {
            let _ = win.hide();
        }
    }

    fn open_popup_now(app: &AppHandle, settings: &Arc<RwLock<AppSettings>>, rgb: Option<RgbColor>) -> bool {
        let (enabled, launch_pos) = settings
            .read()
            .map(|s| (s.dynamic_popup_enabled, s.launch_position))
            .unwrap_or((true, LaunchPosition::TopRight));
        if !enabled {
            return false;
        }
        if let Some(hwnd) = Self::popup_hwnd() {
            if let Some(c) = rgb {
                let _ = app.emit_to("popup", "popup:open", c);
            }
            apply_popup_styles(hwnd);
            show_popup_near_cursor(hwnd, launch_pos);
            return true;
        }
        false
    }

    fn spawn_watcher(&self) {
        let app = self.app.clone();
        let settings = Arc::clone(&self.settings);
        let state = Arc::clone(&self.state);

        std::thread::spawn(move || {
            let (lock, cvar) = &*state;

            loop {
                let (do_hide, manual_open, is_visible, has_pending, explicit_at, is_btn_down) = {
                    let Ok(mut guard) = lock.lock() else {
                        return;
                    };
                    while !guard.visible
                        && !guard.hide_requested
                        && guard.pending_rgb.is_none()
                        && guard.manual_open.is_none()
                        && guard.awaiting_explicit_open.is_none()
                    {
                        guard = match cvar.wait(guard) {
                            Ok(g) => g,
                            Err(_) => return,
                        };
                    }
                    let do_hide = guard.hide_requested;
                    if do_hide {
                        guard.hide_requested = false;
                    }
                    let manual_open = guard.manual_open.take();
                    (
                        do_hide,
                        manual_open,
                        guard.visible,
                        guard.pending_rgb.is_some(),
                        guard.awaiting_explicit_open,
                        guard.button_down,
                    )
                };

                if do_hide {
                    Self::hide_popup_window(&app);
                }

                if let Some(rgb_opt) = manual_open {
                    if is_csp_or_self_foreground() && Self::open_popup_now(&app, &settings, rgb_opt) {
                        if let Ok(mut guard) = lock.lock() {
                            guard.visible = true;
                        }
                    }
                    continue;
                }

                if !is_visible && has_pending {
                    if is_btn_down {
                        let Ok(guard) = lock.lock() else {
                            return;
                        };
                        if guard.button_down && !guard.hide_requested {
                            let _ = cvar.wait_timeout(guard, Duration::from_millis(16));
                        }
                        continue;
                    }

                    let rgb_opt = {
                        let Ok(mut guard) = lock.lock() else {
                            return;
                        };
                        if guard.button_down || guard.visible {
                            None
                        } else {
                            guard.last_eyedropper_release_at = None;
                            guard.awaiting_explicit_open = None;
                            guard.gesture_kind = GestureKind::None;
                            guard.pending_rgb.take()
                        }
                    };

                    if let Some(rgb) = rgb_opt {
                        if is_csp_foreground() && Self::open_popup_now(&app, &settings, Some(rgb)) {
                            if let Ok(mut guard) = lock.lock() {
                                guard.visible = true;
                            }
                        }
                    }
                    continue;
                }

                if !is_visible {
                    if let Some(started_at) = explicit_at {
                        let elapsed = started_at.elapsed();
                        if elapsed < EXPLICIT_OPEN_FALLBACK {
                            let Ok(guard) = lock.lock() else {
                                return;
                            };
                            if guard.awaiting_explicit_open.is_some()
                                && guard.pending_rgb.is_none()
                                && !guard.hide_requested
                            {
                                let _ = cvar.wait_timeout(guard, EXPLICIT_OPEN_FALLBACK - elapsed);
                            }
                            continue;
                        }

                        // Past EXPLICIT_OPEN_FALLBACK: open with cached color even if CSP didn't send a reply
                        let fallback_rgb = {
                            let Ok(mut guard) = lock.lock() else {
                                return;
                            };
                            if guard.awaiting_explicit_open.is_some()
                                && !guard.visible
                                && !guard.button_down
                            {
                                guard.awaiting_explicit_open = None;
                                guard.last_eyedropper_release_at = None;
                                guard.gesture_kind = GestureKind::None;
                                Some(guard.cached_rgb)
                            } else {
                                None
                            }
                        };

                        if let Some(rgb_opt) = fallback_rgb {
                            if is_csp_foreground() && Self::open_popup_now(&app, &settings, rgb_opt)
                            {
                                if let Ok(mut guard) = lock.lock() {
                                    guard.visible = true;
                                }
                            }
                        }
                        continue;
                    }
                }

                if is_visible {
                    let (still_visible, hide_now) = {
                        let Ok(guard) = lock.lock() else {
                            return;
                        };
                        let Ok((mut g, _)) = cvar.wait_timeout(guard, Duration::from_millis(30))
                        else {
                            return;
                        };
                        let hide_now = g.hide_requested;
                        if hide_now {
                            g.hide_requested = false;
                        }
                        (g.visible, hide_now)
                    };

                    if hide_now {
                        Self::hide_popup_window(&app);
                        continue;
                    }
                    if !still_visible {
                        continue;
                    }

                    let enabled = settings
                        .read()
                        .map(|s| s.dynamic_popup_enabled)
                        .unwrap_or(true);

                    let should_hide =
                        !enabled || is_escape_down() || !is_csp_or_self_foreground();

                    if should_hide {
                        if let Ok(mut guard) = lock.lock() {
                            guard.visible = false;
                            guard.pending_rgb = None;
                            guard.awaiting_explicit_open = None;
                        }
                        Self::hide_popup_window(&app);
                    }
                }
            }
        });
    }
}

pub fn copy_png_to_clipboard(png_bytes: &[u8]) -> Result<(), String> {
    let img = image::load_from_memory(png_bytes)
        .map_err(|e| format!("Failed to decode PNG: {e}"))?
        .to_rgba8();
    let (width, height) = img.dimensions();
    let img_data = arboard::ImageData {
        width: width as usize,
        height: height as usize,
        bytes: std::borrow::Cow::Owned(img.into_raw()),
    };
    let mut clipboard =
        arboard::Clipboard::new().map_err(|e| format!("Clipboard unavailable: {e}"))?;
    clipboard
        .set_image(img_data)
        .map_err(|e| format!("Failed to write image to clipboard: {e}"))?;
    Ok(())
}

#[cfg(test)]
#[path = "tests/win32.rs"]
mod tests;
