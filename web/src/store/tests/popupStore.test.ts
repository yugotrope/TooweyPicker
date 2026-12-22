import { describe, expect, it } from 'vitest';
import { type RGB, rgbToOklab } from '../../color/conversions';
import { DEFAULT_SETTINGS } from '../../cspBridge';
import { setupPopup } from './fakes';

const RED: RGB = { r: 200, g: 20, b: 30 };
const BLUE: RGB = { r: 20, g: 40, b: 220 };
const GRAY: RGB = { r: 128, g: 128, b: 128 };

describe('popup edits', () => {
  it('reach CSP and the main window, then paint, on commit', () => {
    const { get, store, bridge, frame } = setupPopup();
    const order: string[] = [];
    store.subscribe(() => order.push('state'));
    bridge.pushColor.mockImplementation(() => void order.push('push'));
    bridge.broadcastPickerColor.mockImplementation(() => void order.push('broadcast'));
    frame.request(() => order.push('paint'));
    get().applyColor(RED, { commit: true, hue: 355, saturation: 91 });
    expect(order).toEqual(['state', 'push', 'broadcast', 'paint']);
    expect(bridge.pushColor).toHaveBeenCalledWith(RED, 355, 91);
    expect(bridge.broadcastPickerColor).toHaveBeenCalledWith('popup', RED, 355, 91);
  });

  it('leave painting a drag to the next frame', () => {
    const { get, bridge, frame, pending } = setupPopup();
    frame.request(() => {});
    get().applyColor(RED, { commit: false });
    expect(bridge.pushColor).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(1);
  });

  it('push to CSP only on commit while live sync is off', () => {
    const { get, bridge } = setupPopup();
    get().applyAppSettings({ ...DEFAULT_SETTINGS, liveSync: false });
    get().applyColor(RED, { commit: false });
    get().applyValue(0.4, BLUE, false);
    expect(bridge.pushColor).not.toHaveBeenCalled();
    expect(bridge.broadcastPickerColor).toHaveBeenCalledTimes(2);
    get().applyColor(RED, { commit: true });
    expect(bridge.pushColor).toHaveBeenCalledTimes(1);
  });

  it('always assign a new color object, so equal RGB still counts as a change', () => {
    const { get } = setupPopup();
    get().applyColor(RED, { commit: false });
    const first = get().currentColor;
    get().applyColor(RED, { commit: false });
    expect(get().currentColor).not.toBe(first);
  });

  it('move the value from the wheel, hold it on the palette, and set it on the scale', () => {
    const { get } = setupPopup();
    get().applyColor(RED, { commit: false });
    expect(get().lockedOklabL).toBe(rgbToOklab(RED).L);
    get().applyColor(BLUE, { commit: true, keepLockedL: true });
    expect(get().lockedOklabL).toBe(rgbToOklab(RED).L);
    get().applyValue(0.25, GRAY, false);
    expect(get().lockedOklabL).toBe(0.25);
  });

  it('keep the hue through grays', () => {
    const { get } = setupPopup();
    get().applyColor(RED, { commit: false, hue: 200 });
    get().applyColor(GRAY, { commit: true });
    expect(get().hueCache).toBe(200);
  });
});

describe('opening the popup', () => {
  it('starts over from the reported color without sending it back', () => {
    const { get, bridge } = setupPopup();
    get().applyColor(BLUE, { commit: true });
    bridge.pushColor.mockClear();
    bridge.broadcastPickerColor.mockClear();
    const rgb = { ...RED };
    get().open(rgb);
    expect(get()).toMatchObject({
      originalColor: RED,
      currentColor: RED,
      lockedOklabL: rgbToOklab(RED).L,
    });
    expect(Object.isFrozen(rgb)).toBe(false);
    expect(bridge.pushColor).not.toHaveBeenCalled();
    expect(bridge.broadcastPickerColor).not.toHaveBeenCalled();
  });

  it('is what the restore button goes back to, and that is an edit', () => {
    const { get, bridge } = setupPopup();
    get().open(RED);
    get().applyColor(BLUE, { commit: false });
    get().receiveCspColor(GRAY);
    expect(get().originalColor).toEqual(RED);
    get().restoreOriginalColor();
    expect(get().currentColor).toEqual(RED);
    const { hueCache, saturationCache } = get();
    expect(bridge.pushColor).toHaveBeenLastCalledWith(RED, hueCache, saturationCache);
    expect(bridge.broadcastPickerColor).toHaveBeenLastCalledWith(
      'popup',
      RED,
      hueCache,
      saturationCache
    );
  });
});

