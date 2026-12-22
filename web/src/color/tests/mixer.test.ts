import { describe, expect, it } from 'vitest';
import { mixCorners } from '../mixer';

const CORNERS = {
  tl: { r: 255, g: 0, b: 10 },
  tr: { r: 0, g: 255, b: 20 },
  bl: { r: 0, g: 0, b: 30 },
  br: { r: 100, g: 101, b: 40 },
};

describe('mixing the corners', () => {
  it('gives each corner its own color', () => {
    expect(mixCorners(CORNERS, 0, 0)).toEqual(CORNERS.tl);
    expect(mixCorners(CORNERS, 1, 0)).toEqual(CORNERS.tr);
    expect(mixCorners(CORNERS, 0, 1)).toEqual(CORNERS.bl);
    expect(mixCorners(CORNERS, 1, 1)).toEqual(CORNERS.br);
  });

  it('blends both ways and rounds once, at the end', () => {
    expect(mixCorners(CORNERS, 0.5, 0)).toEqual({ r: 128, g: 128, b: 15 });
    expect(mixCorners(CORNERS, 0, 0.5)).toEqual({ r: 128, g: 0, b: 20 });
    expect(mixCorners(CORNERS, 0.5, 0.5)).toEqual({ r: 89, g: 89, b: 25 });
  });
});
