import { describe, expect, it, vi } from 'vitest';
import type { RGB } from '../../color/conversions';
import type { PickerTab } from '../../pickerTabs';
import { bindFrame } from '../bindFrame';
import {
  selectHslSliders,
  selectMixer,
  selectPalette,
  selectPaletteScale,
  selectPreset,
  selectRgbSliders,
  selectSliders,
  selectValueScale,
  selectViewport,
  selectWheel,
} from '../slices';
import { setup } from './fakes';

const GRAY: RGB = { r: 128, g: 128, b: 128 };

describe('bindFrame', () => {
  it('paints once at the start, then once per frame with the latest slice', () => {
    const { store, get, frame, tick, pending } = setup();
    const paint = vi.fn();
    bindFrame(store, selectWheel, paint, frame);
    expect(paint).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);

    get().applyColorToActiveTarget({ r: 1, g: 2, b: 3 }, { commit: false });
    get().applyColorToActiveTarget({ r: 4, g: 5, b: 6 }, { commit: false });
    expect(paint).toHaveBeenCalledTimes(1);
    tick();
    expect(paint).toHaveBeenCalledTimes(2);
    expect(paint.mock.lastCall?.[0].currentColor).toEqual({ r: 4, g: 5, b: 6 });
    expect(pending()).toBe(0);
  });

  it('paints on commit without waiting for a frame', () => {
    const { store, get, frame, pending } = setup();
    const paint = vi.fn();
    bindFrame(store, selectWheel, paint, frame);
    get().applyColorToActiveTarget(GRAY, { commit: true });
    expect(paint).toHaveBeenCalledTimes(2);
    expect(pending()).toBe(0);
  });

  it('asks for no frame when its slice did not change', () => {
    const { store, get, frame, pending } = setup();
    bindFrame(store, selectWheel, vi.fn(), frame);
    get().toggleBlur();
    get().rotateModel(1, 0);
    get().setNumbers('rgb');
    expect(pending()).toBe(0);
  });

  it('skips a hidden slice and paints it when its tab opens', () => {
    const { store, get, frame, tick, pending } = setup();
    const paint = vi.fn();
    bindFrame(store, selectPalette, paint, frame);
    get().applyColorToActiveTarget(GRAY, { commit: false });
    tick();
    expect(paint).not.toHaveBeenCalled();

    get().openTab('luma');
    tick();
    expect(paint).toHaveBeenCalledTimes(1);
    expect(paint.mock.lastCall?.[0].currentColor).toEqual(GRAY);

    get().applyColorToActiveTarget({ r: 9, g: 9, b: 9 }, { commit: false });
    get().openTab('mixer');
    expect(pending()).toBe(0);
  });

  it('cancels the pending paint when released', () => {
    const { store, get, frame, tick, pending } = setup();
    const paint = vi.fn();
    const release = bindFrame(store, selectWheel, paint, frame);
    get().applyColorToActiveTarget(GRAY, { commit: false });
    release();
    expect(pending()).toBe(0);
    get().applyColorToActiveTarget({ r: 9, g: 9, b: 9 }, { commit: false });
    tick();
    expect(paint).toHaveBeenCalledTimes(1);
  });
});

