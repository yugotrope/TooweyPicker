import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SSS_COLOR,
  DEFAULT_SSS_STRENGTH,
  builtInModelToShow,
  cloneMaterial,
  createDefaultPresets,
  createInitialState,
  getActiveMaterial,
  getTargetColor,
  hydratePresets,
} from '../state';

describe('state selectors', () => {
  it('uses the material of the active slot', () => {
    const state = createInitialState();
    expect(getActiveMaterial(state)).toBe(state.materials[0]);
    state.activeMaterialSlot = 1;
    expect(getActiveMaterial(state)).toBe(state.materials[1]);
  });

  it('leaves a custom model even when the clicked built-in was already selected', () => {
    const custom = { model: 'sphere', isCustom: true } as const;
    expect(builtInModelToShow({ model: 'sphere', customModelActive: true }, custom)).toBeNull();
    expect(builtInModelToShow({ model: 'sphere', customModelActive: false }, custom)).toBe('sphere');
    expect(builtInModelToShow({ model: 'planar', customModelActive: false }, custom)).toBe('planar');
  });

  it('swaps built-in models only when they differ', () => {
    const sphere = { model: 'sphere', isCustom: false } as const;
    expect(builtInModelToShow({ model: 'sphere', customModelActive: false }, sphere)).toBeNull();
    expect(builtInModelToShow({ model: 'planar', customModelActive: false }, sphere)).toBe('planar');
  });

  it('reads and clones SSS fields on the active material', () => {
    const state = createInitialState();
    state.materials[0].sssColor = { r: 210, g: 60, b: 40 };
    state.materials[0].sssStrength = 0.55;
    state.materials[1].sssColor = { r: 100, g: 180, b: 90 };
    state.materials[1].sssStrength = 0.25;

    expect(getTargetColor(state, 'sss')).toEqual({ r: 210, g: 60, b: 40 });
    state.activeMaterialSlot = 1;
    expect(getTargetColor(state, 'sss')).toEqual({ r: 100, g: 180, b: 90 });

    const copy = cloneMaterial(state.materials[0]);
    expect(copy).toEqual(state.materials[0]);
    expect(copy.sssColor).not.toBe(state.materials[0].sssColor);
  });

  it('gives Skin Daylight default SSS warmth and leaves other presets at zero', () => {
    const presets = createDefaultPresets();
    for (const preset of presets) {
      expect(preset).not.toBeNull();
      if (preset!.name === 'Skin Daylight') {
        expect(preset!.material.sssColor).toEqual({ r: 218, g: 68, b: 44 });
        expect(preset!.material.sssStrength).toBe(0.45);
      } else {
        expect(preset!.material.sssColor).toEqual(DEFAULT_SSS_COLOR);
        expect(preset!.material.sssStrength).toBe(DEFAULT_SSS_STRENGTH);
      }
    }
  });

  it('hydrates legacy v1.0.2 presets missing SSS fields', () => {
    const legacy = createDefaultPresets().map((preset) => {
      if (!preset) return null;
      const { sssColor: _c, sssStrength: _s, ...legacyMat } = preset.material;
      return { ...preset, material: legacyMat };
    });
    const hydrated = hydratePresets(legacy);
    expect(hydrated).not.toBeNull();
    for (const preset of hydrated!) {
      expect(preset!.material.sssColor).toEqual(DEFAULT_SSS_COLOR);
      expect(preset!.material.sssStrength).toBe(DEFAULT_SSS_STRENGTH);
    }

    const withSss = createDefaultPresets();
    withSss[0]!.material.sssStrength = 1.5;
    withSss[1] = null;
    const clamped = hydratePresets(withSss);
    expect(clamped![0]!.material.sssStrength).toBe(1);
    expect(clamped![1]).toBeNull();
    expect(clamped![5]!.material.sssColor).toEqual({ r: 218, g: 68, b: 44 });
    expect(clamped![5]!.material.sssStrength).toBe(0.45);
    expect(hydratePresets([])).toBeNull();
    expect(hydratePresets(null)).toBeNull();
  });
});
