use super::color::{hls_to_rgb, Hsv, Level, RgbColor};
use super::commands::{Model, Slot};
use serde_json::{Map, Value};

type Detail = Map<String, Value>;

/// The hue and HSV saturation exactly as CSP reported them.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Marker {
    pub hue_degrees: f64,
    pub saturation_percent: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Reading {
    pub rgb: RgbColor,
    pub marker: Option<Marker>,
}

/// What CSP last said about its wheel. Replies leave out what they consider known.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Wheel {
    pub slot: Slot,
    pub model: Model,
}

impl Default for Wheel {
    fn default() -> Self {
        Self { slot: Slot::Main, model: Model::Hsv }
    }
}

impl Wheel {
    pub fn updated_by(self, detail: &Detail) -> Self {
        let slot = detail
            .get("CurrentColorIndex")
            .and_then(Value::as_f64)
            .map(|index| if index >= 1.0 { Slot::Sub } else { Slot::Main });
        Self {
            slot: slot.unwrap_or(self.slot),
            model: named_model(detail).unwrap_or(self.model),
        }
    }
}

fn named_model(detail: &Detail) -> Option<Model> {
    let name = detail.get("ColorSelectionModel")?.as_str()?;
    let is_hls = ["HLS", "HSL"].iter().any(|hls| name.eq_ignore_ascii_case(hls));
    Some(if is_hls { Model::Hls } else { Model::Hsv })
}

/// The color in a reply's detail, if it holds one that is complete.
pub fn read_color(detail: &Detail, slot: Slot) -> Option<Reading> {
    let slot = match slot {
        Slot::Main => "Main",
        Slot::Sub => "Sub",
    };
    let hsv = levels(detail, &format!("HSVColor{slot}"), ["H", "S", "V"])
        .or_else(|| levels(detail, "HSVColor", ["H", "S", "V"]))
        .map(|[hue, saturation, value]| Hsv { hue, saturation, value });
    let hls = [
        format!("HLSColor{slot}"),
        format!("HSLColor{slot}"),
        "HLSColor".to_string(),
        "HSLColor".to_string(),
    ]
    .iter()
    .find_map(|prefix| levels(detail, prefix, ["H", "L", "S"]))
    .map(|[h, l, s]| hls_to_rgb(h, l, s));
    let rgb = || levels(detail, "CurrentColor", ["Red", "Green", "Blue"]).map(RgbColor::from_unit);

    let from_hsv = hsv.map(Hsv::to_rgb);
    if named_model(detail) == Some(Model::Hls) {
        let rgb = hls.or(from_hsv).or_else(rgb)?;
        return Some(Reading { rgb, marker: None });
    }
    let marker = hsv.map(|hsv| Marker {
        hue_degrees: hsv.hue * 360.0,
        saturation_percent: hsv.saturation * 100.0,
    });
    let rgb = from_hsv.or(hls).or_else(rgb)?;
    Some(Reading { rgb, marker })
}

fn levels(detail: &Detail, prefix: &str, parts: [&str; 3]) -> Option<[f64; 3]> {
    let level = |part: &str| {
        let number = detail.get(&format!("{prefix}{part}"))?.as_f64()?;
        // The cast keeps numbers outside the range at its ends.
        Some(Level(number as u32).to_unit())
    };
    let [a, b, c] = parts.map(level);
    Some([a?, b?, c?])
}

#[cfg(test)]
#[path = "tests/reading.rs"]
mod tests;
