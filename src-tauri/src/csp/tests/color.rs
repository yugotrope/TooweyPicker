use super::*;

fn rgb(r: u8, g: u8, b: u8) -> RgbColor {
    RgbColor { r, g, b }
}

fn picked(rgb: RgbColor, hue: Option<f64>, saturation: Option<f64>) -> PickedColor {
    PickedColor { rgb, hue, saturation }
}

/// What CSP gets to see, after the numbers became integers.
fn received(hsv: Hsv) -> RgbColor {
    let through = |unit: f64| Level::from_unit(unit).to_unit();
    Hsv {
        hue: through(hsv.hue),
        saturation: through(hsv.saturation),
        value: through(hsv.value),
    }
    .to_rgb()
}

#[test]
fn levels_spread_the_unit_range_over_all_integers() {
    assert_eq!(Level::from_unit(0.0), Level(0));
    assert_eq!(Level::from_unit(1.0), Level(4_294_967_295));
    assert_eq!(Level::from_unit(0.2), Level(858_993_459));
    assert_eq!(Level(4_294_967_295).to_unit(), 1.0);
}

#[test]
fn known_colors_convert_both_ways() {
    for (color, hue, saturation, value) in [
        (rgb(255, 0, 0), 0.0, 1.0, 1.0),
        (rgb(0, 255, 0), 120.0, 1.0, 1.0),
        (rgb(0, 0, 255), 240.0, 1.0, 1.0),
        (rgb(255, 255, 0), 60.0, 1.0, 1.0),
        (rgb(51, 102, 153), 210.0, 2.0 / 3.0, 0.6),
        (rgb(204, 51, 153), 320.0, 0.75, 0.8),
        (rgb(51, 51, 51), 0.0, 0.0, 0.2),
    ] {
        let hsv = Hsv::from(color);
        assert!((hsv.hue * 360.0 - hue).abs() < 1e-9, "{color:?} {hsv:?}");
        assert!((hsv.saturation - saturation).abs() < 1e-9, "{color:?} {hsv:?}");
        assert!((hsv.value - value).abs() < 1e-9, "{color:?} {hsv:?}");
        let hue = hue / 360.0;
        assert_eq!(Hsv { hue, saturation, value }.to_rgb(), color);
    }
}

#[test]
fn hls_converts_to_rgb() {
    assert_eq!(hls_to_rgb(0.0, 0.5, 1.0), rgb(255, 0, 0));
    assert_eq!(hls_to_rgb(210.0 / 360.0, 0.4, 0.5), rgb(51, 102, 153));
    assert_eq!(hls_to_rgb(0.7, 1.0, 1.0), rgb(255, 255, 255));
    assert_eq!(hls_to_rgb(0.7, 0.0, 1.0), rgb(0, 0, 0));
    assert_eq!(hls_to_rgb(0.7, 0.2, 0.0), rgb(51, 51, 51));
}

#[test]
fn a_full_turn_is_red_again() {
    assert_eq!(Hsv { hue: 1.0, saturation: 1.0, value: 1.0 }.to_rgb(), rgb(255, 0, 0));
    assert_eq!(hls_to_rgb(1.0, 0.5, 1.0), rgb(255, 0, 0));
}

