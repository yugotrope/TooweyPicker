use super::pairing::Pairing;
use image::imageops::{resize, FilterType};
use image::{DynamicImage, GrayImage};
use std::panic::{catch_unwind, AssertUnwindSafe};
use xcap::Monitor;

/// Wider pictures are searched at half size too, which finds large codes better.
const WIDE: u32 = 1600;

/// Looks for the QR code of Companion Mode on every monitor.
pub fn scan_screen() -> Result<Pairing, String> {
    let monitors = Monitor::all().map_err(|e| format!("The screen could not be read: {e}"))?;
    monitors
        .iter()
        .find_map(|monitor| {
            // The QR reader can panic on unlucky pictures, which must not end the connection thread.
            catch_unwind(AssertUnwindSafe(|| {
                let picture = monitor.capture_image().ok()?;
                find_pairing(&DynamicImage::ImageRgba8(picture).into_luma8())
            }))
            .ok()
            .flatten()
        })
        .ok_or_else(|| {
            "No QR code found. Open Companion Mode in Clip Studio Paint first, and keep its QR \
             code visible."
                .to_string()
        })
}

fn find_pairing(picture: &GrayImage) -> Option<Pairing> {
    let (width, height) = picture.dimensions();
    read_codes(picture.clone()).or_else(|| {
        (width > WIDE)
            .then(|| resize(picture, width / 2, (height / 2).max(1), FilterType::Triangle))
            .and_then(read_codes)
    })
}

fn read_codes(picture: GrayImage) -> Option<Pairing> {
    rqrr::PreparedImage::prepare(picture)
        .detect_grids()
        .iter()
        .filter_map(|grid| grid.decode().ok())
        .find_map(|(_, text)| pairing_in(&text))
}

fn pairing_in(text: &str) -> Option<Pairing> {
    let looks_right = text.contains("companion.clip-studio.com") || text.contains("?s=");
    looks_right.then(|| Pairing::from_web_address(text).ok()).flatten()
}

#[cfg(test)]
#[path = "tests/scan.rs"]
mod tests;
