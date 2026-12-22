use super::hue_fit::{hsv_as_picked, hsv_with_exact_hue};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct RgbColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

impl RgbColor {
    pub const BLACK: Self = Self { r: 0, g: 0, b: 0 };

    /// From channels in 0..1.
    pub fn from_unit(channels: [f64; 3]) -> Self {
        let [r, g, b] = channels.map(|c| (c * 255.0).round() as u8);
        Self { r, g, b }
    }

    pub fn is_gray(self) -> bool {
        self.r == self.g && self.g == self.b
    }

    fn channels(self) -> [u8; 3] {
        [self.r, self.g, self.b]
    }
}

/// A color with the hue (degrees) and HSV saturation (0..100) it was picked with, if known.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct PickedColor {
    #[serde(flatten)]
    pub rgb: RgbColor,
    pub hue: Option<f64>,
    pub saturation: Option<f64>,
}

/// A number as CSP writes it: 0..1 spread over all 32-bit integers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Level(pub u32);

impl Level {
    pub fn from_unit(unit: f64) -> Self {
        Self((unit * f64::from(u32::MAX)).round() as u32)
    }

    pub fn to_unit(self) -> f64 {
        f64::from(self.0) / f64::from(u32::MAX)
    }
}

/// All parts in 0..1, where hue 1 is a full turn.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Hsv {
    pub hue: f64,
    pub saturation: f64,
    pub value: f64,
}

impl Hsv {
    pub fn to_rgb(self) -> RgbColor {
        RgbColor::from_unit(
            pure_hue(self.hue).map(|c| self.value * (1.0 - self.saturation * (1.0 - c))),
        )
    }
}

impl From<(f64, f64, f64)> for Hsv {
    fn from((hue, saturation, value): (f64, f64, f64)) -> Self {
        Self { hue, saturation, value }
    }
}

impl From<RgbColor> for Hsv {
    fn from(rgb: RgbColor) -> Self {
        let [r, g, b] = rgb.channels().map(|c| f64::from(c) / 255.0);
        let max = r.max(g).max(b);
        let range = max - r.min(g).min(b);
        if range == 0.0 {
            return Self { hue: 0.0, saturation: 0.0, value: max };
        }
        let sixths = if max == r {
            ((g - b) / range).rem_euclid(6.0)
        } else if max == g {
            (b - r) / range + 2.0
        } else {
            (r - g) / range + 4.0
        };
        Self { hue: sixths / 6.0, saturation: range / max, value: max }
    }
}

/// The RGB of HLS parts in 0..1.
pub fn hls_to_rgb(hue: f64, lightness: f64, saturation: f64) -> RgbColor {
    let range = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    RgbColor::from_unit(pure_hue(hue).map(|c| lightness + (c - 0.5) * range))
}

/// The RGB of a hue at full saturation and value.
fn pure_hue(hue: f64) -> [f64; 3] {
    let sixths = hue * 6.0;
    [
        (sixths - 3.0).abs() - 1.0,
        2.0 - (sixths - 2.0).abs(),
        2.0 - (sixths - 4.0).abs(),
    ]
    .map(|c| c.clamp(0.0, 1.0))
}

/// The HSV to send for a picked color. It always rounds back to the same RGB, or CSP's reply would
/// look like a new color. `fallback_hue` (0..1) is used when the color comes without one.
pub fn hsv_for(color: PickedColor, fallback_hue: Option<f64>) -> Hsv {
    let rgb = color.rgb.channels();
    let hue = color.hue.and_then(turn_from_degrees).or(fallback_hue);
    let saturation = color
        .saturation
        .filter(|s| s.is_finite())
        .map(|s| (s / 100.0).clamp(0.0, 1.0));

    let as_picked = hue
        .zip(saturation)
        .and_then(|(hue, saturation)| hsv_as_picked(rgb, hue, saturation));
    if let Some(hsv) = as_picked {
        return hsv.into();
    }
    let plain = Hsv::from(color.rgb);
    if color.rgb.is_gray() {
        return Hsv { hue: hue.unwrap_or(0.0), ..plain };
    }
    hue.and_then(|hue| hsv_with_exact_hue(rgb, hue))
        .map_or(plain, Hsv::from)
}

/// Degrees as part of a turn, from 0 up to but not including 1.
fn turn_from_degrees(degrees: f64) -> Option<f64> {
    let turn = degrees.rem_euclid(360.0) / 360.0;
    // A tiny negative angle rounds up to a full turn.
    degrees.is_finite().then_some(if turn < 1.0 { turn } else { 0.0 })
}

#[cfg(test)]
#[path = "tests/color.rs"]
mod tests;
