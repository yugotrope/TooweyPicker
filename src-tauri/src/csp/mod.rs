//! The connection to Clip Studio Paint's Companion Mode.

mod bridge;
mod color;
mod commands;
mod hue_fit;
mod inbox;
mod link;
mod local_hosts;
mod pairing;
mod reading;
mod scan;
mod session;
mod snapshot;
mod sync;
mod wire;
mod worker;

pub use bridge::CspBridge;
pub use color::{PickedColor, RgbColor};
pub use snapshot::CspStatus;

#[cfg(test)]
#[path = "tests/end_to_end.rs"]
mod end_to_end;

#[cfg(test)]
#[path = "tests/fake_csp.rs"]
mod fake_csp;
