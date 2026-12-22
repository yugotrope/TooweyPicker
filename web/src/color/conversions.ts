export interface RGB {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
}

export interface HSL {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

interface HSV {
  h: number; // 0..360
  s: number; // 0..100
  v: number; // 0..100
}

export interface OKLab {
  L: number; // 0..1
  a: number; // ~ -0.4..0.4
  b: number; // ~ -0.4..0.4
}

export interface YCbCr {
  y: number;  // 0..1
  cb: number; // -0.5..0.5
  cr: number; // -0.5..0.5
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function rgbToHex({ r, g, b }: RGB): string {
  const to2 = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

export function hexToRgb(hex: string): RGB | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  return null;
}

export function rgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (d > 1e-6) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
        break;
      case gn:
        h = ((bn - rn) / d + 2) * 60;
        break;
      default:
        h = ((rn - gn) / d + 4) * 60;
        break;
    }
  }
  return { h: (h + 360) % 360, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;

  let r1 = 0, g1 = 0, b1 = 0;
  if (hn < 60) [r1, g1, b1] = [c, x, 0];
  else if (hn < 120) [r1, g1, b1] = [x, c, 0];
  else if (hn < 180) [r1, g1, b1] = [0, c, x];
  else if (hn < 240) [r1, g1, b1] = [0, x, c];
  else if (hn < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return {
    r: Math.round(clamp((r1 + m) * 255, 0, 255)),
    g: Math.round(clamp((g1 + m) * 255, 0, 255)),
    b: Math.round(clamp((b1 + m) * 255, 0, 255)),
  };
}

export function rgbToHsv({ r, g, b }: RGB): HSV {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 1e-6) {
    if (max === rn) h = (((gn - bn) / d) % 6) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  const s = max <= 1e-6 ? 0 : d / max;
  return { h: (h + 360) % 360, s: s * 100, v: max * 100 };
}

export function hsvToRgb({ h, s, v }: HSV): RGB {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;

  let r1 = 0, g1 = 0, b1 = 0;
  if (hn < 60) [r1, g1, b1] = [c, x, 0];
  else if (hn < 120) [r1, g1, b1] = [x, c, 0];
  else if (hn < 180) [r1, g1, b1] = [0, c, x];
  else if (hn < 240) [r1, g1, b1] = [0, x, c];
  else if (hn < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return {
    r: Math.round(clamp((r1 + m) * 255, 0, 255)),
    g: Math.round(clamp((g1 + m) * 255, 0, 255)),
    b: Math.round(clamp((b1 + m) * 255, 0, 255)),
  };
}

// --- sRGB <-> Linear <-> OKLab (Björn Ottosson) ---

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

export function rgbToOklab({ r, g, b }: RGB): OKLab {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return {
    L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  };
}

export function oklabToLinearRgb({ L, a, b }: OKLab): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

export function isLinearRgbInGamut(lr: number, lg: number, lb: number, eps = 1e-4): boolean {
  return (
    lr >= -eps && lr <= 1 + eps &&
    lg >= -eps && lg <= 1 + eps &&
    lb >= -eps && lb <= 1 + eps
  );
}

function oklabToRgbIfInGamut(lab: OKLab): RGB | null {
  const [lr, lg, lb] = oklabToLinearRgb(lab);
  if (!isLinearRgbInGamut(lr, lg, lb)) return null;
  return {
    r: Math.round(clamp(linearToSrgb(clamp(lr, 0, 1)) * 255, 0, 255)),
    g: Math.round(clamp(linearToSrgb(clamp(lg, 0, 1)) * 255, 0, 255)),
    b: Math.round(clamp(linearToSrgb(clamp(lb, 0, 1)) * 255, 0, 255)),
  };
}

/**
 * Projects an out-of-gamut OKLab (L, a, b) inward toward the achromatic axis (a=0, b=0)
 * at the exact same perceptual lightness L via binary search.
 */
export function clampOklabToSrgbAtL(L: number, a: number, b: number): { lab: OKLab; rgb: RGB } {
  const clampedL = clamp(L, 0.001, 0.999);
  const direct = oklabToRgbIfInGamut({ L: clampedL, a, b });
  if (direct) return { lab: { L: clampedL, a, b }, rgb: direct };

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5;
    const [lr, lg, lb] = oklabToLinearRgb({ L: clampedL, a: a * mid, b: b * mid });
    if (isLinearRgbInGamut(lr, lg, lb, 0)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const finalLab = { L: clampedL, a: a * lo, b: b * lo };
  const [lr, lg, lb] = oklabToLinearRgb(finalLab);
  return {
    lab: finalLab,
    rgb: {
      r: Math.round(clamp(linearToSrgb(clamp(lr, 0, 1)) * 255, 0, 255)),
      g: Math.round(clamp(linearToSrgb(clamp(lg, 0, 1)) * 255, 0, 255)),
      b: Math.round(clamp(linearToSrgb(clamp(lb, 0, 1)) * 255, 0, 255)),
    },
  };
}

/** Moves a color to OKLab lightness `L`, reducing chroma only as far as sRGB requires. */
export function projectToOklabL(rgb: RGB, L: number): RGB {
  const { a, b } = rgbToOklab(rgb);
  return clampOklabToSrgbAtL(L, a, b).rgb;
}

export function rgbToCss({ r, g, b }: RGB): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

export function rgbToNormalized({ r, g, b }: RGB): [number, number, number] {
  return [r / 255, g / 255, b / 255];
}

// --- BT.601 YCbCr (TourBox-style fixed-chromaticity luminance) ---

export function rgbToYcbcr({ r, g, b }: RGB): YCbCr {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const y = 0.299 * rn + 0.587 * gn + 0.114 * bn;
  const cb = (bn - y) / 1.772;
  const cr = (rn - y) / 1.402;
  return { y, cb, cr };
}

export function ycbcrToClampedRgb({ y, cb, cr }: YCbCr): RGB {
  const yc = clamp(y, 0, 1);
  const r = clamp(yc + 1.402 * cr, 0, 1);
  const g = clamp(yc - 0.344136 * cb - 0.714136 * cr, 0, 1);
  const b = clamp(yc + 1.772 * cb, 0, 1);
  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255),
  };
}
