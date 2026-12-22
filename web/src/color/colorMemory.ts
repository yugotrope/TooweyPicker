import {
  type HSL,
  type RGB,
  clamp,
  hslToRgb,
  projectToOklabL,
  rgbToCss,
  rgbToHsl,
  rgbToHsv,
} from './conversions';
import { resolveStableHue } from './wheelMath';

export type SliderChannel = 'h' | 's' | 'l' | 'r' | 'g' | 'b';

/**
 * The unquantized HSL the user dialled in and the 8-bit color it produced. HSL re-derived from
 * that color loses saturation and hue near black and white, so `hsl` wins while `rgb` is current.
 */
export interface HslMemory {
  hsl: HSL;
  rgb: RGB;
  /** Hue published alongside `rgb`; differs from `hsl.h` when Value Lock projected the color. */
  hue: number;
}

export function sameRgb(a: RGB, b: RGB): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b;
}

export function resolveHslMemory(
  memory: HslMemory | null,
  rgb: RGB,
  hueCache: number
): HslMemory {
  if (memory && sameRgb(memory.rgb, rgb)) {
    if (memory.hue === hueCache) return memory;
    return {
      hsl: { ...memory.hsl, h: resolveStableHue(rgb, hueCache) },
      rgb: memory.rgb,
      hue: hueCache,
    };
  }
  const { s, l } = rgbToHsl(rgb);
  return { hsl: { h: resolveStableHue(rgb, hueCache), s, l }, rgb: { ...rgb }, hue: hueCache };
}

/** Owned by the window, like `WheelMemory`. Every slider group shares it. */
export interface SliderMemory {
  current: HslMemory;
}

export function createSliderMemory(): SliderMemory {
  return { current: resolveHslMemory(null, { r: 128, g: 82, b: 205 }, 262) };
}

/**
 * Moves one slider to `t` (0..1). With `lockedL` set, H and S edits land on that OKLab lightness.
 */
export function editSliderChannel(
  memory: HslMemory,
  channel: SliderChannel,
  t: number,
  lockedL: number | null
): HslMemory {
  const tn = clamp(t, 0, 1);

  if (channel === 'r' || channel === 'g' || channel === 'b') {
    const rgb = { ...memory.rgb, [channel]: Math.round(tn * 255) };
    const next = resolveHslMemory(null, rgb, memory.hsl.h);
    return { ...next, hue: next.hsl.h };
  }

  const hsl = { ...memory.hsl, [channel]: tn * (channel === 'h' ? 360 : 100) };
  const rgb = hslToRgb(hsl);
  if (lockedL === null || channel === 'l') {
    return { hsl, rgb, hue: hsl.h };
  }
  const projected = projectToOklabL(rgb, lockedL);
  return { hsl, rgb: projected, hue: resolveStableHue(projected, hsl.h) };
}

/** HSL for the slider thumbs: a projected color shows its real lightness, not the dialled one. */
export function displayedHsl({ hsl, rgb }: HslMemory): HSL {
  return sameRgb(hslToRgb(hsl), rgb) ? hsl : { ...hsl, l: rgbToHsl(rgb).l };
}

export function channelValue(memory: HslMemory, channel: SliderChannel): number {
  if (channel === 'h' || channel === 's' || channel === 'l') return displayedHsl(memory)[channel];
  return memory.rgb[channel];
}

/** What a slider's track shows: the color at each place along it. */
export function channelGradient(memory: HslMemory, channel: SliderChannel): string {
  const hsl = displayedHsl(memory);
  const at = (t: number): RGB => {
    if (channel === 'h') return hslToRgb({ ...hsl, h: t * 360 });
    if (channel === 's') return hslToRgb({ ...hsl, s: t * 100 });
    if (channel === 'l') return hslToRgb({ ...hsl, l: t * 100 });
    return { ...memory.rgb, [channel]: Math.round(t * 255) };
  };
  // Hue and lightness bend, saturation and RGB channels are straight.
  const stops = { h: 6, s: 1, l: 2, r: 1, g: 1, b: 1 }[channel];
  const colors = Array.from({ length: stops + 1 }, (_, i) => rgbToCss(at(i / stops)));
  return `linear-gradient(to right, ${colors.join(', ')})`;
}

export function editUpdatesLockedL(source: SliderChannel): boolean {
  return source !== 'h' && source !== 's';
}

interface SvMemory {
  s: number;
  v: number;
  rgb: RGB;
}

/** Owned by the window, so it outlives a wheel that is removed and created again. */
export interface WheelMemory {
  sv: SvMemory | null;
}

/** HSV saturation of `rgb`, or the remembered one for black and for the color it belongs to. */
export function resolveSaturation(rgb: RGB, previous: RGB, saturationCache: number): number {
  const { s, v } = rgbToHsv(rgb);
  return v === 0 || sameRgb(rgb, previous) ? saturationCache : s;
}

/** Keeps the wheel's value while `rgb` is still the color it produced. */
export function resolveSvMemory(memory: SvMemory | null, rgb: RGB, saturation: number): SvMemory {
  if (memory && sameRgb(memory.rgb, rgb) && memory.s === saturation) return memory;
  return { s: saturation, v: rgbToHsv(rgb).v, rgb: { ...rgb } };
}
