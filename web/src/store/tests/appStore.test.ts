import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type RGB, rgbToHsv, rgbToOklab } from '../../color/conversions';
import { DEFAULT_SETTINGS } from '../../cspBridge';
import {
  type ColorTarget,
  DEFAULT_SSS_COLOR,
  DEFAULT_SSS_STRENGTH,
  createDefaultPresets,
  getTargetColor,
} from '../../state';
import { setup } from './fakes';

const RED: RGB = { r: 200, g: 20, b: 30 };
const BLUE: RGB = { r: 20, g: 40, b: 220 };
const TARGETS: ColorTarget[] = [
  'base', 'spec', 'sss', 'key', 'sky', 'back', 'rim', 'cornerTL', 'cornerTR', 'cornerBL', 'cornerBR',
];

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('color edits', () => {
  it('write the selected item and nothing else', () => {
    for (const target of TARGETS) {
      const { get } = setup();
      const before = TARGETS.map((t) => getTargetColor(get(), t));
      get().selectTarget(target);
      get().applyColorToActiveTarget(RED, { commit: true });
      expect(get().currentColor).toEqual(RED);
      TARGETS.forEach((t, i) => {
        expect(getTargetColor(get(), t), `${target} -> ${t}`).toEqual(t === target ? RED : before[i]);
      });
    }
  });

  it('write the material of the active slot', () => {
    const { get } = setup();
    get().selectMaterial(1);
    get().applyColorToActiveTarget(RED, { commit: true });
    expect(get().materials[1].baseColor).toEqual(RED);
    expect(get().materials[0].baseColor).not.toEqual(RED);
  });

  it('always assign a new color object, so equal RGB still counts as a change', () => {
    const { get } = setup();
    get().applyColorToActiveTarget(RED, { commit: false });
    const first = get().currentColor;
    get().applyColorToActiveTarget(RED, { commit: false });
    expect(get().currentColor).toEqual(first);
    expect(get().currentColor).not.toBe(first);
  });

  it('reach CSP and the popup, then paint, on commit', () => {
    const { get, store, bridge, frame } = setup();
    const order: string[] = [];
    store.subscribe(() => order.push('state'));
    bridge.pushColor.mockImplementation(() => void order.push('push'));
    bridge.broadcastPickerColor.mockImplementation(() => void order.push('broadcast'));
    frame.request(() => order.push('paint'));
    get().applyColorToActiveTarget(RED, { commit: true, hue: 355, saturation: 91 });
    expect(order).toEqual(['state', 'push', 'broadcast', 'paint']);
    expect(bridge.pushColor).toHaveBeenCalledWith(RED, 355, 91);
    expect(bridge.broadcastPickerColor).toHaveBeenCalledWith('main', RED, 355, 91);
  });

  it('push to CSP only on commit while live sync is off', () => {
    const { get, bridge } = setup();
    get().toggleLiveSync();
    get().applyColorToActiveTarget(RED, { commit: false });
    expect(bridge.pushColor).not.toHaveBeenCalled();
    expect(bridge.broadcastPickerColor).toHaveBeenCalledTimes(1);
    get().applyColorToActiveTarget(RED, { commit: true });
    expect(bridge.pushColor).toHaveBeenCalledTimes(1);
  });

  it('leave the caller free to reuse its objects', () => {
    const { get } = setup();
    const rgb = { ...RED };
    const pos = { x: 0, y: 0, z: 1 };
    const status = { state: 'error', message: 'No QR code' } as const;
    get().applyColorToActiveTarget(rgb, { commit: true });
    get().receiveCspColor(rgb);
    get().setKeyPos(pos);
    get().setRim(0, pos);
    get().receiveCspStatus(status);
    for (const own of [rgb, pos, status]) expect(Object.isFrozen(own)).toBe(false);
    expect(Object.isFrozen(get().currentColor)).toBe(true);
  });

  it('turn into a picked color when a mix would edit its own corner', () => {
    const { get } = setup();
    get().selectTarget('cornerTL');
    const corners = get().mixerCorners;
    get().pickMix(RED);
    expect(get().activeTarget).toBe('direct');
    expect(get().mixerCorners).toBe(corners);
    get().selectTarget('key');
    get().pickMix(BLUE);
    expect(get().activeTarget).toBe('key');
    expect(get().lights.key.color).toEqual(BLUE);
  });
});

