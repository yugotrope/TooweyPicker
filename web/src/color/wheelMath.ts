import { type RGB, clamp, hsvToRgb, rgbToHsv } from './conversions';

/**
 * Clip Studio Paint Color Wheel places H = 0deg (Red) at 10 o'clock (-150deg
 * in standard canvas radians, where 0deg is 3 o'clock and positive angles go clockwise).
 */
export const CSP_HUE_OFFSET_DEG = -150;

interface SquareRect {
  x: number;
  y: number;
  size: number;
}

export function hueToRingAngleRad(hueDeg: number): number {
  return ((hueDeg + CSP_HUE_OFFSET_DEG) * Math.PI) / 180;
}

export function ringAngleRadToHue(angleRad: number): number {
  const deg = (angleRad * 180) / Math.PI - CSP_HUE_OFFSET_DEG;
  return ((deg % 360) + 360) % 360;
}

export function getSvSquareRect(cx: number, cy: number, innerR: number): SquareRect {
  const halfSide = Math.max(1, (innerR - 3) * Math.SQRT1_2);
  return {
    x: cx - halfSide,
    y: cy - halfSide,
    size: halfSide * 2,
  };
}

export function svToSquarePoint(
  s: number,
  v: number,
  rect: SquareRect
): { x: number; y: number } {
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;
  return {
    x: rect.x + sn * rect.size,
    y: rect.y + (1 - vn) * rect.size,
  };
}

export function squarePointToSv(
  x: number,
  y: number,
  rect: SquareRect
): { s: number; v: number } {
  const size = Math.max(1e-6, rect.size);
  const s = clamp(((x - rect.x) / size) * 100, 0, 100);
  const v = clamp((1 - (y - rect.y) / size) * 100, 0, 100);
  return { s, v };
}

/**
 * Prevents 8-bit RGB quantization from wiggling the hue wheel when dragging
 * dark or low-saturation colors at a fixed hue.
 */
export function resolveStableHue(rgb: RGB, hueCache: number): number {
  const hsv = rgbToHsv(rgb);
  if (hsv.s <= 0.5) return hueCache;
  const probe = hsvToRgb({ h: hueCache, s: hsv.s, v: hsv.v });
  if (
    Math.abs(probe.r - rgb.r) <= 1 &&
    Math.abs(probe.g - rgb.g) <= 1 &&
    Math.abs(probe.b - rgb.b) <= 1
  ) {
    return hueCache;
  }
  return hsv.h;
}
