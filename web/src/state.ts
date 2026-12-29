import type { RGB } from './color/conversions';
import type { MixerCorners } from './color/mixer';
import type { LumaPaletteMode } from './color/oklabSlice';

export type LightId = 'key' | 'sky' | 'back' | 'rim';
export type ColorTarget =
  | 'base'
  | 'spec'
  | 'sss'
  | 'key'
  | 'sky'
  | 'back'
  | 'rim'
  | 'cornerTL'
  | 'cornerTR'
  | 'cornerBL'
  | 'cornerBR'
  | 'direct';

export type ModelType = 'sphere' | 'planar';
export type ViewportViewMode = 'color' | 'value' | 'posterize';
export type PosterizeSteps = 3 | 4 | 5;
export type WheelShape = 'triangle' | 'square';
export type PickerMode = 'wheel' | 'luma';

interface LightConfig {
  color: RGB;
  intensity: number; // 0..2
  spread: number;    // 0.1..1.0 (wrap / softness)
}

export const DEFAULT_SSS_COLOR: RGB = { r: 220, g: 72, b: 48 };
export const DEFAULT_SSS_STRENGTH = 0;

export interface MaterialConfig {
  baseColor: RGB;
  specColor: RGB;
  gloss: number; // 0..1
  sssColor: RGB;
  sssStrength: number; // 0..1
}

export interface LightRig {
  key: LightConfig;
  sky: LightConfig;
  back: LightConfig;
  rim: LightConfig;
  // Key light normalized world-space direction (legacy presets omit z)
  keyPos: { x: number; y: number; z?: number };
  // Rim/back light angle in radians around the perimeter
  rimAngle: number;
  // Rim light normalized world-space direction (optional for legacy presets)
  rimDir?: { x: number; y: number; z: number };
}

interface MaterialPreset {
  name: string;
  material: MaterialConfig;
  lights: LightRig;
}

export interface AppState {
  activeTarget: ColorTarget;
  activeRampIndex: number | null;
  activeMaterialSlot: 0 | 1; // Mat 1 / Mat 2
  materials: [MaterialConfig, MaterialConfig];
  lights: LightRig;
  /** Currently picked/edited color (synced with sliders, wheel, and CSP) */
  currentColor: RGB;
  /** Hue in degrees, kept through grays, whose RGB holds none. */
  hueCache: number;
  /** HSV saturation (0..100), kept through black, whose RGB holds none. */
  saturationCache: number;
  wheelShape: WheelShape;
  lumaMode: LumaPaletteMode;
  chromaticLumaSlider: boolean;
  lockedOklabL: number;
  liveSync: boolean;
  blurViewport: boolean;
  viewMode: ViewportViewMode;
  posterizeSteps: PosterizeSteps;
  model: ModelType;
  /** An imported model is displayed instead of the built-in `model`. */
  customModelActive: boolean;
  modelRotation: { yaw: number; pitch: number };
  mixerCorners: MixerCorners;
  selectedPresetIndex: number;
  presets: (MaterialPreset | null)[];
}

export function getActiveMaterial(
  state: Pick<AppState, 'materials' | 'activeMaterialSlot'>
): MaterialConfig {
  return state.materials[state.activeMaterialSlot];
}

export function getTargetColor(
  state: Pick<
    AppState,
    'materials' | 'activeMaterialSlot' | 'lights' | 'mixerCorners' | 'currentColor'
  >,
  target: ColorTarget
): RGB {
  switch (target) {
    case 'base': return getActiveMaterial(state).baseColor;
    case 'spec': return getActiveMaterial(state).specColor;
    case 'sss': return getActiveMaterial(state).sssColor;
    case 'key': return state.lights.key.color;
    case 'sky': return state.lights.sky.color;
    case 'back': return state.lights.back.color;
    case 'rim': return state.lights.rim.color;
    case 'cornerTL': return state.mixerCorners.tl;
    case 'cornerTR': return state.mixerCorners.tr;
    case 'cornerBL': return state.mixerCorners.bl;
    case 'cornerBR': return state.mixerCorners.br;
    case 'direct': return state.currentColor;
  }
}

/** The built-in model the viewport has to swap to, or null if it already shows the right one. */
export function builtInModelToShow(
  state: Pick<AppState, 'model' | 'customModelActive'>,
  shown: { model: ModelType; isCustom: boolean }
): ModelType | null {
  if (state.customModelActive) return null;
  return shown.isCustom || shown.model !== state.model ? state.model : null;
}

