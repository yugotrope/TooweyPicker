import {
  type OKLab,
  type RGB,
  clamp,
  clampOklabToSrgbAtL,
  isLinearRgbInGamut,
  linearToSrgb,
  oklabToLinearRgb,
} from './conversions';

/**
 * Extent of the OKLab a* / b* plane mapped onto the focused gamut viewport.
 * At +/-0.34, the entire sRGB gamut fits comfortably inside at all L values.
 */
const OKLAB_AB_EXTENT = 0.34;

export type LumaPaletteMode = 'focused' | 'full';

export function oklabToClampedSrgb(lab: OKLab): RGB {
  const [lr, lg, lb] = oklabToLinearRgb(lab);
  return {
    r: Math.round(clamp(linearToSrgb(clamp(lr, 0, 1)) * 255, 0, 255)),
    g: Math.round(clamp(linearToSrgb(clamp(lg, 0, 1)) * 255, 0, 255)),
    b: Math.round(clamp(linearToSrgb(clamp(lb, 0, 1)) * 255, 0, 255)),
  };
}

/**
 * Computes the maximum in-gamut sRGB OKLab chroma at perceptual lightness `L`
 * along hue direction `(cosA, sinA)` via 12-iteration binary search.
 */
function maxOklabChromaAtAngle(L: number, cosA: number, sinA: number): number {
  let lo = 0;
  let hi = 0.42;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    const [lr, lg, lb] = oklabToLinearRgb({ L, a: mid * cosA, b: mid * sinA });
    if (isLinearRgbInGamut(lr, lg, lb, 0)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Maps normalized Full-mode square coordinates `nx, ny in [-1, 1]` bijectively
 * onto the exact in-gamut sRGB cross-section at constant perceptual lightness `L`.
 */
export function fullSquarePointToOklab(
  nx: number,
  ny: number,
  L: number
): { lab: OKLab; rgb: RGB } {
  const clampedL = clamp(L, 0.005, 0.995);
  const cx = clamp(nx, -1, 1);
  const cy = clamp(ny, -1, 1);
  const t = Math.max(Math.abs(cx), Math.abs(cy));

  let a = 0;
  let b = 0;
  if (t > 1e-6) {
    const theta = Math.atan2(cy, cx);
    const cosA = Math.cos(theta);
    const sinA = Math.sin(theta);
    const c = t * maxOklabChromaAtAngle(clampedL, cosA, sinA);
    a = c * cosA;
    b = c * sinA;
  }

  const lab: OKLab = { L: clampedL, a, b };
  return { lab, rgb: oklabToClampedSrgb(lab) };
}

/**
 * Finds the exact sRGB in-gamut perceptual lightness interval [minL, maxL]
 * for a given OKLab chromaticity (a, b), or null if (a, b) never enters sRGB.
 */
export function getOklabLRangeForAB(
  a: number,
  b: number
): { minL: number; maxL: number } | null {
  const STEPS = 24;
  let midL: number | null = null;
  for (let i = 0; i <= STEPS; i++) {
    const L = 0.02 + (0.96 * i) / STEPS;
    const [lr, lg, lb] = oklabToLinearRgb({ L, a, b });
    if (isLinearRgbInGamut(lr, lg, lb, 1e-4)) {
      midL = L;
      break;
    }
  }
  if (midL === null) return null;

  let lo = 0;
  let hi = midL;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) * 0.5;
    const [lr, lg, lb] = oklabToLinearRgb({ L: m, a, b });
    if (isLinearRgbInGamut(lr, lg, lb, 1e-4)) {
      hi = m;
    } else {
      lo = m;
    }
  }
  const minL = hi;

  lo = midL;
  hi = 1;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) * 0.5;
    const [lr, lg, lb] = oklabToLinearRgb({ L: m, a, b });
    if (isLinearRgbInGamut(lr, lg, lb, 1e-4)) {
      lo = m;
    } else {
      hi = m;
    }
  }
  const maxL = lo;

  return { minL, maxL };
}

/**
 * Renders the square Luma-Based Palette onto a 2D canvas:
 * -a left (green) -> +a right (red/magenta), +b top (yellow) -> -b bottom (blue).
 */