describe('saturation', () => {
  const BLACK: RGB = { r: 0, g: 0, b: 0 };

  it('is kept through black, also when another black item is selected', () => {
    const { get, bridge } = setup();
    get().applyColorToActiveTarget(BLACK, { commit: true, hue: 28, saturation: 70 });
    get().applyColorToActiveTarget(BLACK, { commit: true });
    expect(bridge.pushColor).toHaveBeenLastCalledWith(BLACK, 28, 70);
    get().selectTarget('direct');
    expect(get().saturationCache).toBe(70);
    get().selectTarget('key');
    expect(get().saturationCache).toBeCloseTo(rgbToHsv(get().lights.key.color).s);
  });

  it('follows the marker in CSP, and stays out of the stored colors', () => {
    const { get } = setup();
    get().receiveCspColor({ ...BLACK, hue: 28, saturation: 100 });
    expect(get()).toMatchObject({ hueCache: 28, saturationCache: 100 });
    get().receivePopupColor({ source: 'popup', ...BLACK, hue: 200, saturation: 51 });
    expect(get()).toMatchObject({ hueCache: 200, saturationCache: 51 });
    expect(get().currentColor).toStrictEqual(BLACK);
    get().receiveBaseColor(null);
    get().receiveCspColor({ ...RED, hue: 356, saturation: 90 });
    expect(get().materials[0].baseColor).toStrictEqual(RED);
    get().receiveCspColor({ ...BLUE, hue: null, saturation: null });
    expect(get().saturationCache).toBeCloseTo(rgbToHsv(BLUE).s);
  });
});

describe('colors from outside', () => {
  it('are never sent back', () => {
    const { get, bridge } = setup();
    get().receiveCspColor(RED);
    get().receivePopupColor({ source: 'popup', ...BLUE });
    get().receiveBaseColor(RED);
    get().setBaseToCurrent();
    expect(get().activeTarget).toBe('direct');
    expect(bridge.pushColor).not.toHaveBeenCalled();
    expect(bridge.broadcastPickerColor).not.toHaveBeenCalled();
  });

  it('do not change the model, and ignore our own echo', () => {
    const { get } = setup();
    const { materials } = get();
    get().receivePopupColor({ source: 'main', ...BLUE });
    expect(get().currentColor).not.toEqual(BLUE);
    get().receivePopupColor({ source: 'popup', ...BLUE });
    expect(get().currentColor).toEqual(BLUE);
    expect(get().materials).toBe(materials);
  });

  it('go to Base for 180 ms after the base color hotkey, then stop', () => {
    const { get } = setup();
    const original = get().materials[0].baseColor;
    get().receiveBaseColor(null);
    expect(get().materials[0].baseColor).toEqual(original);
    expect(get().toast?.text).toBe('Base set from Clip Studio Paint');
    vi.advanceTimersByTime(179);
    get().receiveCspColor(RED);
    expect(get().materials[0].baseColor).toEqual(RED);
    expect(get().activeTarget).toBe('base');
    vi.advanceTimersByTime(1);
    get().receiveCspColor(BLUE);
    expect(get().materials[0].baseColor).toEqual(RED);
    expect(get().activeTarget).toBe('direct');
  });

  it('leave another selected item alone when they set Base', () => {
    const { get } = setup();
    get().selectTarget('key');
    const { currentColor, previousColor } = get();
    get().receiveBaseColor(RED);
    expect(get().materials[0].baseColor).toEqual(RED);
    expect(get().currentColor).toBe(currentColor);
    expect(get().previousColor).toBe(previousColor);
  });
});