export function cloneRig(rig: LightRig): LightRig {
  return {
    key: { color: { ...rig.key.color }, intensity: rig.key.intensity, spread: rig.key.spread },
    sky: { color: { ...rig.sky.color }, intensity: rig.sky.intensity, spread: rig.sky.spread },
    back: { color: { ...rig.back.color }, intensity: rig.back.intensity, spread: rig.back.spread },
    rim: { color: { ...rig.rim.color }, intensity: rig.rim.intensity, spread: rig.rim.spread },
    keyPos: { ...rig.keyPos },
    rimAngle: rig.rimAngle,
    ...(rig.rimDir ? { rimDir: { ...rig.rimDir } } : {}),
  };
}

export function cloneMaterial(m: MaterialConfig): MaterialConfig {
  return {
    baseColor: { ...m.baseColor },
    specColor: { ...m.specColor },
    gloss: m.gloss,
    sssColor: { ...m.sssColor },
    sssStrength: m.sssStrength,
  };
}

function isRgb(value: unknown): value is RGB {
  if (typeof value !== 'object' || value === null) return false;
  const { r, g, b } = value as Record<string, unknown>;
  return (
    typeof r === 'number' && Number.isFinite(r) &&
    typeof g === 'number' && Number.isFinite(g) &&
    typeof b === 'number' && Number.isFinite(b)
  );
}

export function hydrateMaterial(raw: Partial<MaterialConfig>): MaterialConfig {
  const sssColor = isRgb(raw.sssColor)
    ? { r: raw.sssColor.r, g: raw.sssColor.g, b: raw.sssColor.b }
    : { ...DEFAULT_SSS_COLOR };
  const sssStrength =
    typeof raw.sssStrength === 'number' && Number.isFinite(raw.sssStrength)
      ? Math.min(1, Math.max(0, raw.sssStrength))
      : DEFAULT_SSS_STRENGTH;
  return {
    baseColor: { ...raw.baseColor! },
    specColor: { ...raw.specColor! },
    gloss: raw.gloss ?? 0.5,
    sssColor,
    sssStrength,
  };
}

export function hydratePresets(raw: unknown): (MaterialPreset | null)[] | null {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  return raw.map((slot) => {
    if (slot === null) return null;
    const preset = slot as MaterialPreset;
    return {
      ...preset,
      material: hydrateMaterial(preset.material),
      lights: cloneRig(preset.lights),
    };
  });
}