describe('slices of the main window', () => {
  it('hold only what the open tab shows', () => {
    const { get } = setup();
    const slices = {
      viewport: selectViewport, wheel: selectWheel, palette: selectPalette, paletteScale: selectPaletteScale,
      value: selectValueScale, numbers: selectHslSliders, sliders: selectSliders, mixer: selectMixer,
      preset: selectPreset(0),
    };
    const shownOn = (tab: PickerTab) => {
      get().openTab(tab);
      return Object.entries(slices).filter(([, select]) => select(get()) !== null).map(([name]) => name);
    };
    expect(shownOn('luma')).toEqual(['viewport', 'palette', 'paletteScale']);
    expect(shownOn('sliders')).toEqual(['viewport', 'sliders']);
    expect(shownOn('wheel')).toEqual(['viewport', 'wheel', 'value', 'numbers']);
    expect(shownOn('mixer')).toEqual(['viewport', 'value', 'numbers', 'mixer']);
    expect(shownOn('presets')).toEqual(['viewport', 'value', 'numbers', 'preset']);
  });

  function countPaints() {
    const ctx = setup();
    const { store, frame, tick } = ctx;
    const viewport = vi.fn();
    const wheel = vi.fn();
    const sliders = vi.fn();
    const preset = vi.fn();
    bindFrame(store, selectViewport, viewport, frame);
    bindFrame(store, selectWheel, wheel, frame);
    bindFrame(store, selectHslSliders, sliders, frame);
    bindFrame(store, selectPreset(0), preset, frame);
    const spies = { viewport, wheel, sliders, preset };
    /** What the frame after `act` paints. */
    const painted = (act: () => void) => {
      for (const spy of Object.values(spies)) spy.mockClear();
      act();
      tick();
      return Object.entries(spies)
        .filter(([, spy]) => spy.mock.calls.length > 0)
        .map(([name]) => name);
    };
    return { ...ctx, painted };
  }

  it('repaints the wheel and sliders for an edit that leaves RGB the same', () => {
    const { get, painted } = countPaints();
    painted(() => get().applySliderColor(GRAY, 200, false, 's'));
    expect(painted(() => get().applySliderColor(GRAY, 200, false, 's'))).toEqual(
      expect.arrayContaining(['wheel', 'sliders'])
    );
  });

  it('paints the one slider group on screen, when it appears and when the hue changes', () => {
    const { store, get, frame, tick } = setup();
    const groups = { hsl: selectHslSliders, rgb: selectRgbSliders, all: selectSliders };
    const painted: string[] = [];
    for (const [name, select] of Object.entries(groups)) {
      bindFrame(store, select, () => painted.push(name), frame);
    }
    const after = (act: () => void) => {
      painted.length = 0;
      act();
      tick();
      return [...painted];
    };
    expect(painted).toEqual(['hsl']);
    expect(after(() => get().setNumbers('rgb'))).toEqual(['rgb']);
    expect(after(() => get().openTab('mixer'))).toEqual([]);
    expect(after(() => get().openTab('sliders'))).toEqual(['all']);
    expect(after(() => get().setNumbers('hsl'))).toEqual([]);
    expect(after(() => get().applySliderColor(GRAY, 10, false, 'h'))).toEqual(['all']);
    expect(after(() => get().openTab('luma'))).toEqual([]);
    expect(after(() => get().openTab('presets'))).toEqual(['hsl']);
  });

  it('never redraws the viewport for a picked or incoming color', () => {
    const { get, painted } = countPaints();
    expect(painted(() => get().sampleColor(GRAY, false))).toEqual(['wheel', 'sliders']);
    expect(painted(() => get().sampleColor({ r: 5, g: 6, b: 7 }, true))).toEqual(['wheel', 'sliders']);
    expect(painted(() => get().receiveCspColor({ r: 8, g: 9, b: 10 }))).toEqual(['wheel', 'sliders']);
  });

  it('redraws only the viewport while a light handle or the camera moves', () => {
    const { get, painted } = countPaints();
    expect(painted(() => get().setKeyPos({ x: 0.1, y: 0.2, z: 0.9 }))).toEqual(['viewport']);
    expect(painted(() => get().setRim(1, { x: 0.1, y: 0.2, z: 0.9 }))).toEqual(['viewport']);
    expect(painted(() => get().rotateModel(0.4, 0))).toEqual(['viewport']);
  });

  it('redraws the viewport for a view reset at the same angle, which may change the zoom', () => {
    const { get, painted } = countPaints();
    expect(painted(() => get().rotateModel(0, 0))).toEqual(['viewport']);
  });

  it('draws every imported model at once, even while another import is on screen', () => {
    const { store, get, frame } = setup();
    const viewport = vi.fn();
    bindFrame(store, selectViewport, viewport, frame);
    for (const [i, name] of ['a.glb', 'b.obj'].entries()) {
      get().customModelLoaded(name);
      expect(viewport).toHaveBeenCalledTimes(i + 2);
      expect(viewport.mock.lastCall?.[0].customModelActive).toBe(true);
      expect(get().toast?.text).toBe(`Loaded ${name}`);
    }
  });
});
