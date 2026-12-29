import type { PosterizeSteps, ViewportViewMode } from '../state';
import { type RGB, clamp, clampOklabToSrgbAtL, linearToSrgb, rgbToOklab } from './conversions';

export function quantizeOklabL(L: number, steps: PosterizeSteps): number {
  const clamped = clamp(L, 0, 1);
  const band = Math.min(Math.floor(clamped * steps), steps - 1);
  return (band + 0.5) / steps;
}

export function applyViewMode(rgb: RGB, mode: ViewportViewMode, steps: PosterizeSteps): RGB {
  if (mode === 'color') return { ...rgb };
  const lab = rgbToOklab(rgb);
  if (mode === 'value') {
    const L = clamp(lab.L, 0, 1);
    const v = Math.round(clamp(linearToSrgb(L * L * L) * 255, 0, 255));
    return { r: v, g: v, b: v };
  }
  const quantizedL = quantizeOklabL(lab.L, steps);
  return clampOklabToSrgbAtL(quantizedL, lab.a, lab.b).rgb;
}
