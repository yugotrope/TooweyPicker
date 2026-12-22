/// The HSV (0..1) that has exactly this hue and still rounds to `rgb`, if there is one.
pub fn hsv_with_exact_hue(rgb: [u8; 3], hue: f64) -> Option<(f64, f64, f64)> {
    /// How far a channel can move and still round to the same byte.
    const ROOM: f64 = 0.499;

    let sector = (hue * 6.0).floor();
    let part = hue * 6.0 - sector;
    // The largest, middle and smallest channel at this hue, and where the middle one lies.
    let (channels, middle_at) = match sector as i32 {
        0 => ([0, 1, 2], part),
        1 => ([1, 0, 2], 1.0 - part),
        2 => ([1, 2, 0], part),
        3 => ([2, 1, 0], 1.0 - part),
        4 => ([2, 0, 1], part),
        _ => ([0, 2, 1], 1.0 - part),
    };
    let [max, middle, min] = channels.map(|i| rgb[i] as f64);

    let miss = middle - (min + middle_at * (max - min));
    let shift = miss.signum() * (miss.abs() - ROOM).max(0.0);
    // Full or empty channels cannot move further, so the other one makes up for it.
    let (max_shift, min_shift) = if shift > 0.0 && max == 255.0 {
        (0.0, shift / (1.0 - middle_at))
    } else if shift < 0.0 && min == 0.0 {
        (shift / middle_at, 0.0)
    } else {
        (shift, shift)
    };
    if !(max_shift.abs() <= ROOM && min_shift.abs() <= ROOM) {
        return None;
    }
    let (max, min) = (max + max_shift, min + min_shift);
    (max > min).then(|| (hue, (max - min) / max, max / 255.0))
}

/// The HSV (0..1) with exactly this hue and saturation that rounds to `rgb`, if there is one.
pub fn hsv_as_picked(rgb: [u8; 3], hue: f64, saturation: f64) -> Option<(f64, f64, f64)> {
    /// How far a channel can move and still round to the same byte.
    const ROOM: f64 = 0.499_999;

    // Each channel is `value` times its share, so each one narrows down where the value can be.
    let share = |offset: f64| {
        let k = (offset + hue * 6.0).rem_euclid(6.0);
        1.0 - saturation * k.min(4.0 - k).clamp(0.0, 1.0)
    };
    let (mut low, mut high) = (0.0_f64, 1.0_f64);
    for (channel, share) in rgb.into_iter().zip([share(5.0), share(3.0), share(1.0)]) {
        let channel = channel as f64;
        if share > 1e-9 {
            low = low.max((channel - ROOM) / 255.0 / share);
            high = high.min((channel + ROOM) / 255.0 / share);
        } else if channel > 0.0 {
            return None;
        }
    }
    let max = rgb.into_iter().max().unwrap_or(0) as f64 / 255.0;
    (low <= high).then(|| (hue, saturation, max.clamp(low, high)))
}