describe('previous color', () => {
  it('is the color from before the gesture, however many steps it had', () => {
    const { get } = setup();
    const start = get().currentColor;
    get().beginGesture();
    get().applyColorToActiveTarget(RED, { commit: false });
    get().applyColorToActiveTarget(BLUE, { commit: true });
    expect(get().previousColor).toEqual(start);
  });

  it('does not change for a gesture that edits nothing, or for an external color', () => {
    const { get } = setup();
    get().sampleColor(RED, true);
    const { previousColor } = get();
    get().beginGesture();
    get().receiveCspColor(BLUE);
    expect(get().previousColor).toBe(previousColor);
  });

  it('swaps with the current color when restored', () => {
    const { get } = setup();
    const start = get().currentColor;
    get().beginGesture();
    get().applyColorToActiveTarget(RED, { commit: true });
    get().restorePreviousColor();
    expect(get().currentColor).toEqual(start);
    expect(get().previousColor).toEqual(RED);
  });

  it('is the replaced base color when CSP sets Base, also for a picked color', () => {
    const { get } = setup();
    const base = get().materials[0].baseColor;
    get().sampleColor(BLUE, true);
    get().receiveBaseColor(RED);
    expect(get().activeTarget).toBe('direct');
    expect(get().currentColor).toEqual(RED);
    expect(get().previousColor).toEqual(base);
  });

  it('starts over when another item is selected', () => {
    const { get } = setup();
    get().beginGesture();
    get().selectTarget('sky');
    const sky = get().lights.sky.color;
    get().applyColorToActiveTarget(RED, { commit: true });
    expect(get().previousColor).toEqual(sky);
  });
});

describe('value lock', () => {
  it('holds L for palette edits, and follows the rest', () => {
    const { get } = setup();
    get().openTab('luma');
    const locked = get().lockedOklabL;
    expect(locked).toBeCloseTo(rgbToOklab(get().currentColor).L, 10);
    get().applyColorToActiveTarget(RED, { commit: true, keepLockedL: true });
    expect(get().lockedOklabL).toBe(locked);
    get().applySliderColor(BLUE, 235, true);
    expect(get().lockedOklabL).toBeCloseTo(rgbToOklab(BLUE).L, 10);
    get().applyValue(0.4, RED, true);
    expect(get().lockedOklabL).toBe(0.4);
  });

  it('takes L from the color only when a lock begins', () => {
    const { get } = setup();
    get().openTab('luma');
    get().applyValue(0.4, RED, true);
    get().openTab('luma');
    expect(get().lockedOklabL).toBe(0.4);
    get().openTab('mixer');
    expect(get().lockedOklabL).toBe(0.4);
    get().openTab('luma');
    expect(get().lockedOklabL).toBeCloseTo(rgbToOklab(RED).L, 10);
  });
});

describe('tabs and shared choices', () => {
  it('tell the popup about a tab only when the shared mode changes', () => {
    const { get, bridge } = setup();
    get().openTab('presets');
    get().openTab('mixer');
    get().openTab('wheel');
    expect(bridge.broadcastPickerPrefs).not.toHaveBeenCalled();
    get().openTab('luma');
    expect(bridge.broadcastPickerPrefs).toHaveBeenCalledTimes(1);
    expect(bridge.broadcastPickerPrefs).toHaveBeenCalledWith({
      source: 'main', valueLocked: true, wheelShape: 'triangle', lumaMode: 'focused',
    });
  });

  it('follow the popup without sending its choice back', () => {
    const { get, bridge } = setup();
    get().openTab('mixer');
    const prefs = { valueLocked: true, wheelShape: 'square', lumaMode: 'full' } as const;
    get().receivePickerPrefs({ source: 'main', ...prefs });
    expect(get().wheelShape).toBe('triangle');
    get().receivePickerPrefs({ source: 'popup', ...prefs });
    expect(get()).toMatchObject({ wheelShape: 'square', lumaMode: 'full' });
    expect(get().view).toMatchObject({ tab: 'mixer', mode: 'luma' });
    expect(bridge.broadcastPickerPrefs).not.toHaveBeenCalled();
  });

  it('keep choices made here until the saved default itself changes', () => {
    const { get } = setup();
    get().applyAppSettings(DEFAULT_SETTINGS);
    get().setWheelShape('square');
    get().openTab('luma');
    get().applyAppSettings({ ...DEFAULT_SETTINGS, theme: 'light' });
    expect(get().wheelShape).toBe('square');
    expect(get().view.tab).toBe('luma');
    get().applyAppSettings({ ...DEFAULT_SETTINGS, lumaMode: 'full' });
    expect(get().lumaMode).toBe('full');
    expect(get().wheelShape).toBe('square');
  });
});

