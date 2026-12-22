import { describe, expect, it } from 'vitest';
import { type RGB, rgbToOklab } from '../conversions';
import {
  type ScaleKind,
  type ValueMemory,
  editValueScale,
  palettePoint,
  pickOnPalette,
  rampKey,
  resolveValueMemory,
  scaleKindFor,
  scalePosition,
  scaleRamp,
} from '../valueScale';

const VIOLET: RGB = { r: 0x80, g: 0x52, b: 0xcd };
const KINDS: ScaleKind[] = ['chroma', 'palettePoint', 'strongColor'];
const start = () => resolveValueMemory(null, VIOLET, rgbToOklab(VIOLET).L);
/** What the app does after every edit: hand the published color and value back. */
const publish = (m: ValueMemory) => resolveValueMemory(m, { ...m.rgb }, m.L);
const near = (a: RGB, b: RGB) =>
  Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

describe('value scale', () => {
  it('returns to the color after a trip to either end', () => {
    for (const kind of KINDS) {
      const home = scalePosition(start(), kind);
      for (const end of [0, 1]) {
        const away = publish(editValueScale(start(), kind, end));
        const back = publish(editValueScale(away, kind, home));
        expect(near(back.rgb, VIOLET), `${kind} via ${end}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it('reaches pure black and white', () => {
    const gray = resolveValueMemory(null, { r: 128, g: 128, b: 128 }, 0.6);
    const cases: [ValueMemory, ScaleKind][] = [
      [start(), 'chroma'],
      [start(), 'palettePoint'],
      [gray, 'strongColor'],
    ];
    for (const [from, kind] of cases) {
      const black = editValueScale(from, kind, 0);
      const white = editValueScale(from, kind, 1);
      expect(black.rgb, kind).toEqual({ r: 0, g: 0, b: 0 });
      expect(white.rgb, kind).toEqual({ r: 255, g: 255, b: 255 });
      expect([black.L, white.L].map((L) => Math.round(L * 100)), kind).toEqual([0, 100]);
    }
  });

  it('resyncs when another color arrives', () => {
    const dark = publish(editValueScale(start(), 'chroma', 0));
    const gray = resolveValueMemory(dark, { r: 90, g: 90, b: 90 }, 0.46);
    expect(Math.hypot(gray.a, gray.b)).toBeLessThan(1e-3);
    expect(gray.L).toBe(0.46);
  });

  it('keeps color at the ends only in the strong-color kind', () => {
    const spread = ({ r, g, b }: RGB) => Math.max(r, g, b) - Math.min(r, g, b);
    expect(spread(editValueScale(start(), 'chroma', 0).rgb)).toBeLessThan(12);
    expect(spread(editValueScale(start(), 'strongColor', 0).rgb)).toBeGreaterThan(40);
    expect(scaleKindFor('focused', true)).toBe('chroma');
    expect(scaleKindFor('full', true)).toBe('strongColor');
    expect(scaleKindFor('full', false)).toBe('palettePoint');
  });

  it('starts and ends its ramp with the colors the scale gives there', () => {
    for (const kind of KINDS) {
      const ramp = scaleRamp(start(), kind);
      expect(near(ramp[0], editValueScale(start(), kind, 0).rgb)).toBeLessThanOrEqual(6);
      expect(near(ramp[24], editValueScale(start(), kind, 1).rgb)).toBeLessThanOrEqual(12);
    }
  });

  it('reuses the ramp while only the value moves', () => {
    for (const kind of KINDS) {
      const moved = publish(editValueScale(start(), kind, 0.2));
      expect(rampKey(moved, kind)).toBe(rampKey(start(), kind));
    }
  });
});

describe('palette picks', () => {
  it('holds the value and stays where the pointer is', () => {
    for (const mode of ['focused', 'full'] as const) {
      const picked = pickOnPalette(start(), 0.55, 0.45, mode);
      expect(picked.L).toBe(start().L);
      expect(rgbToOklab(picked.rgb).L).toBeCloseTo(start().L, 1);
      const point = palettePoint(picked, mode);
      expect(point.x).toBeCloseTo(0.55, 1);
      expect(point.y).toBeCloseTo(0.45, 1);
    }
  });

  it('keeps the exact Full palette point when the color is near black', () => {
    const dark = publish(editValueScale(start(), 'palettePoint', 0.02));
    const picked = publish(pickOnPalette(dark, 0.9, 0.2, 'full'));
    expect(palettePoint(picked, 'full')).toEqual({ x: expect.closeTo(0.9, 5), y: expect.closeTo(0.2, 5) });
  });
});
