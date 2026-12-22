use super::*;
use serde_json::{json, Value};

const FULL: u32 = u32::MAX;
const HEARTBEAT: &str = "TellHeartbeat";
/// Enough for the longest simulation, so that broken rules cannot make a test run forever.
const MANY_STEPS: usize = 1_000;
const RED: RgbColor = RgbColor { r: 255, g: 0, b: 0 };

fn plain(r: u8, g: u8, b: u8) -> PickedColor {
    PickedColor { rgb: RgbColor { r, g, b }, hue: None, saturation: None }
}

fn hsv(h: u32, s: u32, v: u32) -> Value {
    json!({ "HSVColorMainH": h, "HSVColorMainS": s, "HSVColorMainV": v })
}

fn message(kind: Kind, command: &str, detail: Value) -> Message {
    let detail = detail.as_object().cloned().unwrap_or_default();
    Message { kind, command: command.to_string(), detail }
}

/// Runs the rules on a clock of milliseconds since the start of the connection.
struct Clock {
    start: Instant,
    sync: Sync,
}

impl Clock {
    fn new() -> Self {
        let start = Instant::now();
        Self { start, sync: Sync::new(start) }
    }

    /// Connected and past the first poll, which CSP answered with this color at 0 ms.
    fn showing(detail: Value) -> Self {
        let mut clock = Self::new();
        clock.names_at(0);
        clock.hear(0, detail);
        clock
    }

    /// Like `showing`, but long enough ago for the polling to be slow. Returns the time.
    fn resting(detail: Value) -> (Self, u64) {
        let mut clock = Self::showing(detail.clone());
        for _ in 0..MANY_STEPS {
            let now = clock.next();
            clock.due_at(now);
            clock.hear(now, detail.clone());
            if now >= 2_500 {
                return (clock, now);
            }
        }
        panic!("the clock does not get ahead");
    }

    fn at(&self, ms: u64) -> Instant {
        self.start + Duration::from_millis(ms)
    }

    fn next(&self) -> u64 {
        (self.sync.next_deadline() - self.start).as_millis() as u64
    }

    fn due_at(&mut self, ms: u64) -> Vec<Command> {
        self.sync.due(self.at(ms))
    }

    fn names_at(&mut self, ms: u64) -> Vec<&'static str> {
        self.due_at(ms).iter().map(|c| c.name).collect()
    }

    /// The detail of the poll that is due, without the heartbeat.
    fn poll_at(&mut self, ms: u64) -> Option<String> {
        self.due_at(ms).into_iter().find(|c| c.name != HEARTBEAT).map(|c| c.detail)
    }

    fn hear(&mut self, ms: u64, detail: Value) -> Option<Heard> {
        self.hear_message(ms, message(Kind::Success, SYNC_COLOR_CIRCLE, detail))
    }

    fn hear_message(&mut self, ms: u64, message: Message) -> Option<Heard> {
        self.sync.hear(&message, self.at(ms))
    }

    fn change(&mut self, ms: u64, detail: Value) -> Change {
        self.hear(ms, detail).expect("the reply counts").change
    }

    fn send(&mut self, ms: u64, color: PickedColor) -> Command {
        self.sync.send_color(color, self.at(ms))
    }
}

#[test]
fn a_connection_starts_with_a_heartbeat_and_a_poll() {
    let mut clock = Clock::new();
    assert_eq!(clock.next(), 0);
    assert_eq!(clock.names_at(0), [HEARTBEAT, SYNC_COLOR_CIRCLE]);
    assert!(clock.names_at(0).is_empty());
}

#[test]
fn heartbeats_come_every_two_seconds() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    let mut beats = Vec::new();
    for _ in 0..MANY_STEPS {
        let now = clock.next();
        if now > 6_000 {
            break;
        }
        if clock.names_at(now).contains(&HEARTBEAT) {
            beats.push(now);
        }
        clock.hear(now, hsv(0, 0, FULL));
    }
    assert_eq!(beats, [2_000, 4_000, 6_000]);
}

#[test]
fn a_deadline_never_stays_in_the_past() {
    let mut clock = Clock::showing(hsv(0, FULL, FULL));
    clock.send(3, plain(1, 2, 3));
    for step in 1..400 {
        let now = step * 9;
        clock.due_at(now);
        assert!(clock.next() > now, "at {now}");
        if step % 5 == 0 {
            clock.hear(now, hsv(0, 0, step as u32 * 5_000_000));
        }
    }
}

