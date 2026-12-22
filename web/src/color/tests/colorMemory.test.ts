import { describe, expect, it } from 'vitest';
import {
  type HslMemory,
  channelGradient,
  channelValue,
  displayedHsl,
  editSliderChannel,
  editUpdatesLockedL,
  resolveHslMemory,
  resolveSaturation,
  resolveSvMemory,
} from '../colorMemory';
import {
  type RGB,
  hexToRgb,
  hslToRgb,
  projectToOklabL,
  rgbToCss,
  rgbToHsl,
  rgbToOklab,
} from '../conversions';

const VIOLET: RGB = { r: 0x80, g: 0x52, b: 0xcd };
const BLACK: RGB = { r: 0, g: 0, b: 0 };

function start(rgb: RGB = VIOLET, hue = rgbToHsl(rgb).h): HslMemory {
  return resolveHslMemory(null, rgb, hue);
}

/** What the app does after every edit: hand the published color and hue back to the widget. */
function roundTrip(m: HslMemory): HslMemory {
  return resolveHslMemory(m, { ...m.rgb }, m.hue);
}

describe('slider HSL memory', () => {
  it('restores the color after dragging L through black, white, or near-black', () => {
    const l = start().hsl.l / 100;
    for (const via of [0, 0.05, 1]) {
      const away = roundTrip(editSliderChannel(start(), 'l', via, null));
      const back = roundTrip(editSliderChannel(away, 'l', l, null));
      expect(back.rgb).toEqual(VIOLET);
    }
  });

  it('keeps hue and saturation steady across many small L steps', () => {
    let m = start();
    const { h, s } = m.hsl;
    for (let i = 100; i >= 0; i--) m = roundTrip(editSliderChannel(m, 'l', i / 100, null));
    expect(m.hsl.h).toBe(h);
    expect(m.hsl.s).toBe(s);
  });

  it('does not drift across H and S round trips', () => {
    const { h, s } = start().hsl;
    let m = roundTrip(editSliderChannel(start(), 'h', 0.1, null));
    m = roundTrip(editSliderChannel(m, 'h', h / 360, null));
    expect(m.rgb).toEqual(VIOLET);

    m = roundTrip(editSliderChannel(m, 's', 0, null));
    expect(m.rgb.r).toBe(m.rgb.g);
    m = roundTrip(editSliderChannel(m, 's', s / 100, null));
    expect(m.rgb).toEqual(VIOLET);
  });

  it('leaves the hue thumb at 360 when dragged to the far right', () => {
    const m = roundTrip(editSliderChannel(start(), 'h', 1, null));
    expect(displayedHsl(m).h).toBe(360);
    expect(roundTrip(editSliderChannel(m, 'l', 0.3, null)).hsl.h).toBe(360);
  });

  it('resyncs from RGB on an external color change', () => {
    const black = editSliderChannel(start(), 'l', 0, null);
    const other = resolveHslMemory(black, { r: 200, g: 200, b: 200 }, 30);
    expect(other.hsl.s).toBe(0);
    expect(other.hsl.h).toBe(30);
    expect(resolveHslMemory(other, BLACK, 30).hsl.s).toBe(0);
  });

  it('follows a hue changed elsewhere while the color itself stays black', () => {
    const black = editSliderChannel(start(), 'l', 0, null);
    const m = resolveHslMemory(black, BLACK, 120);
    expect(m.hsl.h).toBe(120);
    expect(m.hsl.s).toBeCloseTo(start().hsl.s, 6);
  });

  it('edits single RGB channels and keeps the hue for grays', () => {
    const m = editSliderChannel(start(), 'r', 1, null);
    expect(m.rgb).toEqual({ ...VIOLET, r: 255 });
    const gray = editSliderChannel(start({ r: 10, g: 20, b: 20 }, 180), 'r', 20 / 255, null);
    expect(gray.rgb).toEqual({ r: 20, g: 20, b: 20 });
    expect(gray.hue).toBe(180);
  });
});

