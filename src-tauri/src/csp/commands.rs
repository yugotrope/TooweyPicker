use super::color::{Hsv, Level};
use serde_json::json;

pub const AUTHENTICATE: &str = "Authenticate";
pub const SYNC_COLOR_CIRCLE: &str = "SyncColorCircleUIState";
pub const SYNC_SUB_VIEW: &str = "SyncSubViewUIState";

/// The two colors of CSP's color wheel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Slot {
    #[default]
    Main = 0,
    Sub = 1,
}

/// The color numbers that CSP works with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Model {
    Hsv,
    Hls,
    Rgb,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Command {
    pub name: &'static str,
    pub detail: String,
}

impl Command {
    /// `next_token` is what the next login will use.
    pub fn log_in(generation: &str, token: &str, next_token: &str) -> Self {
        Self {
            name: AUTHENTICATE,
            detail: json!([generation, token, next_token]).to_string(),
        }
    }

    pub fn heartbeat() -> Self {
        Self {
            name: "TellHeartbeat",
            detail: r#"{"IdleTimerResetRequested":true}"#.to_string(),
        }
    }

    pub fn set_color(color: Hsv, slot: Slot) -> Self {
        let [h, s, v] = [color.hue, color.saturation, color.value].map(|x| Level::from_unit(x).0);
        let index = slot as u8;
        Self {
            name: "SetCurrentColor",
            detail: format!(
                r#"{{"ColorIndex":{index},"ColorSpaceKind":"HSV","HSVColorH":{h},"HSVColorS":{s},"HSVColorV":{v},"IsColorTransparent":false}}"#
            ),
        }
    }

    /// CSP has no plain "get": it answers with its color when we claim to show another one. So the
    /// claim is black, or almost black when CSP `is_black` itself.
    pub fn ask_color(model: Model, is_black: bool, slot: Slot) -> Self {
        let n = u8::from(is_black);
        let i = slot as u8;
        let (name, detail) = match model {
            Model::Hsv => (
                SYNC_COLOR_CIRCLE,
                format!(
                    r#"{{"IsManipulating":false,"HSVColorMainH":0,"HSVColorMainS":0,"HSVColorMainV":{n},"HSVColorSubH":0,"HSVColorSubS":0,"HSVColorSubV":{n},"CurrentColorIndex":{i},"ColorSelectionModel":"HSV"}}"#
                ),
            ),
            Model::Hls => (
                SYNC_COLOR_CIRCLE,
                format!(
                    r#"{{"IsManipulating":false,"HLSColorMainH":0,"HLSColorMainL":{n},"HLSColorMainS":0,"HLSColorSubH":0,"HLSColorSubL":{n},"HLSColorSubS":0,"CurrentColorIndex":{i},"ColorSelectionModel":"HLS"}}"#
                ),
            ),
            Model::Rgb => (
                SYNC_SUB_VIEW,
                format!(
                    r#"{{"IsManipulating":false,"CurrentColorRed":{n},"CurrentColorGreen":{n},"CurrentColorBlue":{n}}}"#
                ),
            ),
        };
        Self { name, detail }
    }
}

#[cfg(test)]
#[path = "tests/commands.rs"]
mod tests;