#[test]
fn polls_are_fast_for_two_seconds_after_a_change_and_slow_later() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    let mut polls = vec![0];
    for _ in 0..MANY_STEPS {
        let now = clock.next();
        if now > 2_300 {
            break;
        }
        if clock.poll_at(now).is_some() {
            polls.push(now);
        }
        clock.hear(now, hsv(0, 0, FULL));
    }
    assert!(polls.len() > 100);
    for pair in polls.windows(2) {
        let expected = if pair[0] < 2_000 { 14 } else { 60 };
        assert_eq!(pair[1] - pair[0], expected, "after {}", pair[0]);
    }
}

#[test]
fn a_late_answer_makes_up_for_the_distance_between_polls() {
    let (mut clock, now) = Clock::resting(hsv(0, 0, FULL));
    assert_eq!(clock.next(), now + 60);
    clock.due_at(now + 60);
    clock.hear(now + 60 + 90, hsv(0, 0, FULL));
    assert!(clock.poll_at(now + 60 + 90).is_some());
}

#[test]
fn an_unanswered_poll_holds_back_the_next_for_120_ms() {
    let mut clock = Clock::new();
    clock.due_at(0);
    assert_eq!(clock.next(), 120);
    assert!(clock.names_at(119).is_empty());
    assert_eq!(clock.names_at(120), [SYNC_COLOR_CIRCLE]);
}

#[test]
fn only_color_replies_end_the_wait() {
    for (message, ends_it) in [
        (message(Kind::Success, SYNC_COLOR_CIRCLE, json!({})), true),
        (message(Kind::Refusal, SYNC_COLOR_CIRCLE, json!({})), true),
        (message(Kind::Success, SYNC_SUB_VIEW, json!({ "x": 1 })), true),
        (message(Kind::Success, "SomethingElse", hsv(0, 0, 0)), true),
        (message(Kind::Command, SYNC_COLOR_CIRCLE, hsv(0, 0, 0)), true),
        (message(Kind::Command, SYNC_COLOR_CIRCLE, json!({})), false),
        (message(Kind::Success, HEARTBEAT, json!({})), false),
        (message(Kind::Success, "SetCurrentColor", json!({ "HSVColorH": 1 })), false),
    ] {
        let mut clock = Clock::new();
        clock.due_at(0);
        clock.hear_message(5, message.clone());
        assert_eq!(clock.next() < 120, ends_it, "{message:?}");
    }
}

#[test]
fn replies_right_after_sending_a_color_are_ignored() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    clock.send(10, plain(0, 0, 200));
    assert_eq!(clock.hear(11, hsv(0, 0, FULL)), None);
    assert_eq!(clock.hear(109, hsv(0, 0, FULL)), None);
    assert_eq!(clock.change(110, hsv(0, 0, FULL)), Change::Color);
}

#[test]
fn slot_and_model_count_even_in_an_ignored_reply() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    clock.send(10, plain(0, 0, 200));
    clock.hear(20, json!({ "CurrentColorIndex": 1, "ColorSelectionModel": "HLS" }));
    assert!(clock.send(30, plain(0, 0, 201)).detail.starts_with(r#"{"ColorIndex":1,"#));
    let poll = clock.poll_at(130).unwrap();
    assert!(poll.ends_with(r#""CurrentColorIndex":1,"ColorSelectionModel":"HLS"}"#), "{poll}");
}

#[test]
fn no_poll_starts_while_replies_are_ignored() {
    let (mut clock, now) = Clock::resting(hsv(0, 0, FULL));
    clock.send(now + 5, plain(9, 9, 9));
    assert_eq!(clock.next(), now + 105);
    assert!(clock.poll_at(now + 104).is_none());
    assert!(clock.poll_at(now + 105).is_some());
}

#[test]
fn an_ignored_reply_still_answers_the_poll() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    clock.send(10, plain(9, 9, 9));
    clock.sync.awaiting_answer = true;
    assert_eq!(clock.next(), 120);
    clock.hear(20, hsv(0, 0, FULL));
    assert_eq!(clock.next(), 110);
}

#[test]
fn sending_a_color_ends_the_wait_for_an_answer() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    clock.due_at(14);
    assert_eq!(clock.next(), 134);
    clock.send(15, plain(9, 9, 9));
    assert_eq!(clock.next(), 115);
}

#[test]
fn poll_now_lifts_the_echo_rule_and_polls_at_once() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    clock.send(10, plain(0, 0, 200));
    clock.sync.poll_now();
    assert!(clock.poll_at(11).is_some());
    assert_eq!(clock.change(15, hsv(0, 0, FULL)), Change::Color);
}

