use super::*;
use serde_json::json;

const FULL: u32 = u32::MAX;
const FIFTH: u32 = FULL / 5;

const RED: RgbColor = RgbColor { r: 255, g: 0, b: 0 };
const GREEN: RgbColor = RgbColor { r: 0, g: 255, b: 0 };
const BLUE: RgbColor = RgbColor { r: 0, g: 0, b: 255 };
const DARK_GRAY: RgbColor = RgbColor { r: 51, g: 51, b: 51 };

/// Joins objects, so that a test can combine colors in one detail.
fn detail(parts: &[Value]) -> Detail {
    parts.iter().filter_map(Value::as_object).flatten().map(|(k, v)| (k.clone(), v.clone())).collect()
}

fn hsv(prefix: &str, h: u32, s: u32, v: u32) -> Value {
    json!({ format!("{prefix}H"): h, format!("{prefix}S"): s, format!("{prefix}V"): v })
}

fn hls(prefix: &str, h: u32, l: u32, s: u32) -> Value {
    json!({ format!("{prefix}H"): h, format!("{prefix}L"): l, format!("{prefix}S"): s })
}

fn rgb(r: u32, g: u32, b: u32) -> Value {
    json!({ "CurrentColorRed": r, "CurrentColorGreen": g, "CurrentColorBlue": b })
}

fn read_rgb(parts: &[Value], slot: Slot) -> Option<RgbColor> {
    read_color(&detail(parts), slot).map(|reading| reading.rgb)
}

#[test]
fn hsv_comes_from_the_selected_slot() {
    let both = [hsv("HSVColorMain", 0, FULL, FULL), hsv("HSVColorSub", FULL / 3, FULL, FULL)];
    assert_eq!(read_rgb(&both, Slot::Main), Some(RED));
    assert_eq!(read_rgb(&both, Slot::Sub), Some(GREEN));
}

#[test]
fn hsv_without_a_slot_is_the_second_choice() {
    let plain = hsv("HSVColor", FULL / 3 * 2, FULL, FULL);
    let main = hsv("HSVColorMain", 0, FULL, FULL);
    assert_eq!(read_rgb(std::slice::from_ref(&plain), Slot::Main), Some(BLUE));
    assert_eq!(read_rgb(&[main.clone(), plain.clone()], Slot::Main), Some(RED));
    assert_eq!(read_rgb(&[main, plain], Slot::Sub), Some(BLUE));
}

#[test]
fn hls_layouts_are_tried_in_order() {
    let half = FULL / 2 + 1;
    let layouts = [
        (hls("HLSColorSub", 0, half, FULL), RED),
        (hls("HSLColorSub", FULL / 3, half, FULL), GREEN),
        (hls("HLSColor", FULL / 3 * 2, half, FULL), BLUE),
        (hls("HSLColor", 0, FIFTH, 0), DARK_GRAY),
    ];
    let parts: Vec<Value> = layouts.iter().map(|(part, _)| part.clone()).collect();
    for (at, (_, expected)) in layouts.iter().enumerate() {
        assert_eq!(read_rgb(&parts[at..], Slot::Sub), Some(*expected), "layout {at}");
    }
    assert_eq!(read_rgb(&[hls("HLSColorMain", 0, half, FULL)], Slot::Main), Some(RED));
    assert_eq!(read_rgb(&[hls("HSLColorMain", 0, half, FULL)], Slot::Main), Some(RED));
    assert_eq!(read_rgb(&[hls("HLSColorMain", 0, half, FULL)], Slot::Sub), None);
}

#[test]
fn rgb_is_read_and_rounded_to_nearest() {
    assert_eq!(read_rgb(&[rgb(0, 0, FULL)], Slot::Main), Some(BLUE));
    let step = f64::from(FULL) / 255.0;
    let near = |n: f64| (n * step) as u32;
    assert_eq!(
        read_rgb(&[rgb(near(9.49), near(9.51), near(200.0))], Slot::Main),
        Some(RgbColor { r: 9, g: 10, b: 200 })
    );
}

