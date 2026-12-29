import { describe, expect, it } from 'vitest';
import { rgbToOklab } from '../conversions';
import { computeLightRamp } from '../lightRamp';
import { type LightRig, type MaterialConfig, type PosterizeSteps, createDefaultPresets, createInitialState } from '../../state';

function expectValidRgb(rgb: { r: number; g: number; b: number }, label: string) {
  for (const ch of ['r', 'g', 'b'] as const) {
    const v = rgb[ch];
    expect(Number.isFinite(v), `${label}.${ch} finite`).toBe(true);
    expect(Number.isInteger(v), `${label}.${ch} integer`).toBe(true);
    expect(v, `${label}.${ch} >= 0`).toBeGreaterThanOrEqual(0);
    expect(v, `${label}.${ch} <= 255`).toBeLessThanOrEqual(255);
  }
}

describe('computeLightRamp', () => {
  const initial = createInitialState();
  const defaultMaterial = initial.materials[0];
  const defaultLights = initial.lights;

  it('returns 5 ordered swatches with valid 0..255 RGB values', () => {
    const ramp = computeLightRamp(defaultMaterial, defaultLights, 'color', 4);
    expect(ramp.map((s) => s.label)).toEqual([
      'Highlight',
      'Lit',
      'Terminator',
      'Core Shadow',
      'Bounce',
    ]);
    for (const swatch of ramp) {
      expectValidRgb(swatch.rgb, swatch.label);
    }
  });

  it('progresses smoothly in lightness from Highlight down to Core Shadow on default studio lighting', () => {
    for (const preset of createDefaultPresets()) {
      if (!preset) continue;
      const ramp = computeLightRamp(preset.material, preset.lights, 'color', 4);
      const [highlight, lit, terminator, coreShadow] = ramp.map((s) => rgbToOklab(s.rgb).L);
      expect(highlight, `${preset.name}: Highlight > Lit`).toBeGreaterThan(lit);
      expect(lit, `${preset.name}: Lit > Terminator`).toBeGreaterThan(terminator);
      expect(terminator, `${preset.name}: Terminator > Core Shadow`).toBeGreaterThan(coreShadow);
    }
  });

  it('produces finite valid RGB with no NaN across degenerate and extreme light angles', () => {
    const degenerateRigs: LightRig[] = [
      { ...defaultLights, keyPos: { x: 0, y: 0, z: 1 } },
      { ...defaultLights, keyPos: { x: 0, y: 0, z: -1 } },
      { ...defaultLights, keyPos: { x: 0, y: 1, z: 0 } },
      { ...defaultLights, keyPos: { x: 0, y: -1, z: 0 } },
      { ...defaultLights, keyPos: { x: 0, y: 0, z: 0 } },
      { ...defaultLights, keyPos: { x: 1, y: 0, z: 0 }, rimDir: { x: 0, y: 0, z: 0 } },
      { ...defaultLights, keyPos: { x: 2, y: 2 }, rimAngle: Number.NaN },
      {
        ...defaultLights,
        key: { color: { r: 255, g: 255, b: 255 }, intensity: 2, spread: 1 },
        sky: { color: { r: 0, g: 0, b: 0 }, intensity: 0, spread: 0 },
        back: { color: { r: 255, g: 0, b: 128 }, intensity: 2, spread: 0 },
        rim: { color: { r: 255, g: 255, b: 255 }, intensity: 2, spread: 1 },
      },
    ];
    const extremeMaterials: MaterialConfig[] = [
      defaultMaterial,
      { ...defaultMaterial, gloss: 0, sssStrength: 0 },
      { ...defaultMaterial, gloss: 1, sssStrength: 1 },
      { ...defaultMaterial, baseColor: { r: 0, g: 0, b: 0 }, specColor: { r: 0, g: 0, b: 0 } },
      { ...defaultMaterial, baseColor: { r: 255, g: 255, b: 255 }, specColor: { r: 255, g: 255, b: 255 } },
    ];

    for (const rig of degenerateRigs) {
      for (const mat of extremeMaterials) {
        for (const shadowVis of [1, 0]) {
          const ramp = computeLightRamp(mat, rig, 'color', 4, shadowVis);
          expect(ramp).toHaveLength(5);
          for (const swatch of ramp) expectValidRgb(swatch.rgb, swatch.label);
        }
      }
    }
  });

  it('keeps sssStrength = 0 identical to opaque diffuse regardless of sssColor or shadowVis', () => {
    const skin = createDefaultPresets()[5]!;
    for (const shadowVis of [1, 0]) {
      const redTint = computeLightRamp(
        { ...skin.material, sssColor: { r: 255, g: 0, b: 0 }, sssStrength: 0 },
        skin.lights,
        'color',
        4,
        shadowVis
      );
      const blueTint = computeLightRamp(
        { ...skin.material, sssColor: { r: 0, g: 0, b: 255 }, sssStrength: 0 },
        skin.lights,
        'color',
        4,
        shadowVis
      );
      expect(redTint).toEqual(blueTint);
    }
  });

  it('conserves energy on a black base without adding a glowing bounce stripe', () => {
    const darkBase: MaterialConfig = {
      ...defaultMaterial,
      baseColor: { r: 0, g: 0, b: 0 },
      specColor: { r: 0, g: 0, b: 0 },
      sssColor: { r: 255, g: 60, b: 30 },
      sssStrength: 0,
    };
    const keyOnlyLights: LightRig = {
      ...defaultLights,
      sky: { ...defaultLights.sky, intensity: 0 },
      back: { ...defaultLights.back, intensity: 0 },
      rim: { ...defaultLights.rim, intensity: 0 },
    };
    for (const rig of [keyOnlyLights, { ...keyOnlyLights, keyPos: { x: 0, y: 0.2, z: -0.98 } }]) {
      const off = computeLightRamp(darkBase, rig, 'color', 4);
      const full = computeLightRamp({ ...darkBase, sssStrength: 1 }, rig, 'color', 4);
      expect(full).toEqual(off);
      for (const { rgb, label } of full) {
        expect(rgb, label).toEqual({ r: 0, g: 0, b: 0 });
      }
    }
  });

  it('shifts the Terminator swatch warmer while staying darker than Lit with monotonic falloff', () => {
    const skin = createDefaultPresets()[5]!;
    const noSss = computeLightRamp({ ...skin.material, sssStrength: 0 }, skin.lights, 'color', 4);
    const fullSss = computeLightRamp({ ...skin.material, sssStrength: 1 }, skin.lights, 'color', 4);

    const termOff = noSss[2].rgb;
    const termOn = fullSss[2].rgb;
    expect(termOn.r).toBeGreaterThan(termOff.r);
    expect(termOn.g).toBeLessThan(termOff.g);
    expect(termOn.b).toBeLessThan(termOff.b);
    expect(rgbToOklab(termOn).a).toBeGreaterThan(rgbToOklab(termOff).a);

    const [hiL, litL, termL, coreL] = fullSss.map((s) => rgbToOklab(s.rgb).L);
    expect(hiL).toBeGreaterThan(litL);
    expect(litL).toBeGreaterThan(termL);
    expect(termL).toBeGreaterThan(coreL);
  });

  it('never eats the core shadow even at Key 2.0, Spread 100%, SSS 100%', () => {
    const skin = createDefaultPresets()[5]!;
    const extremeKeyOnly: LightRig = {
      ...skin.lights,
      key: { ...skin.lights.key, intensity: 2.0, spread: 1.0 },
      sky: { ...skin.lights.sky, intensity: 0 },
      back: { ...skin.lights.back, intensity: 0 },
      rim: { ...skin.lights.rim, intensity: 0 },
    };
    const off = computeLightRamp({ ...skin.material, sssStrength: 0 }, extremeKeyOnly, 'color', 4);
    const full = computeLightRamp({ ...skin.material, sssStrength: 1 }, extremeKeyOnly, 'color', 4);
    expect(full[3].rgb).toEqual(off[3].rgb);
  });

  it('bleeds warm chromatic scatter into cast shadow penumbras while staying darker than lit', () => {
    const skin = createDefaultPresets()[5]!;
    const keyOnly: LightRig = {
      ...skin.lights,
      sky: { ...skin.lights.sky, intensity: 0 },
      back: { ...skin.lights.back, intensity: 0 },
      rim: { ...skin.lights.rim, intensity: 0 },
    };

    const penumbraOff = computeLightRamp({ ...skin.material, sssStrength: 0 }, keyOnly, 'color', 4, 0.59);
    const penumbraOn = computeLightRamp({ ...skin.material, sssStrength: 1 }, keyOnly, 'color', 4, 0.59);
    const deepOn = computeLightRamp({ ...skin.material, sssStrength: 1 }, keyOnly, 'color', 4, 0.18);

    expect(penumbraOn[1].rgb.r).toBeGreaterThan(penumbraOff[1].rgb.r);
    expect(rgbToOklab(penumbraOn[1].rgb).a).toBeGreaterThan(rgbToOklab(penumbraOff[1].rgb).a);
    expect(rgbToOklab(deepOn[1].rgb).L).toBeLessThan(rgbToOklab(penumbraOn[1].rgb).L);
  });

  it('adds warm backlit transmission when key light is behind the model, and none when front-lit', () => {
    const skin = createDefaultPresets()[5]!;
    const keyOnly: LightRig = {
      ...skin.lights,
      sky: { ...skin.lights.sky, intensity: 0 },
      back: { ...skin.lights.back, intensity: 0 },
      rim: { ...skin.lights.rim, intensity: 0 },
    };
    const backlitRig: LightRig = { ...keyOnly, keyPos: { x: 0, y: 0.2, z: -0.98 } };
    const backlitOff = computeLightRamp({ ...skin.material, sssStrength: 0 }, backlitRig, 'color', 4, 0);
    const backlitOn = computeLightRamp({ ...skin.material, sssStrength: 0.8 }, backlitRig, 'color', 4, 0);

    // Bounce swatch is grazing to CAMERA_V and faces away from backlit key -> receives backlit transmission
    expect(backlitOn[4].rgb.r).toBeGreaterThan(backlitOff[4].rgb.r);

    // Front-lit Bounce swatch has dot(V, -backLightDir) <= 0 -> zero backlit transmission artifact
    const frontLitRig: LightRig = { ...keyOnly, keyPos: { x: 0, y: 0.9, z: 0.43 } };
    const frontOff = computeLightRamp({ ...skin.material, sssStrength: 0 }, frontLitRig, 'color', 4, 0);
    const frontOn = computeLightRamp({ ...skin.material, sssStrength: 0.8 }, frontLitRig, 'color', 4, 0);
    expect(frontOn[4].rgb).toEqual(frontOff[4].rgb);
  });

  it('produces zero-chroma grays when viewMode is value', () => {
    const ramp = computeLightRamp(defaultMaterial, defaultLights, 'value', 4);
    expect(ramp).toHaveLength(5);
    for (const { rgb, label } of ramp) {
      expectValidRgb(rgb, label);
      expect(rgb.r, label).toBe(rgb.g);
      expect(rgb.g, label).toBe(rgb.b);
    }
  });

  it('quantizes lightness cleanly when viewMode is posterize', () => {
    for (const steps of [3, 4, 5] as PosterizeSteps[]) {
      const ramp = computeLightRamp(defaultMaterial, defaultLights, 'posterize', steps);
      const allowedCenters = Array.from({ length: steps }, (_, i) => (i + 0.5) / steps);
      for (const { rgb, label } of ramp) {
        expectValidRgb(rgb, label);
        const L = rgbToOklab(rgb).L;
        const nearest = Math.min(...allowedCenters.map((c) => Math.abs(L - c)));
        expect(nearest, `${label} (${steps} steps)`).toBeLessThan(0.02);
      }
    }
  });
});