#[test]
fn poll_now_does_not_overtake_a_poll_that_is_under_way() {
    let mut clock = Clock::showing(hsv(0, 0, FULL));
    clock.due_at(14);
    clock.sync.poll_now();
    assert!(clock.poll_at(15).is_none());
    assert!(clock.poll_at(133).is_none());

    let mut clock = Clock::showing(hsv(0, 0, FULL));
    clock.due_at(14);
    clock.sync.poll_now();
    assert!(clock.poll_at(134).is_some());
}

#[test]
fn the_first_reply_is_a_change_of_an_unknown_color() {
    let mut clock = Clock::new();
    let first = clock.hear(1, hsv(0, FULL, FULL)).unwrap();
    assert_eq!(
        first,
        Heard {
            color: PickedColor { rgb: RED, hue: Some(0.0), saturation: Some(100.0) },
            change: Change::Color,
            color_was_known: false,
        }
    );
    let second = clock.hear(2, hsv(0, FULL, FULL)).unwrap();
    assert_eq!(second, Heard { change: Change::Nothing, color_was_known: true, ..first });
}

#[test]
fn a_sent_color_counts_as_known() {
    let mut clock = Clock::new();
    clock.send(0, plain(255, 0, 0));
    let heard = clock.hear(100, hsv(0, FULL, FULL)).unwrap();
    assert_eq!(heard.change, Change::Nothing);
    assert!(heard.color_was_known);
}

#[test]
fn a_reply_without_hsv_has_no_hue_or_saturation() {
    let mut clock = Clock::new();
    let rgb = json!({ "CurrentColorRed": FULL, "CurrentColorGreen": 0, "CurrentColorBlue": 0 });
    let heard = clock.hear_message(1, message(Kind::Success, SYNC_SUB_VIEW, rgb)).unwrap();
    assert_eq!(heard.color, plain(255, 0, 0));
}

#[test]
fn the_marker_moves_by_hue_in_gray_and_also_by_saturation_in_black() {
    let gray = FULL / 5 * 2;
    for (before, after, expected) in [
        (hsv(7, 0, gray), hsv(8, 0, gray), Change::Marker),
        (hsv(7, 0, gray), hsv(7, 0, gray), Change::Nothing),
        (hsv(7, 0, gray), hsv(7, 3, gray), Change::Nothing),
        (hsv(7, 9, 0), hsv(7, 10, 0), Change::Marker),
        (hsv(7, 9, 0), hsv(8, 9, 0), Change::Marker),
        (hsv(7, 9, 0), hsv(7, 9, 1), Change::Nothing),
        (hsv(7, FULL, FULL), hsv(8, FULL, FULL), Change::Nothing),
        (hsv(7, FULL, FULL), hsv(7, FULL - 1, FULL), Change::Nothing),
    ] {
        let mut clock = Clock::showing(before.clone());
        assert_eq!(clock.change(1, after.clone()), expected, "{before} {after}");
    }
}

#[test]
fn a_marker_move_is_compared_with_the_previous_reply() {
    let mut clock = Clock::showing(hsv(7, 0, 0));
    assert_eq!(clock.change(1, hsv(8, 0, 0)), Change::Marker);
    assert_eq!(clock.change(2, hsv(8, 0, 0)), Change::Nothing);
    assert_eq!(clock.change(3, hsv(7, 0, 0)), Change::Marker);
}

#[test]
fn the_first_reply_after_a_sent_color_is_no_marker_move() {
    let mut clock = Clock::showing(hsv(7, 0, 0));
    clock.send(1, PickedColor { hue: Some(200.0), saturation: Some(30.0), ..plain(0, 0, 0) });
    assert_eq!(clock.change(101, hsv(9, 5, 0)), Change::Nothing);
    assert_eq!(clock.change(102, hsv(10, 5, 0)), Change::Marker);
}

