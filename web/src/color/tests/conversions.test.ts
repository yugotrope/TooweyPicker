import { describe, expect, it } from 'vitest';
import {
  type RGB,
  clampOklabToSrgbAtL,
  hexToRgb,
  hslToRgb,
  hsvToRgb,
  isLinearRgbInGamut,
  oklabToLinearRgb,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
  rgbToOklab,
  rgbToYcbcr,
  ycbcrToClampedRgb,
} from '../conversions';

const SAMPLES: RGB[] = [
  { r: 0, g: 0, b: 0 },
  { r: 255, g: 255, b: 255 },
  { r: 128, g: 128, b: 128 },
  { r: 255, g: 0, b: 0 },
  { r: 0, g: 255, b: 0 },
  { r: 0, g: 0, b: 255 },
  { r: 128, g: 82, b: 205 },
  { r: 222, g: 166, b: 142 },
  { r: 58, g: 148, b: 210 },
];

describe('color conversions', () => {
  it('round-trips RGB <-> Hex including 3-digit shorthand', () => {
    for (const c of SAMPLES) {
      const hex = rgbToHex(c);
      expect(hexToRgb(hex)).toEqual(c);
    }
    expect(hexToRgb('#f0a')).toEqual({ r: 255, g: 0, b: 170 });
    expect(hexToRgb('invalid')).toBeNull();
  });

  it('round-trips RGB <-> HSL within 1 channel unit', () => {
    for (const c of SAMPLES) {
      const rt = hslToRgb(rgbToHsl(c));
      expect(Math.abs(rt.r - c.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(rt.g - c.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(rt.b - c.b)).toBeLessThanOrEqual(1);
    }
  });

  it('round-trips RGB <-> HSV within 1 channel unit', () => {
    for (const c of SAMPLES) {
      const rt = hsvToRgb(rgbToHsv(c));
      expect(Math.abs(rt.r - c.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(rt.g - c.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(rt.b - c.b)).toBeLessThanOrEqual(1);
    }
  });

  it('handles grayscale inputs with zero saturation', () => {
    for (const v of [0, 64, 128, 255]) {
      const hsl = rgbToHsl({ r: v, g: v, b: v });
      const hsv = rgbToHsv({ r: v, g: v, b: v });
      expect(hsl.s).toBe(0);
      expect(hsv.s).toBe(0);
    }
  });

  it('clamps out-of-gamut OKLab points to sRGB at constant lightness L', () => {
    for (const L of [0.25, 0.55, 0.85]) {
      for (const [a, b] of [
        [0.4, 0.0],
        [-0.4, 0.3],
        [0.2, -0.4],
        [-0.35, -0.35],
      ]) {
        const { lab, rgb } = clampOklabToSrgbAtL(L, a, b);
        expect(lab.L).toBeCloseTo(L, 5);
        const [lr, lg, lb] = oklabToLinearRgb(lab);
        expect(isLinearRgbInGamut(lr, lg, lb, 1e-3)).toBe(true);
        const back = rgbToOklab(rgb);
        expect(Math.abs(back.L - L)).toBeLessThan(0.02);
      }
    }
  });

  it('round-trips BT.601 YCbCr and keeps vivid chromatic ends when sliding Y', () => {
    for (const c of SAMPLES) {
      const rt = ycbcrToClampedRgb(rgbToYcbcr(c));
      expect(Math.abs(rt.r - c.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(rt.g - c.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(rt.b - c.b)).toBeLessThanOrEqual(1);
    }

    const cyan = rgbToYcbcr({ r: 0, g: 212, b: 255 });
    const darkEnd = ycbcrToClampedRgb({ y: 0, cb: cyan.cb, cr: cyan.cr });
    expect(darkEnd.r).toBe(0);
    expect(darkEnd.b).toBeGreaterThan(80);

    const lightEnd = ycbcrToClampedRgb({ y: 1, cb: cyan.cb, cr: cyan.cr });
    expect(lightEnd.g).toBe(255);
    expect(lightEnd.b).toBe(255);
    expect(lightEnd.r).toBeLessThan(180);

    const gray = rgbToYcbcr({ r: 128, g: 128, b: 128 });
    expect(ycbcrToClampedRgb({ y: 0, cb: gray.cb, cr: gray.cr })).toEqual({ r: 0, g: 0, b: 0 });
    expect(ycbcrToClampedRgb({ y: 1, cb: gray.cb, cr: gray.cr })).toEqual({
      r: 255,
      g: 255,
      b: 255,
    });
  });
});
