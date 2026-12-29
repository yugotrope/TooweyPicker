import { describe, expect, it } from 'vitest';
import { type RGB, rgbToOklab } from '../conversions';
import { applyViewMode, quantizeOklabL } from '../viewMode';

const EDGE_COLORS: RGB[] = [
  { r: 0, g: 0, b: 0 },
  { r: 1, g: 1, b: 1 },
  { r: 255, g: 255, b: 255 },
  { r: 255, g: 0, b: 0 },
  { r: 0, g: 255, b: 0 },
  { r: 0, g: 0, b: 255 },
  { r: 255, g: 255, b: 0 },
  { r: 0, g: 255, b: 255 },
  { r: 255, g: 0, b: 255 },
  { r: 128, g: 82, b: 205 },
];

describe('applyViewMode', () => {
  it('returns an equal copy in color mode', () => {
    for (const c of EDGE_COLORS) {
      const out = applyViewMode(c, 'color', 4);
      expect(out).toEqual(c);
      expect(out).not.toBe(c);
    }
  });

  it('produces zero-chroma neutral gray with monotonic OKLab lightness in value mode', () => {
    let prev = -1;
    for (let i = 0; i <= 255; i += 5) {
      const out = applyViewMode({ r: i, g: i, b: i }, 'value', 4);
      expect(out.r).toBe(out.g);
      expect(out.g).toBe(out.b);
      expect(out.r).toBeGreaterThanOrEqual(prev);
      prev = out.r;
    }

    for (const c of EDGE_COLORS) {
      const out = applyViewMode(c, 'value', 4);
      expect(out.r).toBe(out.g);
      expect(out.g).toBe(out.b);
      expect(Number.isFinite(out.r)).toBe(true);
      expect(rgbToOklab(out).L).toBeCloseTo(rgbToOklab(c).L, 2);
    }

    // Yellow has higher perceptual OKLab lightness than pure blue.
    const blue = applyViewMode({ r: 0, g: 0, b: 255 }, 'value', 4);
    const yellow = applyViewMode({ r: 255, g: 255, b: 0 }, 'value', 4);
    expect(yellow.r).toBeGreaterThan(blue.r);
  });

  it.each([3, 4, 5] as const)(
    'quantizes OKLab lightness into at most %i distinct levels in posterize mode',
    (steps) => {
      const quantizedLevels = new Set<number>();
      const grayOutputs = new Set<number>();
      for (let i = 0; i <= 255; i++) {
        const gray: RGB = { r: i, g: i, b: i };
        quantizedLevels.add(quantizeOklabL(rgbToOklab(gray).L, steps));
        const out = applyViewMode(gray, 'posterize', steps);
        expect(out.r).toBe(out.g);
        expect(out.g).toBe(out.b);
        grayOutputs.add(out.r);
      }
      expect(quantizedLevels.size).toBe(steps);
      expect(grayOutputs.size).toBeLessThanOrEqual(steps);
    }
  );

  it('produces valid finite in-gamut RGB with no NaN on black, white, and saturated colors', () => {
    for (const steps of [3, 4, 5] as const) {
      for (const c of EDGE_COLORS) {
        const out = applyViewMode(c, 'posterize', steps);
        for (const ch of [out.r, out.g, out.b]) {
          expect(Number.isFinite(ch)).toBe(true);
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(255);
        }
      }
    }

    // Saturated color keeps its chromatic character instead of collapsing to gray.
    const posterizedRed = applyViewMode({ r: 220, g: 40, b: 30 }, 'posterize', 4);
    expect(posterizedRed.r).toBeGreaterThan(posterizedRed.g);
    expect(posterizedRed.r).toBeGreaterThan(posterizedRed.b);
  });
});