export function createDefaultPresets(): (MaterialPreset | null)[] {
  const baseRig = (): LightRig => ({
    key: { color: { r: 120, g: 245, b: 210 }, intensity: 1.15, spread: 0.55 },
    sky: { color: { r: 130, g: 165, b: 255 }, intensity: 0.55, spread: 0.8 },
    back: { color: { r: 235, g: 75, b: 145 }, intensity: 0.75, spread: 0.55 },
    rim: { color: { r: 255, g: 130, b: 190 }, intensity: 0.9, spread: 0.4 },
    keyPos: { x: -0.35, y: 0.42 },
    rimAngle: -0.65,
  });

  return [
    {
      name: 'Violet Mint',
      material: {
        baseColor: { r: 128, g: 82, b: 205 },
        specColor: { r: 155, g: 255, b: 195 },
        gloss: 0.42,
        sssColor: { ...DEFAULT_SSS_COLOR },
        sssStrength: DEFAULT_SSS_STRENGTH,
      },
      lights: baseRig(),
    },
    {
      name: 'Neon Rose',
      material: {
        baseColor: { r: 168, g: 76, b: 186 },
        specColor: { r: 255, g: 190, b: 240 },
        gloss: 0.58,
        sssColor: { ...DEFAULT_SSS_COLOR },
        sssStrength: DEFAULT_SSS_STRENGTH,
      },
      lights: {
        ...baseRig(),
        key: { color: { r: 255, g: 190, b: 245 }, intensity: 1.2, spread: 0.5 },
        rim: { color: { r: 110, g: 225, b: 255 }, intensity: 0.85, spread: 0.45 },
      },
    },
    {
      name: 'Aqua Studio',
      material: {
        baseColor: { r: 58, g: 148, b: 210 },
        specColor: { r: 185, g: 255, b: 255 },
        gloss: 0.65,
        sssColor: { ...DEFAULT_SSS_COLOR },
        sssStrength: DEFAULT_SSS_STRENGTH,
      },
      lights: {
        ...baseRig(),
        key: { color: { r: 160, g: 250, b: 255 }, intensity: 1.25, spread: 0.5 },
        back: { color: { r: 50, g: 95, b: 220 }, intensity: 0.65, spread: 0.6 },
        rim: { color: { r: 110, g: 255, b: 190 }, intensity: 0.75, spread: 0.4 },
      },
    },
    {
      name: 'Cobalt Dusk',
      material: {
        baseColor: { r: 78, g: 108, b: 212 },
        specColor: { r: 190, g: 225, b: 255 },
        gloss: 0.5,
        sssColor: { ...DEFAULT_SSS_COLOR },
        sssStrength: DEFAULT_SSS_STRENGTH,
      },
      lights: {
        ...baseRig(),
        key: { color: { r: 195, g: 230, b: 255 }, intensity: 1.1, spread: 0.6 },
        back: { color: { r: 140, g: 75, b: 195 }, intensity: 0.7, spread: 0.6 },
        rim: { color: { r: 255, g: 155, b: 180 }, intensity: 0.65, spread: 0.45 },
      },
    },
    {
      name: 'Warm Gold',
      material: {
        baseColor: { r: 214, g: 168, b: 92 },
        specColor: { r: 255, g: 245, b: 200 },
        gloss: 0.55,
        sssColor: { ...DEFAULT_SSS_COLOR },
        sssStrength: DEFAULT_SSS_STRENGTH,
      },
      lights: {
        ...baseRig(),
        key: { color: { r: 255, g: 235, b: 175 }, intensity: 1.2, spread: 0.55 },
        sky: { color: { r: 145, g: 170, b: 220 }, intensity: 0.45, spread: 0.75 },
        back: { color: { r: 165, g: 92, b: 48 }, intensity: 0.6, spread: 0.6 },
        rim: { color: { r: 255, g: 210, b: 120 }, intensity: 0.7, spread: 0.45 },
      },
    },
    {
      name: 'Skin Daylight',
      material: {
        baseColor: { r: 222, g: 166, b: 142 },
        specColor: { r: 255, g: 232, b: 220 },
        gloss: 0.28,
        sssColor: { r: 218, g: 68, b: 44 },
        sssStrength: 0.45,
      },
      lights: {
        ...baseRig(),
        key: { color: { r: 255, g: 242, b: 218 }, intensity: 1.15, spread: 0.65 },
        sky: { color: { r: 135, g: 182, b: 255 }, intensity: 0.55, spread: 0.85 },
        back: { color: { r: 186, g: 102, b: 96 }, intensity: 0.55, spread: 0.65 },
        rim: { color: { r: 255, g: 214, b: 176 }, intensity: 0.6, spread: 0.45 },
      },
    },
  ];
}

export function createInitialState(): AppState {
  const presets = createDefaultPresets();
  const first = presets[0]!;
  return {
    activeTarget: 'base',
    activeRampIndex: null,
    activeMaterialSlot: 0,
    materials: [
      cloneMaterial(first.material),
      {
        baseColor: { r: 168, g: 64, b: 178 },
        specColor: { r: 255, g: 210, b: 255 },
        gloss: 0.62,
        sssColor: { ...DEFAULT_SSS_COLOR },
        sssStrength: DEFAULT_SSS_STRENGTH,
      },
    ],
    lights: cloneRig(first.lights),
    currentColor: { ...first.material.baseColor },
    hueCache: 262,
    saturationCache: 60,
    wheelShape: 'triangle',
    lumaMode: 'focused',
    chromaticLumaSlider: true,
    lockedOklabL: 0.55,
    liveSync: true,
    blurViewport: false,
    viewMode: 'color',
    posterizeSteps: 4,
    model: 'sphere',
    customModelActive: false,
    modelRotation: { yaw: 0, pitch: 0 },
    mixerCorners: {
      tl: { r: 255, g: 196, b: 140 },
      tr: { r: 72, g: 202, b: 208 },
      bl: { r: 110, g: 28, b: 62 },
      br: { r: 30, g: 50, b: 120 },
    },
    selectedPresetIndex: 0,
    presets,
  };
}