#[test]
fn a_reply_without_hue_is_no_marker_move_and_neither_is_the_next() {
    let mut clock = Clock::showing(hsv(7, 0, 0));
    let rgb = json!({ "CurrentColorRed": 0, "CurrentColorGreen": 0, "CurrentColorBlue": 0 });
    assert_eq!(clock.change(1, rgb), Change::Nothing);
    assert_eq!(clock.change(2, hsv(9, 0, 0)), Change::Nothing);
}

#[test]
fn a_marker_move_speeds_up_the_polling() {
    let (mut clock, now) = Clock::resting(hsv(7, 0, 0));
    assert_eq!(clock.next(), now + 60);
    clock.hear(now + 1, hsv(8, 0, 0));
    assert_eq!(clock.next(), now + 14);
}

#[test]
fn a_sent_color_does_not_speed_up_the_polling() {
    let (mut clock, now) = Clock::resting(hsv(7, 0, 0));
    clock.send(now, plain(255, 0, 0));
    clock.poll_at(now + 100);
    clock.hear(now + 101, hsv(0, FULL, FULL));
    assert_eq!(clock.next(), now + 160);
}

#[test]
fn a_black_color_is_not_claimed_as_black() {
    let ask = |is_black| Command::ask_color(Model::Hsv, is_black, Default::default()).detail;
    let mut clock = Clock::new();
    assert_eq!(clock.poll_at(0), Some(ask(false)));
    clock.hear(1, hsv(5, 5, 0));
    assert_eq!(clock.poll_at(14), Some(ask(true)));
    clock.hear(15, hsv(5, 5, FULL));
    assert_eq!(clock.poll_at(28), Some(ask(false)));
    clock.send(30, plain(0, 0, 0));
    assert_eq!(clock.poll_at(130), Some(ask(true)));
}

#[test]
fn polls_follow_the_model_of_csp() {
    let naming = |model: &str| {
        let mut detail = hsv(0, 0, FULL);
        detail["ColorSelectionModel"] = json!(model);
        detail
    };
    let mut clock = Clock::showing(naming("hsl"));
    assert!(clock.poll_at(14).unwrap().contains(r#""ColorSelectionModel":"HLS""#));
    clock.hear(15, naming("HSV"));
    assert!(clock.poll_at(28).unwrap().contains(r#""ColorSelectionModel":"HSV""#));
}

#[test]
fn polls_ask_for_rgb_while_the_wheel_cannot_be_read() {
    let mut clock = Clock::new();
    let poll_name = |clock: &mut Clock, ms| {
        clock.sync.poll_now();
        clock.names_at(ms).last().copied()
    };
    clock.hear(1, json!({}));
    assert_eq!(poll_name(&mut clock, 2), Some(SYNC_COLOR_CIRCLE));

    clock.hear(3, json!({ "Strange": 1 }));
    assert_eq!(poll_name(&mut clock, 4), Some(SYNC_SUB_VIEW));

    let rgb = json!({ "CurrentColorRed": 9, "CurrentColorGreen": 9, "CurrentColorBlue": 9 });
    clock.hear_message(5, message(Kind::Success, SYNC_SUB_VIEW, rgb));
    assert_eq!(poll_name(&mut clock, 6), Some(SYNC_SUB_VIEW));

    clock.hear(7, hsv(0, 0, 0));
    assert_eq!(poll_name(&mut clock, 8), Some(SYNC_COLOR_CIRCLE));
}

#[test]
fn a_color_without_hue_uses_the_newest_hue_of_the_connection() {
    let gray = plain(80, 80, 80);
    let hue_of = |command: Command| {
        let detail: Value = serde_json::from_str(&command.detail).unwrap();
        (detail["HSVColorH"].as_f64().unwrap() / f64::from(FULL) * 360.0).round()
    };
    let mut clock = Clock::new();
    assert_eq!(hue_of(clock.send(0, gray)), 0.0);

    clock.send(1, PickedColor { hue: Some(200.0), ..gray });
    assert_eq!(hue_of(clock.send(2, gray)), 200.0);

    clock.hear(200, hsv(FULL / 3, FULL, FULL));
    clock.hear(201, hsv(FULL / 2, 0, FULL));
    assert_eq!(hue_of(clock.send(202, gray)), 120.0);

    clock.send(203, plain(0, 0, 255));
    assert_eq!(hue_of(clock.send(204, gray)), 240.0);
}
