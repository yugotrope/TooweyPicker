import { describe, expect, it } from 'vitest';
import { hsvToRgb } from '../conversions';
import {
  CSP_HUE_OFFSET_DEG,
  getSvSquareRect,
  hueToRingAngleRad,
  resolveStableHue,
  ringAngleRadToHue,
  squarePointToSv,
  svToSquarePoint,
} from '../wheelMath';

const degToRad = (d: number) => (d * Math.PI) / 180;

describe('CSP hue ring orientation math', () => {
  it('maps cardinal hues to exact Clip Studio Paint clock positions (clockwise)', () => {
    expect(CSP_HUE_OFFSET_DEG).toBe(-150);

    const cardinals: [number, number][] = [
      [0, -150], // Red at 10 o'clock
      [45, -105], // 11:30
      [60, -90], // Yellow at 12 o'clock
      [120, -30], // Green at 2 o'clock
      [180, 30], // Cyan at 4 o'clock
      [240, 90], // Blue at 6 o'clock
      [300, 150], // Magenta at 8 o'clock
    ];

    for (const [hue, expectedDeg] of cardinals) {
      expect(hueToRingAngleRad(hue)).toBeCloseTo(degToRad(expectedDeg), 6);
      expect(ringAngleRadToHue(degToRad(expectedDeg))).toBeCloseTo(hue, 6);
    }
  });

  it('round-trips arbitrary hues through angle conversion normalized to [0, 360)', () => {
    for (let h = 0; h < 360; h += 7.5) {
      const rt = ringAngleRadToHue(hueToRingAngleRad(h));
      expect(rt).toBeGreaterThanOrEqual(0);
      expect(rt).toBeLessThan(360);
      expect(rt).toBeCloseTo(h, 6);
    }
    expect(ringAngleRadToHue(degToRad(180))).toBeCloseTo(330, 6);
    expect(ringAngleRadToHue(degToRad(-180))).toBeCloseTo(330, 6);
  });
});

describe('SV square geometry and coordinate mapping', () => {
  const rect = getSvSquareRect(72, 72, 53);

  it('inscribes a centered square inside the inner ring', () => {
    const expectedHalf = (53 - 3) * Math.SQRT1_2;
    expect(rect.size).toBeCloseTo(expectedHalf * 2, 5);
    expect(rect.x + rect.size * 0.5).toBeCloseTo(72, 5);
    expect(rect.y + rect.size * 0.5).toBeCloseTo(72, 5);
  });

  it('maps corners and center accurately (TL=white, TR=hue, BL/BR=black)', () => {
    expect(svToSquarePoint(0, 100, rect)).toEqual({ x: rect.x, y: rect.y });
    expect(svToSquarePoint(100, 100, rect)).toEqual({ x: rect.x + rect.size, y: rect.y });
    expect(svToSquarePoint(0, 0, rect)).toEqual({ x: rect.x, y: rect.y + rect.size });
    expect(svToSquarePoint(100, 0, rect)).toEqual({
      x: rect.x + rect.size,
      y: rect.y + rect.size,
    });

    const center = svToSquarePoint(50, 50, rect);
    expect(center.x).toBeCloseTo(72, 5);
    expect(center.y).toBeCloseTo(72, 5);

    const back = squarePointToSv(center.x, center.y, rect);
    expect(back.s).toBeCloseTo(50, 5);
    expect(back.v).toBeCloseTo(50, 5);
  });

  it('clamps out-of-bounds pointer coordinates to [0, 100]', () => {
    expect(squarePointToSv(rect.x - 50, rect.y - 50, rect)).toEqual({ s: 0, v: 100 });
    expect(squarePointToSv(rect.x + rect.size + 50, rect.y + rect.size + 50, rect)).toEqual({
      s: 100,
      v: 0,
    });
  });
});

describe('resolveStableHue', () => {
  it('preserves hueCache across dark and low-saturation 8-bit quantized colors', () => {
    const fixedHue = 213.7;
    for (const v of [4, 8, 15, 30, 60, 95]) {
      for (const s of [2, 6, 12, 25, 50]) {
        const quantized = hsvToRgb({ h: fixedHue, s, v });
        expect(resolveStableHue(quantized, fixedHue)).toBe(fixedHue);
      }
    }
  });

  it('snaps immediately when a genuinely different hue arrives', () => {
    const brightGreen = { r: 20, g: 220, b: 40 };
    const resolved = resolveStableHue(brightGreen, 0);
    expect(resolved).toBeGreaterThan(110);
    expect(resolved).toBeLessThan(140);
  });
});
