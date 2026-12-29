import { scaleKindFor } from '../color/valueScale';
import { COMPACT_TABS, type PickerTab, lightOfTarget } from '../pickerTabs';
import { getActiveMaterial } from '../state';
import type { AppData, NumberMode } from './appStore';

/** Null while none of `tabs` is open, so opening one counts as a change and paints. */
const onTabs =
  <T>(tabs: readonly PickerTab[], select: (state: AppData) => T) =>
  (state: AppData): T | null =>
    tabs.includes(state.view.tab) ? select(state) : null;

export const selectGloss = (s: AppData) => getActiveMaterial(s).gloss;
export const selectSssStrength = (s: AppData) => getActiveMaterial(s).sssStrength;

/** Null while no light is selected and the strip shows Gloss. */
const selectOfLight = (prop: 'intensity' | 'spread') => (s: AppData) => {
  const light = lightOfTarget(s.activeTarget);
  return light && s.lights[light][prop];
};
export const selectIntensity = selectOfLight('intensity');
export const selectSpread = selectOfLight('spread');

export const selectSwatch = (s: AppData) => ({
  currentColor: s.currentColor,
  previousColor: s.previousColor,
});

export const selectCurrentColor = (s: AppData) => ({ currentColor: s.currentColor });

export const selectLockedL = (s: AppData) => s.lockedOklabL;

export const selectViewport = (s: AppData) => ({
  materials: s.materials,
  activeMaterialSlot: s.activeMaterialSlot,
  lights: s.lights,
  modelRotation: s.modelRotation,
  model: s.model,
  customModelActive: s.customModelActive,
  importCount: s.importCount,
  blurViewport: s.blurViewport,
  viewMode: s.viewMode,
  posterizeSteps: s.posterizeSteps,
});

export const selectLightRamp = (s: AppData) => ({
  materials: s.materials,
  activeMaterialSlot: s.activeMaterialSlot,
  lights: s.lights,
  viewMode: s.viewMode,
  posterizeSteps: s.posterizeSteps,
});

export const selectWheel = onTabs(['wheel'], (s) => ({
  currentColor: s.currentColor,
  hueCache: s.hueCache,
  saturationCache: s.saturationCache,
  wheelShape: s.wheelShape,
  stageSize: s.stageSize,
}));

export const selectPalette = onTabs(['luma'], (s) => ({
  currentColor: s.currentColor,
  lockedOklabL: s.lockedOklabL,
  lumaMode: s.lumaMode,
  stageSize: s.stageSize,
}));

export const selectPaletteScale = onTabs(['luma'], (s) => ({
  currentColor: s.currentColor,
  lockedOklabL: s.lockedOklabL,
  kind: scaleKindFor(s.lumaMode, s.chromaticLumaSlider),
}));

export const selectValueScale = onTabs(COMPACT_TABS, (s) => ({
  currentColor: s.currentColor,
  lockedOklabL: s.lockedOklabL,
  kind: 'chroma' as const,
}));

const sliderColor = (s: AppData) => ({ currentColor: s.currentColor, hueCache: s.hueCache });
/** The sliders next to the wheel, mixer and presets, where one group shows at a time. */
const selectNumbers = (numbers: NumberMode) =>
  onTabs(COMPACT_TABS, (s) => (s.numbers === numbers ? sliderColor(s) : null));
export const selectHslSliders = selectNumbers('hsl');
export const selectRgbSliders = selectNumbers('rgb');

export const selectMixer = onTabs(['mixer'], (s) => s.mixerCorners);

/** Null for an empty slot too, which has nothing to draw. */
export const selectPreset = (index: number) => onTabs(['presets'], (s) => s.presets[index]);