#[test]
fn hsv_comes_before_hls_and_rgb_unless_the_detail_names_hls() {
    let colors = [
        hsv("HSVColorMain", 0, FULL, FULL),
        hls("HLSColorMain", FULL / 3, FULL / 2 + 1, FULL),
        rgb(0, 0, FULL),
    ];
    let naming = |model: &str| {
        let mut parts = colors.to_vec();
        parts.push(json!({ "ColorSelectionModel": model }));
        read_rgb(&parts, Slot::Main)
    };
    assert_eq!(read_rgb(&colors, Slot::Main), Some(RED));
    assert_eq!(read_rgb(&colors[1..], Slot::Main), Some(GREEN));
    assert_eq!(naming("HSV"), Some(RED));
    for model in ["HLS", "hls", "HSL", "hSl"] {
        assert_eq!(naming(model), Some(GREEN), "{model}");
    }

    let names_hls = json!({ "ColorSelectionModel": "HLS" });
    assert_eq!(read_rgb(&[names_hls.clone(), colors[0].clone(), colors[2].clone()], Slot::Main), Some(RED));
    assert_eq!(read_rgb(&[names_hls, colors[2].clone()], Slot::Main), Some(BLUE));
}

#[test]
fn a_color_needs_all_three_numbers() {
    for (complete, parts) in [
        (hsv("HSVColorMain", 0, FULL, FULL), ["HSVColorMainH", "HSVColorMainS", "HSVColorMainV"]),
        (hls("HLSColor", 0, FULL, FULL), ["HLSColorH", "HLSColorL", "HLSColorS"]),
        (rgb(FULL, 0, 0), ["CurrentColorRed", "CurrentColorGreen", "CurrentColorBlue"]),
    ] {
        for part in parts {
            let mut broken = detail(std::slice::from_ref(&complete));
            broken.remove(part);
            assert_eq!(read_color(&broken, Slot::Main), None, "without {part}");
            broken.insert(part.to_string(), json!("12"));
            assert_eq!(read_color(&broken, Slot::Main), None, "text in {part}");
        }
    }
    assert_eq!(read_color(&Detail::new(), Slot::Main), None);

    let half_hsv = json!({ "HSVColorMainH": 0, "HSVColorMainS": 0 });
    assert_eq!(read_rgb(&[half_hsv, rgb(0, 0, FULL)], Slot::Main), Some(BLUE));
}

#[test]
fn numbers_outside_the_range_do_no_harm() {
    let odd = json!({ "CurrentColorRed": -5, "CurrentColorGreen": 1e300, "CurrentColorBlue": 0.5 });
    assert_eq!(read_rgb(&[odd], Slot::Main), Some(GREEN));
}

#[test]
fn hue_and_saturation_are_passed_on_as_reported() {
    let marker = |parts: &[Value]| read_color(&detail(parts), Slot::Main).unwrap().marker;
    let black = hsv("HSVColorMain", FIFTH, FIFTH * 4, 0);
    let reported = marker(std::slice::from_ref(&black)).unwrap();
    assert!((reported.hue_degrees - 72.0).abs() < 1e-9);
    assert!((reported.saturation_percent - 80.0).abs() < 1e-9);
    assert_eq!(marker(&[hsv("HSVColor", FULL, 0, 0)]).unwrap().hue_degrees, 360.0);

    assert_eq!(marker(&[black.clone(), json!({ "ColorSelectionModel": "hls" })]), None);
    assert_eq!(marker(&[rgb(1, 2, 3)]), None);
    assert_eq!(marker(&[hls("HLSColor", 1, 2, 3)]), None);
    assert!(marker(&[black, json!({ "ColorSelectionModel": "HSV" })]).is_some());
}

#[test]
fn slot_and_model_are_remembered_until_they_are_named_again() {
    let after = |wheel: Wheel, value: Value| wheel.updated_by(&detail(&[value]));
    let start = Wheel::default();
    assert_eq!(start, Wheel { slot: Slot::Main, model: Model::Hsv });

    let sub = after(start, json!({ "CurrentColorIndex": 1 }));
    assert_eq!(sub, Wheel { slot: Slot::Sub, model: Model::Hsv });
    let hls = after(sub, json!({ "ColorSelectionModel": "HSL" }));
    assert_eq!(hls, Wheel { slot: Slot::Sub, model: Model::Hls });
    assert_eq!(after(hls, json!({})), hls);
    assert_eq!(after(hls, json!({ "CurrentColorIndex": "x", "ColorSelectionModel": 3 })), hls);
    assert_eq!(after(hls, json!({ "CurrentColorIndex": 2 })).slot, Slot::Sub);
    assert_eq!(
        after(hls, json!({ "CurrentColorIndex": 0, "ColorSelectionModel": "HSV" })),
        start
    );
}
