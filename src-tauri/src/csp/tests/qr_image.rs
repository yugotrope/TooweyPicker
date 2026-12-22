use image::{GrayImage, Luma};

// QR version 4 with the lowest error correction: one block, so nothing is interleaved.
const SIZE: usize = 33;
const DATA_BYTES: usize = 80;
const CHECK_BYTES: usize = 20;
const LONGEST_TEXT: usize = DATA_BYTES - 2;
/// "Lowest error correction, mask 0", with its own check bits.
const FORMAT: u32 = 0b111_0111_1100_0100;

/// Draws a QR code on white, with `scale` pixels per module.
pub fn qr_image(text: &str, scale: u32) -> GrayImage {
    let modules = modules(text);
    let side = (SIZE as u32 + 8) * scale;
    GrayImage::from_fn(side, side, |x, y| {
        let module = |at: u32| (at / scale).checked_sub(4).map(|m| m as usize);
        let dark = module(y)
            .zip(module(x))
            .and_then(|(row, column)| modules.get(row)?.get(column).copied())
            .unwrap_or(false);
        Luma([if dark { 0 } else { 255 }])
    })
}

fn modules(text: &str) -> [[bool; SIZE]; SIZE] {
    let mut dark = [[false; SIZE]; SIZE];
    let mut reserved = [[false; SIZE]; SIZE];
    let mut fix = |row: usize, column: usize, value: bool| {
        dark[row][column] = value;
        reserved[row][column] = true;
    };

    let end = SIZE - 8;
    for (row, column) in (0..8).flat_map(|a| (0..8).map(move |b| (a, b))) {
        fix(row, column, false);
        fix(row, end + column, false);
        fix(end + row, column, false);
    }
    for (row, column) in (0..7_usize).flat_map(|a| (0..7_usize).map(move |b| (a, b))) {
        let dark = row.abs_diff(3).max(column.abs_diff(3)) != 2;
        fix(row, column, dark);
        fix(row, end + 1 + column, dark);
        fix(end + 1 + row, column, dark);
    }
    for at in 8..end {
        fix(6, at, at % 2 == 0);
        fix(at, 6, at % 2 == 0);
    }
    for (row, column) in (0..5_usize).flat_map(|a| (0..5_usize).map(move |b| (a, b))) {
        fix(24 + row, 24 + column, row.abs_diff(2).max(column.abs_diff(2)) != 1);
    }
    for bit in 0..15 {
        let value = FORMAT >> bit & 1 == 1;
        let (row, column) = match bit {
            0..=5 => (bit, 8),
            6 => (7, 8),
            7 => (8, 8),
            8 => (8, 7),
            _ => (8, 14 - bit),
        };
        fix(row, column, value);
        let (row, column) = if bit < 8 { (8, SIZE - 1 - bit) } else { (SIZE - 15 + bit, 8) };
        fix(row, column, value);
    }
    fix(end, 8, true);

    let bytes = codewords(text);
    let mut bits = bytes.iter().flat_map(|byte| (0..8).rev().map(move |bit| byte >> bit & 1 == 1));
    // Pairs of columns from the right, up and down in turns, without the timing column.
    let pairs = (0..SIZE).rev().filter(|column| *column != 6).collect::<Vec<_>>();
    for (turn, pair) in pairs.chunks(2).enumerate() {
        for step in 0..SIZE {
            let row = if turn % 2 == 0 { SIZE - 1 - step } else { step };
            for &column in pair {
                if !reserved[row][column] {
                    let masked = (row + column) % 2 == 0;
                    dark[row][column] = bits.next().unwrap_or(false) ^ masked;
                }
            }
        }
    }
    dark
}

fn codewords(text: &str) -> Vec<u8> {
    assert!(text.len() <= LONGEST_TEXT, "the text is too long for this size");
    // Everything is shifted by four bits, because the first field says "bytes" in only four.
    let length = text.len() as u8;
    let mut bytes = vec![0x40 | length >> 4];
    let mut carry = length << 4;
    for byte in text.bytes() {
        bytes.push(carry | byte >> 4);
        carry = byte << 4;
    }
    bytes.push(carry);
    bytes.extend([0xEC, 0x11].into_iter().cycle().take(DATA_BYTES - bytes.len()));
    bytes.extend(check_bytes(&bytes));
    bytes
}

/// Reed-Solomon: the remainder after dividing by (x - 2^0)(x - 2^1)...
fn check_bytes(data: &[u8]) -> Vec<u8> {
    let mut divisor = vec![1];
    let mut root = 1;
    for _ in 0..CHECK_BYTES {
        divisor.push(0);
        for i in (1..divisor.len()).rev() {
            divisor[i] ^= times(divisor[i - 1], root);
        }
        root = times(root, 2);
    }
    let mut rest = data.to_vec();
    rest.resize(data.len() + CHECK_BYTES, 0);
    for i in 0..data.len() {
        let factor = rest[i];
        for (j, d) in divisor.iter().enumerate() {
            rest[i + j] ^= times(*d, factor);
        }
    }
    rest.split_off(data.len())
}

fn times(a: u8, b: u8) -> u8 {
    let (mut a, mut b, mut product) = (a, b, 0);
    while b > 0 {
        if b & 1 == 1 {
            product ^= a;
        }
        a = a << 1 ^ if a & 0x80 != 0 { 0x1D } else { 0 };
        b >>= 1;
    }
    product
}