#[test]
fn whatever_is_sent_rounds_back_to_the_picked_rgb() {
    let hues = [
        None,
        Some(f64::NAN),
        Some(f64::INFINITY),
        Some(-1e-20),
        Some(-47.3),
        Some(0.0),
        Some(29.97),
        Some(60.0),
        Some(133.7),
        Some(180.0),
        Some(251.1),
        Some(359.999_999),
        Some(360.0),
        Some(1234.5),
    ];
    let saturations = [
        None,
        Some(f64::NAN),
        Some(f64::NEG_INFINITY),
        Some(-8.0),
        Some(0.0),
        Some(0.4),
        Some(41.9),
        Some(99.7),
        Some(100.0),
        Some(730.0),
    ];
    let coarse: Vec<u8> = (0..=255).step_by(17).collect();
    let edges = vec![0, 1, 2, 3, 127, 128, 253, 254, 255];
    for steps in [coarse, edges] {
        for &r in &steps {
            for &g in &steps {
                for &b in &steps {
                    for hue in hues {
                        for saturation in saturations {
                            let color = picked(rgb(r, g, b), hue, saturation);
                            for fallback in [None, Some(0.61)] {
                                let hsv = hsv_for(color, fallback);
                                assert_eq!(received(hsv), color.rgb, "{color:?} {fallback:?}");
                            }
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn the_picked_hue_and_saturation_are_sent_unchanged() {
    let mut checked = 0;
    for hue in (0..3600).step_by(37).map(|tenths| f64::from(tenths) / 3600.0) {
        for saturation in [0.03, 0.2, 0.55, 0.81, 1.0] {
            for value in [0.02, 0.1, 0.37, 0.74, 1.0] {
                let color = Hsv { hue, saturation, value }.to_rgb();
                let degrees = Some(hue * 360.0);
                let hsv = hsv_for(picked(color, degrees, Some(saturation * 100.0)), None);
                assert!((hsv.hue - hue).abs() < 1e-12, "{color:?} {hue}");
                assert!((hsv.saturation - saturation).abs() < 1e-12, "{color:?} {hue}");

                let hsv = hsv_for(picked(color, degrees, None), None);
                assert!((hsv.hue - hue).abs() < 1e-12, "{color:?} {hue}");
                checked += 1;
            }
        }
    }
    assert!(checked > 2000);
}

#[test]
fn black_keeps_hue_and_saturation() {
    let hsv = hsv_for(picked(RgbColor::BLACK, Some(90.0), Some(64.0)), Some(0.9));
    assert_eq!(hsv, Hsv { hue: 0.25, saturation: 0.64, value: 0.0 });
}

#[test]
fn gray_keeps_the_hue_but_no_saturation_that_would_tint_it() {
    let gray = rgb(120, 120, 120);
    let value = 120.0 / 255.0;
    let expected = Hsv { hue: 0.75, saturation: 0.0, value };
    assert_eq!(hsv_for(picked(gray, Some(270.0), Some(80.0)), None), expected);
    assert_eq!(hsv_for(picked(gray, Some(270.0), None), None), expected);
    assert_eq!(hsv_for(picked(gray, Some(-90.0), None), None), expected);
    assert_eq!(hsv_for(picked(gray, None, Some(80.0)), Some(0.75)), expected);
    assert_eq!(hsv_for(picked(gray, None, None), None), Hsv { hue: 0.0, ..expected });
}

#[test]
fn an_unusable_hue_counts_as_none() {
    let color = rgb(90, 90, 90);
    for hue in [None, Some(f64::NAN), Some(f64::INFINITY)] {
        assert_eq!(hsv_for(picked(color, hue, None), Some(0.3)).hue, 0.3);
    }
    assert_eq!(hsv_for(picked(color, Some(360.0), None), Some(0.3)).hue, 0.0);
}

#[test]
fn a_hue_from_another_color_is_not_forced_on_this_one() {
    let blue = rgb(20, 40, 200);
    assert_eq!(hsv_for(picked(blue, Some(30.0), Some(50.0)), None), Hsv::from(blue));
}

#[test]
fn picked_color_json_is_flat() {
    let json = |color| serde_json::to_string(&color).unwrap();
    assert_eq!(
        json(picked(rgb(1, 20, 255), Some(12.5), Some(100.0))),
        r#"{"r":1,"g":20,"b":255,"hue":12.5,"saturation":100.0}"#
    );
    assert_eq!(
        json(picked(rgb(0, 0, 0), None, None)),
        r#"{"r":0,"g":0,"b":0,"hue":null,"saturation":null}"#
    );
}