describe('Value Lock slider edits', () => {
  const lockedL = rgbToOklab(VIOLET).L;

  it('projects to the requested OKLab lightness', () => {
    for (const hex of ['#8052CD', '#FFE000', '#1030FF', '#808080']) {
      for (const L of [0.35, 0.6, 0.85]) {
        expect(Math.abs(rgbToOklab(projectToOklabL(hexToRgb(hex)!, L)).L - L)).toBeLessThan(0.006);
      }
    }
  });

  it('keeps every H and S edit at the locked lightness', () => {
    let m = start();
    for (let i = 0; i <= 50; i++) {
      m = roundTrip(editSliderChannel(m, 'h', i / 50, lockedL));
      expect(Math.abs(rgbToOklab(m.rgb).L - lockedL)).toBeLessThan(0.006);
    }
    for (let i = 0; i <= 50; i++) {
      m = roundTrip(editSliderChannel(m, 's', i / 50, lockedL));
      expect(Math.abs(rgbToOklab(m.rgb).L - lockedL)).toBeLessThan(0.006);
    }
  });

  it('leaves the dialled hue and saturation where the user put them', () => {
    let m = roundTrip(editSliderChannel(start(), 'h', 0.25, lockedL));
    expect(displayedHsl(m).h).toBe(90);
    m = roundTrip(editSliderChannel(m, 's', 1, lockedL));
    expect(displayedHsl(m)).toMatchObject({ h: 90, s: 100 });
    m = roundTrip(editSliderChannel(m, 's', 0, lockedL));
    m = roundTrip(editSliderChannel(m, 's', 1, lockedL));
    expect(displayedHsl(m).h).toBe(90);
    expect(displayedHsl(m).l).toBeCloseTo(rgbToHsl(m.rgb).l, 6);
  });

  it('lets L edits change the lightness freely', () => {
    expect(editSliderChannel(start(), 'l', 0, lockedL).rgb).toEqual(BLACK);
    for (const source of ['l', 'r', 'g', 'b'] as const) {
      expect(editUpdatesLockedL(source)).toBe(true);
    }
    expect(editUpdatesLockedL('h')).toBe(false);
    expect(editUpdatesLockedL('s')).toBe(false);
  });
});

describe('what a slider shows', () => {
  const CHANNELS = ['h', 's', 'l', 'r', 'g', 'b'] as const;
  const values = (m: HslMemory) => CHANNELS.map((c) => channelValue(m, c));
  const gradient = (m: HslMemory, c: (typeof CHANNELS)[number]) =>
    channelGradient(m, c).slice('linear-gradient(to right, '.length, -1).split(/, (?=rgb)/);

  it('is the dialled HSL and the RGB of the color', () => {
    const black = editSliderChannel(editSliderChannel(start(BLACK, 200), 's', 0.7, null), 'h', 0.5, null);
    expect(values(black)).toEqual([180, 70, 0, 0, 0, 0]);
    expect(values(start({ r: 255, g: 0, b: 0 }, 0))).toEqual([0, 100, 50, 255, 0, 0]);
  });

  it('is the real lightness of a color that Value Lock moved', () => {
    const m = editSliderChannel(start(), 'h', 0.25, rgbToOklab(VIOLET).L);
    expect(channelValue(m, 'l')).toBeCloseTo(rgbToHsl(m.rgb).l, 6);
    expect(channelValue(m, 'l')).not.toBeCloseTo(m.hsl.l, 0);
    expect(gradient(m, 's')[1]).toBe(rgbToCss(hslToRgb({ ...m.hsl, s: 100, l: rgbToHsl(m.rgb).l })));
  });

  it('colors each track with what the slider would give there', () => {
    const red = start({ r: 255, g: 0, b: 0 }, 0);
    expect(gradient(red, 'h')).toEqual([
      'rgb(255, 0, 0)', 'rgb(255, 255, 0)', 'rgb(0, 255, 0)', 'rgb(0, 255, 255)',
      'rgb(0, 0, 255)', 'rgb(255, 0, 255)', 'rgb(255, 0, 0)',
    ]);
    expect(gradient(red, 's')).toEqual(['rgb(128, 128, 128)', 'rgb(255, 0, 0)']);
    expect(gradient(red, 'l')).toEqual(['rgb(0, 0, 0)', 'rgb(255, 0, 0)', 'rgb(255, 255, 255)']);
    expect(gradient(red, 'r')).toEqual(['rgb(0, 0, 0)', 'rgb(255, 0, 0)']);
    expect(gradient(red, 'g')).toEqual(['rgb(255, 0, 0)', 'rgb(255, 255, 0)']);
    expect(gradient(red, 'b')).toEqual(['rgb(255, 0, 0)', 'rgb(255, 0, 255)']);
  });
});

describe('wheel saturation/value memory', () => {
  const RED = { r: 255, g: 0, b: 0 };

  it('keeps the unquantized value until the color or its saturation changes', () => {
    const memory = { s: 70, v: 0.1, rgb: BLACK };
    expect(resolveSvMemory(memory, { ...BLACK }, 70)).toBe(memory);
    expect(resolveSvMemory(memory, BLACK, 100)).toMatchObject({ s: 100, v: 0 });
    expect(resolveSvMemory(memory, RED, 100)).toMatchObject({ s: 100, v: 100 });
  });

  it('remembers the saturation of black, and of the color it belongs to', () => {
    expect(resolveSaturation(BLACK, RED, 70)).toBe(70);
    expect(resolveSaturation(RED, { ...RED }, 99.8)).toBe(99.8);
    expect(resolveSaturation(RED, BLACK, 70)).toBe(100);
    expect(resolveSaturation({ r: 9, g: 9, b: 9 }, BLACK, 70)).toBe(0);
  });
});