describe('messages from other windows', () => {
  it('bring the hue and saturation that black cannot hold, and opening keeps them', () => {
    const { get } = setupPopup();
    const black = { r: 0, g: 0, b: 0 };
    get().receiveCspColor({ ...black, hue: 28, saturation: 100 });
    get().receiveMainColor({ source: 'main', ...black, hue: 200, saturation: 51 });
    get().open(black);
    expect(get()).toMatchObject({ hueCache: 200, saturationCache: 51 });
    expect(get().currentColor).toStrictEqual(black);
  });

  it('change the color without an echo, and our own come back unused', () => {
    const { get, bridge } = setupPopup();
    get().receiveMainColor({ source: 'popup', ...RED });
    expect(get().currentColor).not.toEqual(RED);
    get().receiveMainColor({ source: 'main', ...RED });
    expect(get().currentColor).toEqual(RED);
    get().receiveCspColor(BLUE);
    expect(get().currentColor).toEqual(BLUE);
    expect(get().lockedOklabL).toBe(rgbToOklab(BLUE).L);
    expect(bridge.pushColor).not.toHaveBeenCalled();
    expect(bridge.broadcastPickerColor).not.toHaveBeenCalled();
  });

  it('change the picker without an echo, and our own come back unused', () => {
    const { get, bridge } = setupPopup();
    const prefs = { valueLocked: true, wheelShape: 'square', lumaMode: 'full' } as const;
    get().receivePickerPrefs({ source: 'popup', ...prefs });
    expect(get().mode).toBe('wheel');
    get().receivePickerPrefs({ source: 'main', ...prefs });
    expect(get()).toMatchObject({ mode: 'luma', wheelShape: 'square', lumaMode: 'full' });
    expect(bridge.broadcastPickerPrefs).not.toHaveBeenCalled();
  });
});

describe('picker choices', () => {
  it('are shared with the main window', () => {
    const { get, bridge } = setupPopup();
    get().setMode('luma');
    get().setLumaMode('full');
    get().setMode('wheel');
    get().setWheelShape('square');
    const sent = bridge.broadcastPickerPrefs.mock.calls.map(([p]) => [p.valueLocked, p.wheelShape, p.lumaMode]);
    expect(sent).toEqual([
      [true, 'triangle', 'focused'],
      [true, 'triangle', 'full'],
      [false, 'triangle', 'full'],
      [false, 'square', 'full'],
    ]);
    expect(bridge.broadcastPickerPrefs.mock.calls.every(([p]) => p.source === 'popup')).toBe(true);
  });

  it('lock the value on screen only when the palette opens', () => {
    const { get } = setupPopup();
    get().applyColor(RED, { commit: true });
    get().setMode('luma');
    expect(get().lockedOklabL).toBe(rgbToOklab(RED).L);
    get().applyValue(0.3, BLUE, true);
    get().setMode('luma');
    expect(get().lockedOklabL).toBe(0.3);
    get().setMode('wheel');
    expect(get().lockedOklabL).toBe(0.3);
    get().setMode('luma');
    expect(get().lockedOklabL).toBe(rgbToOklab(BLUE).L);
  });

  it('last until the saved default itself changes', () => {
    const { get } = setupPopup();
    get().applyAppSettings(DEFAULT_SETTINGS);
    get().setMode('luma');
    get().setWheelShape('square');
    get().setLumaMode('full');
    get().applyAppSettings({ ...DEFAULT_SETTINGS, popupSize: 'large', chromaticLumaSlider: false });
    expect(get()).toMatchObject({
      mode: 'luma', wheelShape: 'square', lumaMode: 'full', popupSize: 'large', chromaticLumaSlider: false,
    });
    get().applyAppSettings({ ...DEFAULT_SETTINGS, defaultPickerMode: 'luma' });
    get().applyAppSettings(DEFAULT_SETTINGS);
    expect(get()).toMatchObject({ mode: 'wheel', wheelShape: 'square', lumaMode: 'full' });
  });
});
