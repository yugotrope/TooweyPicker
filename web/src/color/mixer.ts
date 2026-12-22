import type { RGB } from './conversions';

export interface MixerCorners {
  tl: RGB;
  tr: RGB;
  bl: RGB;
  br: RGB;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The mix of the four corners at `u`, `v` (0..1), counted from the top left. */
export function mixCorners({ tl, tr, bl, br }: MixerCorners, u: number, v: number): RGB {
  const mix = (c: keyof RGB) =>
    Math.round(lerp(lerp(tl[c], tr[c], u), lerp(bl[c], br[c], u), v));
  return { r: mix('r'), g: mix('g'), b: mix('b') };
}