export function renderLumaPalette(
  ctx: CanvasRenderingContext2D,
  size: number,
  L: number,
  mode: LumaPaletteMode
): void {
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const clampedL = clamp(L, 0.005, 0.995);
  const denom = Math.max(1, size - 1);

  if (mode === 'focused') {
    const neutralGray = Math.round(clamp(linearToSrgb(clampedL ** 3) * 255, 30, 215));
    for (let y = 0; y < size; y++) {
      const ny = 1 - (2 * y) / denom;
      const b = ny * OKLAB_AB_EXTENT;
      for (let x = 0; x < size; x++) {
        const nx = (2 * x) / denom - 1;
        const a = nx * OKLAB_AB_EXTENT;
        const idx = (y * size + x) * 4;
        const [lr, lg, lb] = oklabToLinearRgb({ L: clampedL, a, b });

        if (isLinearRgbInGamut(lr, lg, lb, 0)) {
          data[idx] = Math.round(clamp(linearToSrgb(clamp(lr, 0, 1)) * 255, 0, 255));
          data[idx + 1] = Math.round(clamp(linearToSrgb(clamp(lg, 0, 1)) * 255, 0, 255));
          data[idx + 2] = Math.round(clamp(linearToSrgb(clamp(lb, 0, 1)) * 255, 0, 255));
        } else {
          data[idx] = neutralGray;
          data[idx + 1] = neutralGray;
          data[idx + 2] = neutralGray;
        }
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return;
  }

  // Full mode: precompute 512-entry angular max-chroma LUT for smooth, <1ms full-square rendering
  const LUT_SIZE = 512;
  const TWO_PI = Math.PI * 2;
  const lut = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) {
    const ang = (i / LUT_SIZE) * TWO_PI;
    lut[i] = maxOklabChromaAtAngle(clampedL, Math.cos(ang), Math.sin(ang));
  }

  for (let y = 0; y < size; y++) {
    const ny = 1 - (2 * y) / denom;
    for (let x = 0; x < size; x++) {
      const nx = (2 * x) / denom - 1;
      const idx = (y * size + x) * 4;
      const t = Math.max(Math.abs(nx), Math.abs(ny));

      let a = 0;
      let b = 0;
      if (t > 1e-6) {
        let theta = Math.atan2(ny, nx);
        if (theta < 0) theta += TWO_PI;
        const pos = (theta / TWO_PI) * LUT_SIZE;
        const i0 = Math.floor(pos) & (LUT_SIZE - 1);
        const i1 = (i0 + 1) & (LUT_SIZE - 1);
        const frac = pos - Math.floor(pos);
        const cMax = lut[i0] + (lut[i1] - lut[i0]) * frac;
        const c = t * cMax;
        a = c * Math.cos(theta);
        b = c * Math.sin(theta);
      }

      const [lr, lg, lb] = oklabToLinearRgb({ L: clampedL, a, b });
      data[idx] = Math.round(clamp(linearToSrgb(clamp(lr, 0, 1)) * 255, 0, 255));
      data[idx + 1] = Math.round(clamp(linearToSrgb(clamp(lg, 0, 1)) * 255, 0, 255));
      data[idx + 2] = Math.round(clamp(linearToSrgb(clamp(lb, 0, 1)) * 255, 0, 255));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

export function pointToLumaPalette(
  x: number,
  y: number,
  size: number,
  L: number,
  mode: LumaPaletteMode
): { lab: OKLab; rgb: RGB } {
  const denom = Math.max(1, size - 1);
  const nx = clamp((2 * x) / denom - 1, -1, 1);
  const ny = clamp(1 - (2 * y) / denom, -1, 1);

  if (mode === 'focused') {
    const a = nx * OKLAB_AB_EXTENT;
    const b = ny * OKLAB_AB_EXTENT;
    return clampOklabToSrgbAtL(L, a, b);
  }
  return fullSquarePointToOklab(nx, ny, L);
}

export function lumaPaletteToPoint(
  lab: OKLab,
  size: number,
  mode: LumaPaletteMode,
  lockedL?: number
): { x: number; y: number } {
  const denom = Math.max(1, size - 1);

  if (mode === 'focused') {
    const nx = clamp(lab.a / OKLAB_AB_EXTENT, -1, 1);
    const ny = clamp(lab.b / OKLAB_AB_EXTENT, -1, 1);
    return {
      x: clamp(((nx + 1) * 0.5) * denom, 2, size - 2),
      y: clamp(((1 - ny) * 0.5) * denom, 2, size - 2),
    };
  }

  const useL = clamp(lockedL ?? lab.L, 0.005, 0.995);
  const c = Math.hypot(lab.a, lab.b);
  if (c < 1e-6) {
    return { x: denom * 0.5, y: denom * 0.5 };
  }
  const cosA = lab.a / c;
  const sinA = lab.b / c;
  const cMax = maxOklabChromaAtAngle(useL, cosA, sinA);
  const t = cMax > 1e-6 ? clamp(c / cMax, 0, 1) : 0;
  const maxAxis = Math.max(Math.abs(cosA), Math.abs(sinA));
  const nx = (cosA / maxAxis) * t;
  const ny = (sinA / maxAxis) * t;

  return {
    x: clamp(((nx + 1) * 0.5) * denom, 2, size - 2),
    y: clamp(((1 - ny) * 0.5) * denom, 2, size - 2),
  };
}
