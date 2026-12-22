use super::color::{hsv_for, Hsv, PickedColor, RgbColor};
use super::commands::{Command, Model, SYNC_COLOR_CIRCLE, SYNC_SUB_VIEW};
use super::reading::{read_color, Marker, Wheel};
use super::wire::{Kind, Message};
use std::time::{Duration, Instant};

const HEARTBEAT_EVERY: Duration = Duration::from_secs(2);
const POLL_WHILE_CHANGING: Duration = Duration::from_millis(14);
const POLL_AT_REST: Duration = Duration::from_millis(60);
/// How long the polling stays fast after a change in CSP.
const CHANGING_FOR: Duration = Duration::from_secs(2);
const ANSWER_LIMIT: Duration = Duration::from_millis(120);
/// How long after sending a color the replies can still show an older one.
const ECHO: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    Color,
    /// The same RGB at another place on the wheel, along its gray or black edge.
    Marker,
    Nothing,
}

/// A color from CSP that counts.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Heard {
    pub color: PickedColor,
    pub change: Change,
    /// Whether this connection had a color before.
    pub color_was_known: bool,
}

/// Decides what to send when, and what a reply means, for one connection. It is told the time and
/// does no IO.
pub struct Sync {
    started: Instant,
    next_heartbeat: Instant,
    /// `None` when the next poll need not keep a distance.
    last_poll: Option<Instant>,
    awaiting_answer: bool,
    echo_until: Option<Instant>,
    last_change: Option<Instant>,
    wheel: Wheel,
    wheel_is_unreadable: bool,
    last_rgb: Option<RgbColor>,
    /// For colors that come without a hue, in 0..1.
    last_hue: Option<f64>,
    /// From the previous reply, unless a color was sent since.
    last_marker: Option<Marker>,
}

impl Sync {
    pub fn new(now: Instant) -> Self {
        Self {
            started: now,
            next_heartbeat: now,
            last_poll: None,
            awaiting_answer: false,
            echo_until: None,
            last_change: None,
            wheel: Wheel::default(),
            wheel_is_unreadable: false,
            last_rgb: None,
            last_hue: None,
            last_marker: None,
        }
    }

    /// When `due` has something to send, if nothing else happens until then.
    pub fn next_deadline(&self) -> Instant {
        self.next_heartbeat.min(self.next_poll())
    }

    fn next_poll(&self) -> Instant {
        let distance_kept = match self.last_poll {
            None => self.started,
            Some(at) if self.awaiting_answer => at + ANSWER_LIMIT,
            Some(at) if self.last_change.is_some_and(|change| at < change + CHANGING_FOR) => {
                at + POLL_WHILE_CHANGING
            }
            Some(at) => at + POLL_AT_REST,
        };
        self.echo_until.map_or(distance_kept, |echo| echo.max(distance_kept))
    }

    /// What has to be sent now.
    pub fn due(&mut self, now: Instant) -> Vec<Command> {
        let mut commands = Vec::new();
        if now >= self.next_heartbeat {
            self.next_heartbeat = now + HEARTBEAT_EVERY;
            commands.push(Command::heartbeat());
        }
        if now >= self.next_poll() {
            self.last_poll = Some(now);
            self.awaiting_answer = true;
            commands.push(self.poll());
        }
        commands
    }

    fn poll(&self) -> Command {
        let model = if self.wheel_is_unreadable { Model::Rgb } else { self.wheel.model };
        let is_black = self.last_rgb == Some(RgbColor::BLACK);
        Command::ask_color(model, is_black, self.wheel.slot)
    }

    /// Makes a poll due at once, unless an answer is on its way.
    pub fn poll_now(&mut self) {
        self.echo_until = None;
        if !self.awaiting_answer {
            self.last_poll = None;
        }
    }

    pub fn send_color(&mut self, color: PickedColor, now: Instant) -> Command {
        let hsv = hsv_for(color, self.last_hue);
        self.last_rgb = Some(color.rgb);
        self.last_hue = Some(hsv.hue);
        self.last_marker = None;
        self.awaiting_answer = false;
        self.echo_until = Some(now + ECHO);
        Command::set_color(hsv, self.wheel.slot)
    }

    /// `None` when the message says nothing about the color, or came too soon after sending one.
    pub fn hear(&mut self, message: &Message, now: Instant) -> Option<Heard> {
        let is_reply_to = |name| message.kind != Kind::Command && message.command == name;
        let wheel = self.wheel.updated_by(&message.detail);
        let reading = read_color(&message.detail, wheel.slot);
        let from_wheel = is_reply_to(SYNC_COLOR_CIRCLE);
        if reading.is_none() && !from_wheel && !is_reply_to(SYNC_SUB_VIEW) {
            return None;
        }
        self.wheel = wheel;
        self.awaiting_answer = false;
        if self.echo_until.is_some_and(|echo| now < echo) {
            return None;
        }
        if from_wheel && !message.detail.is_empty() {
            self.wheel_is_unreadable = reading.is_none();
        }

        let reading = reading?;
        let known = self.last_rgb.replace(reading.rgb);
        let previous_marker = std::mem::replace(&mut self.last_marker, reading.marker);
        let change = if known != Some(reading.rgb) {
            Change::Color
        } else if marker_moved(reading.rgb, previous_marker, reading.marker) {
            Change::Marker
        } else {
            Change::Nothing
        };
        if change != Change::Nothing {
            self.last_change = Some(now);
        }
        if !reading.rgb.is_gray() {
            self.last_hue = Some(Hsv::from(reading.rgb).hue);
        }
        Some(Heard {
            color: PickedColor {
                rgb: reading.rgb,
                hue: reading.marker.map(|m| m.hue_degrees),
                saturation: reading.marker.map(|m| m.saturation_percent),
            },
            change,
            color_was_known: known.is_some(),
        })
    }
}

/// Whether the marker moved without changing the RGB: hue is free in grays, saturation in black.
fn marker_moved(rgb: RgbColor, before: Option<Marker>, after: Option<Marker>) -> bool {
    let (Some(before), Some(after)) = (before, after) else {
        return false;
    };
    (rgb.is_gray() && before.hue_degrees != after.hue_degrees)
        || (rgb == RgbColor::BLACK && before.saturation_percent != after.saturation_percent)
}

#[cfg(test)]
#[path = "tests/sync.rs"]
mod tests;
