import { describe, expect, it } from 'vitest';
import { builtInModelToShow, createInitialState, getActiveMaterial } from '../state';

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
});
