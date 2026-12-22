use super::*;
use crate::csp::fake_csp::web_address;
use image::imageops::overlay;
use image::Luma;

#[path = "qr_image.rs"]
mod qr_image;
use qr_image::qr_image;

fn screen(width: u32, height: u32) -> GrayImage {
    GrayImage::from_pixel(width, height, Luma([90]))
}

fn companion_code() -> String {
    web_address("10.0.0.2\t5150\tk\tg")
}

#[test]
fn finds_the_companion_mode_code_among_others() {
    let mut picture = screen(900, 500);
    overlay(&mut picture, &qr_image("https://example.com/menu", 5), 20, 40);
    assert!(find_pairing(&picture).is_none());

    overlay(&mut picture, &qr_image(&companion_code(), 5), 500, 200);
    let pairing = find_pairing(&picture).unwrap();
    assert_eq!(pairing.addresses, ["10.0.0.2"]);
    assert_eq!(pairing.port, 5150);
}

#[test]
fn finds_a_code_on_a_wide_screen() {
    let mut picture = screen(2560, 700);
    overlay(&mut picture, &qr_image(&companion_code(), 6), 1700, 100);
    assert_eq!(find_pairing(&picture).map(|p| p.port), Some(5150));
}

#[test]
fn accepts_only_text_that_holds_a_login() {
    let address = companion_code();
    let code = address.split_once("?s=").unwrap().1;
    assert!(pairing_in(&address).is_some());
    assert!(pairing_in(&format!("https://other.example/?s={code}")).is_some());
    assert!(pairing_in(&format!("https://other.example/?a=1&s={code}")).is_none());
    assert!(pairing_in("https://companion.clip-studio.com/rc/fr").is_none());
    assert!(pairing_in("https://shop.example/?s=shoes").is_none());
    assert!(pairing_in("").is_none());
}

#[test]
fn tiny_and_blank_pictures_hold_nothing() {
    for (width, height) in [(1, 1), (3, 700), (1700, 1)] {
        assert!(find_pairing(&screen(width, height)).is_none());
    }
}
