import { describe, expect, it } from 'vitest';
import { rgbToOklab } from '../conversions';
import {
  getOklabLRangeForAB,
  lumaPaletteToPoint,
  oklabToClampedSrgb,
  pointToLumaPalette,
} from '../oklabSlice';

describe('Luma-Based Palette math', () => {
  const size = 122;

  it('computes valid sRGB lightness ranges for achromatic, chromatic, and out-of-gamut (a, b)', () => {
    const gray = getOklabLRangeForAB(0, 0);
    expect(gray).not.toBeNull();
    expect(gray!.minL).toBeLessThan(0.02);
    expect(gray!.maxL).toBeGreaterThan(0.98);

    const warm = getOklabLRangeForAB(0.12, 0.08);
    expect(warm).not.toBeNull();
    expect(warm!.minL).toBeGreaterThan(0.2);
    expect(warm!.maxL).toBeLessThan(0.95);
    expect(warm!.minL).toBeLessThan(warm!.maxL);

    expect(getOklabLRangeForAB(0.5, 0.5)).toBeNull();
  });

  it('clamps out-of-gamut OKLab to valid 0..255 sRGB via oklabToClampedSrgb', () => {
    const rgb = oklabToClampedSrgb({ L: 0.6, a: 0.4, b: -0.4 });
    expect(rgb.r).toBeGreaterThanOrEqual(0);
    expect(rgb.r).toBeLessThanOrEqual(255);
    expect(rgb.g).toBeGreaterThanOrEqual(0);
    expect(rgb.g).toBeLessThanOrEqual(255);
    expect(rgb.b).toBeGreaterThanOrEqual(0);
    expect(rgb.b).toBeLessThanOrEqual(255);
  });

  it('maps all 4 chromatic quadrants accurately in Full Luma Palette mode', () => {
    const tl = pointToLumaPalette(4, 4, size, 0.65, 'full').rgb; // Greenish-yellow (-a, +b)
    const tr = pointToLumaPalette(size - 5, 4, size, 0.65, 'full').rgb; // Red/Orange (+a, +b)
    const bl = pointToLumaPalette(4, size - 5, size, 0.65, 'full').rgb; // Cyan/Blue (-a, -b)
    const br = pointToLumaPalette(size - 5, size - 5, size, 0.65, 'full').rgb; // Magenta (+a, -b)

    expect(tl.g).toBeGreaterThan(tl.r);
    expect(tr.r).toBeGreaterThan(tr.b);
    expect(bl.b).toBeGreaterThan(bl.r);
    expect(br.r).toBeGreaterThan(br.g);
    expect(br.b).toBeGreaterThan(br.g);
  });

  it('round-trips corners, edges, and interior points at constant L in Full mode', () => {
    const L = 0.62;
    const samples: [number, number][] = [
      [3, 3], // near TL corner
      [size - 4, 3], // near TR corner
      [3, size - 4], // near BL corner
      [size - 4, size - 4], // near BR corner
      [size * 0.5, 4], // top edge
      [size - 4, size * 0.5], // right edge
      [size * 0.28, size * 0.72], // interior mid-quadrant
      [size * 0.74, size * 0.31], // interior mid-quadrant
    ];

    for (const [x, y] of samples) {
      const { lab, rgb } = pointToLumaPalette(x, y, size, L, 'full');
      expect(lab.L).toBeCloseTo(L, 4);

      const actualLab = rgbToOklab(rgb);
      expect(Math.abs(actualLab.L - L)).toBeLessThan(0.015);

      const back = lumaPaletteToPoint(actualLab, size, 'full', L);
      expect(Math.abs(back.x - x)).toBeLessThan(3.5);
      expect(Math.abs(back.y - y)).toBeLessThan(3.5);
    }
  });

  it('round-trips in-gamut points in Focused mode and clamps coordinates in lumaPaletteToPoint', () => {
    const x = size * 0.5 + 10;
    const y = size * 0.5 - 6;
    const { lab } = pointToLumaPalette(x, y, size, 0.6, 'focused');
    expect(lab.L).toBeCloseTo(0.6, 4);
    const pt = lumaPaletteToPoint(lab, size, 'focused');
    expect(pt.x).toBeCloseTo(x, 2);
    expect(pt.y).toBeCloseTo(y, 2);

    const clampedPt = lumaPaletteToPoint({ L: 0.6, a: 2.0, b: -2.0 }, size, 'full', 0.6);
    expect(clampedPt.x).toBe(size - 2);
    expect(clampedPt.y).toBe(size - 2);
  });
});