describe('copying the image', () => {
  it('paints what is pending first, and says how it went', async () => {
    const { get, bridge, frame } = setup();
    let painted = 'old';
    frame.request(() => {
      painted = 'new';
    });
    await get().copyImage(() => painted);
    expect(bridge.copyPngToClipboard).toHaveBeenCalledExactlyOnceWith('new');
    expect(get().toast?.text).toBe('Image copied. Paste it in Clip Studio Paint');
    bridge.copyPngToClipboard.mockRejectedValueOnce('no clipboard');
    await get().copyImage(() => painted);
    expect(get().toast).toEqual({ id: 2, text: 'Copy failed: no clipboard' });
  });
});

describe('live sync switch', () => {
  it('goes back to the saved value when saving fails', async () => {
    const { get, bridge } = setup();
    get().applyAppSettings(DEFAULT_SETTINGS);
    bridge.patchSettings.mockRejectedValueOnce('disk full');
    get().toggleLiveSync();
    expect(get().liveSync).toBe(false);
    expect(bridge.patchSettings).toHaveBeenCalledWith({ liveSync: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(get().liveSync).toBe(true);
    expect(get().toast?.text).toBe('Could not save the setting: disk full');
  });
});

describe('presets', () => {
  it('load the chosen part and reselect the color under the current item', () => {
    const preset = createDefaultPresets()[4]!;
    for (const part of ['both', 'material', 'light'] as const) {
      const { get } = setup();
      const { materials, lights } = get();
      get().setPresetPart(part);
      get().choosePreset(4);
      expect(get().selectedPresetIndex).toBe(4);
      expect(get().materials[0]).toEqual(part === 'light' ? materials[0] : preset.material);
      expect(get().lights).toEqual(part === 'material' ? lights : preset.lights);
      expect(get().currentColor).toEqual(get().materials[0].baseColor);
      expect(get().previousColor).toEqual(get().currentColor);
    }
  });

  it('save the current look, then return to loading', async () => {
    const { get, bridge } = setup();
    get().applyColorToActiveTarget(RED, { commit: true });
    get().toggleSavingPreset();
    get().choosePreset(2);
    expect(get().savingPreset).toBe(false);
    expect(get().presets[2]).toMatchObject({ name: 'Preset 3', material: { baseColor: RED } });
    expect(JSON.parse(bridge.savePresets.mock.lastCall![0])).toEqual(get().presets);
    await vi.advanceTimersByTimeAsync(0);
    expect(get().toast?.text).toBe('Saved to slot 3');
  });

  it('put the old preset back when saving fails', async () => {
    const { get, bridge } = setup();
    const { presets } = get();
    bridge.savePresets.mockRejectedValueOnce('disk full');
    get().applyColorToActiveTarget(RED, { commit: true });
    get().toggleSavingPreset();
    get().choosePreset(2);
    expect(get().presets).not.toEqual(presets);
    await vi.advanceTimersByTimeAsync(0);
    expect(get().presets).toEqual(presets);
    expect(get().toast?.text).toBe('Could not save the preset: disk full');
  });

  it('stop waiting for a slot when another tab opens', () => {
    const { get } = setup();
    get().openTab('presets');
    get().toggleSavingPreset();
    get().openTab('presets');
    expect(get().savingPreset).toBe(true);
    get().openTab('wheel');
    expect(get().savingPreset).toBe(false);
  });

  it('come from storage only when all six slots are there', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { get, bridge } = setup();
    const { presets } = get();
    for (const bad of ['[]', '{', 'null']) {
      bridge.loadPresets.mockResolvedValueOnce(bad);
      await get().loadSavedPresets();
      expect(get().presets).toBe(presets);
    }
    bridge.loadPresets.mockResolvedValueOnce(JSON.stringify(Array(6).fill(null)));
    await get().loadSavedPresets();
    get().choosePreset(0);
    expect(get().toast?.text).toBe('This slot is empty');
    warn.mockRestore();
  });

  it('hydrates legacy v1.0.2 presets missing SSS fields when loading from storage', async () => {
    const { get, bridge } = setup();
    const legacy = createDefaultPresets().map((preset) => {
      const { sssColor: _c, sssStrength: _s, ...material } = preset!.material;
      return { ...preset!, material };
    });
    bridge.loadPresets.mockResolvedValueOnce(JSON.stringify(legacy));
    await get().loadSavedPresets();
    expect(get().presets[0]!.material.sssColor).toEqual(DEFAULT_SSS_COLOR);
    expect(get().presets[0]!.material.sssStrength).toBe(DEFAULT_SSS_STRENGTH);
    get().choosePreset(0);
    expect(get().materials[0].sssColor).toEqual(DEFAULT_SSS_COLOR);
    expect(get().materials[0].sssStrength).toBe(DEFAULT_SSS_STRENGTH);
  });
});

describe('scene', () => {
  it('shows the swapped material under the current selection and preserves per-material SSS', () => {
    const { get } = setup();
    get().selectTarget('sss');
    get().applyColorToActiveTarget(RED, { commit: true });
    get().setStripValue('sssStrength', 0.65);
    get().selectMaterial(1);
    get().applyColorToActiveTarget(BLUE, { commit: true });
    get().setStripValue('sssStrength', 0.2);
    get().selectMaterial(0);

    const [first, second] = get().materials;
    get().swapMaterials();
    expect(get().materials).toEqual([second, first]);
    expect(get().materials[0].sssColor).toEqual(BLUE);
    expect(get().materials[0].sssStrength).toBe(0.2);
    expect(get().materials[1].sssColor).toEqual(RED);
    expect(get().materials[1].sssStrength).toBe(0.65);
    expect(get().currentColor).toEqual(BLUE);

    get().sampleColor(RED, true);
    get().swapMaterials();
    expect(get().currentColor).toEqual(RED);
  });

  it('sends the slider strip to the selected light, or to the active material', () => {
    const { get } = setup();
    get().setStripValue('gloss', 0.9);
    get().setStripValue('sssStrength', 0.45);
    get().setStripValue('intensity', 1.9);
    expect(get().materials[0].gloss).toBe(0.9);
    expect(get().materials[0].sssStrength).toBe(0.45);
    expect(get().lights.key.intensity).not.toBe(1.9);
    get().selectTarget('key');
    get().setStripValue('intensity', 1.9);
    expect(get().lights.key.intensity).toBe(1.9);
  });

  it('toggles Value and Posterize mutually exclusively and updates posterize steps', () => {
    const { get } = setup();
    expect(get().viewMode).toBe('color');
    expect(get().posterizeSteps).toBe(4);

    get().toggleViewMode('value');
    expect(get().viewMode).toBe('value');

    get().toggleViewMode('posterize');
    expect(get().viewMode).toBe('posterize');

    get().toggleViewMode('posterize');
    expect(get().viewMode).toBe('color');

    get().toggleViewMode('value');
    expect(get().viewMode).toBe('value');
    get().toggleViewMode('value');
    expect(get().viewMode).toBe('color');

    get().setPosterizeSteps(3);
    expect(get().posterizeSteps).toBe(3);
    get().setPosterizeSteps(5);
    expect(get().posterizeSteps).toBe(5);
  });
});

describe('light ramp', () => {
  it('picks a ramp swatch as a direct color, sets activeRampIndex, and syncs to CSP', () => {
    const { get, bridge } = setup();
    get().toggleLiveSync();
    const originalBase = get().materials[0].baseColor;
    expect(get().activeRampIndex).toBeNull();

    get().pickRampSwatch(2, RED);
    expect(get().activeRampIndex).toBe(2);
    expect(get().activeTarget).toBe('direct');
    expect(get().currentColor).toEqual(RED);
    expect(get().materials[0].baseColor).toEqual(originalBase);
    expect(bridge.pushColor).toHaveBeenCalledTimes(1);
    expect(bridge.pushColor.mock.lastCall![0]).toEqual(RED);
    expect(bridge.broadcastPickerColor).toHaveBeenCalledTimes(1);
  });

  it('updates previousColor across consecutive ramp swatch clicks', () => {
    const { get } = setup();
    const start = get().currentColor;
    get().pickRampSwatch(0, RED);
    expect(get().previousColor).toEqual(start);
    expect(get().currentColor).toEqual(RED);

    get().pickRampSwatch(3, BLUE);
    expect(get().previousColor).toEqual(RED);
    expect(get().currentColor).toEqual(BLUE);

    get().restorePreviousColor();
    expect(get().currentColor).toEqual(RED);
    expect(get().activeRampIndex).toBeNull();
  });

  it('clears activeRampIndex on non-ramp edits, target switches, scene changes, and external colors', () => {
    const actions: [string, (get: ReturnType<typeof setup>['get']) => void][] = [
      ['applyColorToActiveTarget', (get) => get().applyColorToActiveTarget(BLUE, { commit: true })],
      ['applyValue', (get) => get().applyValue(0.5, BLUE, true)],
      ['applySliderColor', (get) => get().applySliderColor(BLUE, 220, true)],
      ['sampleColor', (get) => get().sampleColor(BLUE, true)],
      ['pickMix', (get) => get().pickMix(BLUE)],
      ['restorePreviousColor', (get) => get().restorePreviousColor()],
      ['selectTarget', (get) => get().selectTarget('key')],
      ['selectMaterial', (get) => get().selectMaterial(1)],
      ['swapMaterials', (get) => get().swapMaterials()],
      ['choosePreset', (get) => get().choosePreset(2)],
      ['receiveCspColor', (get) => get().receiveCspColor(BLUE)],
      ['receivePopupColor', (get) => get().receivePopupColor({ source: 'popup', ...BLUE })],
      ['receiveBaseColor', (get) => get().receiveBaseColor(BLUE)],
      ['setBaseToCurrent', (get) => get().setBaseToCurrent()],
      ['setStripValue', (get) => get().setStripValue('gloss', 0.8)],
      ['setKeyPos', (get) => get().setKeyPos({ x: 0.2, y: 0.3, z: 0.9 })],
      ['setRim', (get) => get().setRim(0.5, { x: 0.8, y: 0.4, z: -0.2 })],
      ['toggleViewMode', (get) => get().toggleViewMode('value')],
      ['setPosterizeSteps', (get) => get().setPosterizeSteps(3)],
    ];

    for (const [name, run] of actions) {
      const { get } = setup();
      get().pickRampSwatch(1, RED);
      expect(get().activeRampIndex, name).toBe(1);
      run(get);
      expect(get().activeRampIndex, name).toBeNull();
    }
  });
});

describe('connection button', () => {
  it('scans, waits while busy, and opens Settings once connected', () => {
    const { get, bridge } = setup();
    get().connectOrOpenSettings();
    expect(bridge.scanAndConnect).toHaveBeenCalledTimes(1);
    get().receiveCspStatus({ state: 'scanning' });
    get().connectOrOpenSettings();
    get().receiveCspStatus({ state: 'connected', host: '10.0.0.2', port: 1 });
    get().connectOrOpenSettings();
    expect(bridge.scanAndConnect).toHaveBeenCalledTimes(1);
    expect(bridge.openSettingsWindow).toHaveBeenCalledWith('connection');
  });
});
