import type { LightRig, MaterialConfig, PosterizeSteps, ViewportViewMode } from '../state';
import { type RGB, clamp, rgbToNormalized } from './conversions';
import { applyViewMode } from './viewMode';

export type LightRampLabel = 'Highlight' | 'Lit' | 'Terminator' | 'Core Shadow' | 'Bounce';

export interface LightRampSwatch {
  label: LightRampLabel;
  rgb: RGB;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

type Color3 = [number, number, number];

const CAMERA_V: Vec3 = { x: 0, y: 0, z: 1 };
const UP: Vec3 = { x: 0, y: 1, z: 0 };

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function normalize(v: Vec3, fallback: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (!Number.isFinite(len) || len < 1e-6) return { ...fallback };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function softplus(x: number, sigma: number): number {
  const s = Math.max(sigma, 1e-4);
  const t = x / s;
  return s * (Math.max(t, 0) + Math.log(1 + Math.exp(-Math.abs(t))));
}

function toLinear(rgb: RGB): Color3 {
  const [r, g, b] = rgbToNormalized(rgb);
  return [
    Math.max(r, 0) ** 2.2,
    Math.max(g, 0) ** 2.2,
    Math.max(b, 0) ** 2.2,
  ];
}

function softToneMapAndSrgb(linear: Color3): RGB {
  const out = linear.map((x) => {
    const safe = Number.isFinite(x) ? Math.max(x, 0) : 0;
    const mapped = safe / (1 + safe * 0.24);
    const srgb = clamp(mapped, 0, 1) ** (1 / 2.2);
    return Math.round(clamp(srgb * 255, 0, 255));
  });
  return { r: out[0], g: out[1], b: out[2] };
}

function getWorldKeyDir(lights: LightRig): Vec3 {
  const kx = Number.isFinite(lights.keyPos.x) ? lights.keyPos.x : 0;
  const ky = Number.isFinite(lights.keyPos.y) ? lights.keyPos.y : 0;
  const kz =
    lights.keyPos.z !== undefined && Number.isFinite(lights.keyPos.z)
      ? lights.keyPos.z
      : Math.sqrt(Math.max(0.06, 1 - clamp(kx * kx + ky * ky, 0, 0.94)));
  return normalize({ x: kx, y: ky, z: kz }, CAMERA_V);
}

function getWorldRimDir(lights: LightRig): Vec3 {
  if (lights.rimDir) {
    return normalize(
      {
        x: Number.isFinite(lights.rimDir.x) ? lights.rimDir.x : 0,
        y: Number.isFinite(lights.rimDir.y) ? lights.rimDir.y : 0,
        z: Number.isFinite(lights.rimDir.z) ? lights.rimDir.z : -0.22,
      },
      { x: 0.8, y: -0.5, z: -0.22 }
    );
  }
  const angle = Number.isFinite(lights.rimAngle) ? lights.rimAngle : -0.65;
  return normalize({ x: Math.cos(angle), y: Math.sin(angle), z: -0.22 }, { x: 1, y: 0, z: -0.22 });
}

function getWorldBackDir(Lkey: Vec3, Lrim: Vec3): Vec3 {
  return normalize(
    {
      x: -Lkey.x * 0.85 + Lrim.x * 0.35,
      y: -Lkey.y * 0.5 - 0.45,
      z: -Lkey.z * 0.25 + 0.15,
    },
    { x: 0, y: -1, z: 0 }
  );
}

/** Unit vector perpendicular to `Lkey` lying on the horizontal plane (y = 0) when possible. */
function horizontalTangent(Lkey: Vec3): Vec3 {
  const raw = cross(UP, Lkey);
  const len = Math.hypot(raw.x, raw.y, raw.z);
  if (len < 1e-4) return { x: 1, y: 0, z: 0 };
  const t = { x: raw.x / len, y: raw.y / len, z: raw.z / len };
  return t.z < 0 ? scale(t, -1) : t;
}

/** Unit vector perpendicular to `Lkey` pointing away from `V`. */
function tangentAwayFromView(Lkey: Vec3, fallback: Vec3): Vec3 {
  const vPerp = sub(CAMERA_V, scale(Lkey, dot(CAMERA_V, Lkey)));
  const len = Math.hypot(vPerp.x, vPerp.y, vPerp.z);
  if (len < 1e-4) return fallback;
  return { x: -vPerp.x / len, y: -vPerp.y / len, z: -vPerp.z / len };
}

/** Unit vector perpendicular to `Lkey` pointing upward to keep core shadow off the ground bounce. */
function upwardTangent(Lkey: Vec3, fallback: Vec3): Vec3 {
  const uPerp = sub(UP, scale(Lkey, dot(UP, Lkey)));
  const len = Math.hypot(uPerp.x, uPerp.y, uPerp.z);
  if (len < 1e-4) return fallback;
  return { x: uPerp.x / len, y: uPerp.y / len, z: uPerp.z / len };
}

interface PreparedScene {
  albedo: Color3;
  specTint: Color3;
  scatterProfile: Color3;
  sssLin: Color3;
  gloss: number;
  sssStrength: number;
  Lkey: Vec3;
  keyLin: Color3;
  keyIntensity: number;
  keySpread: number;
  skyLin: Color3;
  skyIntensity: number;
  skySpread: number;
  Lback: Vec3;
  backLin: Color3;
  backIntensity: number;
  backSpread: number;
  Lrim: Vec3;
  rimLin: Color3;
  rimIntensity: number;
  rimSpread: number;
}

function evaluateSurface(scene: PreparedScene, N: Vec3, V: Vec3, shadowVis = 1.0): RGB {
  const {
    albedo,
    specTint,
    scatterProfile,
    sssLin: scatterTint,
    gloss,
    sssStrength,
    Lkey,
    keyLin,
    keyIntensity,
    keySpread,
    skyLin,
    skyIntensity,
    skySpread,
    Lback,
    backLin,
    backIntensity,
    backSpread,
    Lrim,
    rimLin,
    rimIntensity,
    rimSpread,
  } = scene;

  // 1. Key Light (diffuse + energy-conserving RGB-wrap SSS + GGX specular)
  const ndlRaw = dot(N, Lkey);
  const wrap = clamp(keySpread * 0.42, 0, 0.42);
  const ndlWrap = Math.max((ndlRaw + wrap) / (1 + wrap), 0);
  const keyTerm = ndlWrap * smoothstep(-wrap - 0.08, -wrap + 0.22, ndlRaw);
  const safeShadowVis = Number.isFinite(shadowVis) ? clamp(shadowVis, 0, 1) : 1;
  const s = clamp(sssStrength, 0, 1);

  const H = normalize(add(Lkey, V), N);
  const ndh = Math.max(dot(N, H), 0);
  const ndv = Math.max(dot(N, V), 0.001);
  const ndlPos = Math.max(ndlRaw, 0);
  const rough = mix(0.88, 0.12, clamp(gloss, 0, 1));
  const a = rough * rough;
  const a2 = a * a;
  const denom = ndh * ndh * (a2 - 1) + 1;
  const D = a2 / (Math.PI * denom * denom + 1e-5);
  const k = (rough + 1) * (rough + 1) * 0.125;
  const Gv = ndv / (ndv * (1 - k) + k);
  const Gl = ndlPos / (ndlPos * (1 - k) + k);
  const F = mix(0.03, 0.85, (1 - Math.max(dot(H, V), 0)) ** 5);
  const specBrdf = (D * Gv * Gl * F) / (4 * ndv * ndlPos + 0.001);
  const specScale = specBrdf * ndlPos * safeShadowVis * keyIntensity * mix(0.14, 1.15, clamp(gloss, 0, 1));

  // View-dependent backlit transmission (Barré-Brisebois / Frostbite single-pass translucency)
  const backLightDir = normalize(add(Lkey, scale(N, 0.45)), Lkey);
  const transKey = clamp(dot(V, scale(backLightDir, -1)), 0, 1) ** 3;
  const thinMask = Math.max(1 - ndv, 0) ** 1.8 * (1 - smoothstep(-0.35, 0.25, ndlRaw));

  // 2. Sky Light (upper-hemisphere dome)
  const skyHemi = smoothstep(-0.55, 0.92, N.y);
  const skyExp = mix(2.0, 0.65, clamp(skySpread, 0, 1));
  const ndlSky = skyHemi ** skyExp;

  // 3. Ground / Back Bounce Light
  const groundBand = smoothstep(0.08, -0.58, N.y);
  const dirBounce =
    clamp(dot(N, Lback) * 0.5 + 0.5, 0, 1) ** mix(3.2, 1.25, clamp(backSpread, 0, 1));
  const bounceMask = mix(groundBand, dirBounce, 0.42);
  const corePreserve = mix(1.0, 0.35, keyTerm * safeShadowVis);

  // 4. Rim Light (Fresnel grazing edge)
  const fresnel =
    (1 - clamp(dot(N, V), 0, 1)) ** mix(3.6, 1.45, clamp(rimSpread, 0, 1));
  const rimDirMask = smoothstep(-0.35, 0.65, dot(N, Lrim));

  const baseSigma = 0.05 + wrap * 0.22;
  const linear: Color3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const sigma = baseSigma + scatterProfile[i] * (s * 0.34);
    const sssDiffTerm = softplus(ndlRaw, sigma) / (1 + sigma * 0.35);
    const shadowRgb = Math.max(safeShadowVis, 1e-4) ** mix(1, 1 - scatterTint[i] * 0.55, s);
    const diffFactor =
      s === 0 ? keyTerm * safeShadowVis : mix(keyTerm * safeShadowVis, sssDiffTerm * shadowRgb, s);
    const keyDiff = albedo[i] * keyLin[i] * diffFactor * keyIntensity * 0.92;
    const sssBack = albedo[i] * scatterTint[i] * keyLin[i] * transKey * thinMask * keyIntensity * s * 1.1;
    const keySpec = specTint[i] * keyLin[i] * specScale;
    const skyDiff = albedo[i] * skyLin[i] * ndlSky * skyIntensity * 0.58;
    const bounceTint = mix(albedo[i] * backLin[i], backLin[i] * 0.55, 0.38);
    const backDiff = bounceTint * bounceMask * corePreserve * backIntensity * 0.92;
    const rimContrib = rimLin[i] * fresnel * rimDirMask * rimIntensity * 1.25;
    const ambient = albedo[i] * 0.095;
    linear[i] = ambient + keyDiff + sssBack + keySpec + skyDiff + backDiff + rimContrib;
  }

  return softToneMapAndSrgb(linear);
}

/**
 * Analytically evaluates 5 canonical light-to-shadow swatches matching `viewport3d.ts`'s
 * fragment shader, with zero WebGL readbacks.
 */
export function computeLightRamp(
  material: MaterialConfig,
  lights: LightRig,
  viewMode: ViewportViewMode,
  posterizeSteps: PosterizeSteps,
  shadowVis = 1.0
): LightRampSwatch[] {
  const Lkey = getWorldKeyDir(lights);
  const Lrim = getWorldRimDir(lights);
  const Lback = getWorldBackDir(Lkey, Lrim);

  const [sr, sg, sb] = rgbToNormalized(material.sssColor);
  const scene: PreparedScene = {
    albedo: toLinear(material.baseColor),
    specTint: toLinear(material.specColor),
    scatterProfile: [clamp(sr, 0, 1), clamp(sg, 0, 1), clamp(sb, 0, 1)],
    sssLin: toLinear(material.sssColor),
    gloss: clamp(material.gloss, 0, 1),
    sssStrength: clamp(material.sssStrength, 0, 1),
    Lkey,
    keyLin: toLinear(lights.key.color),
    keyIntensity: Math.max(0, lights.key.intensity),
    keySpread: clamp(lights.key.spread, 0, 1),
    skyLin: toLinear(lights.sky.color),
    skyIntensity: Math.max(0, lights.sky.intensity),
    skySpread: clamp(lights.sky.spread, 0, 1),
    Lback,
    backLin: toLinear(lights.back.color),
    backIntensity: Math.max(0, lights.back.intensity),
    backSpread: clamp(lights.back.spread, 0, 1),
    Lrim,
    rimLin: toLinear(lights.rim.color),
    rimIntensity: Math.max(0, lights.rim.intensity),
    rimSpread: clamp(lights.rim.spread, 0, 1),
  };

  const tHoriz = horizontalTangent(Lkey);
  const tAwayV = tangentAwayFromView(Lkey, tHoriz);
  const tUp = upwardTangent(Lkey, tHoriz);

  // 1. Highlight: aligned with half-vector H = normalize(Lkey + V)
  const nHighlight = normalize(add(Lkey, CAMERA_V), tHoriz);

  // 2. Lit: diffuse-dominant angle facing Key with slight tilt away from specular peak
  const nLit = normalize(add(scale(Lkey, 0.88), scale(tAwayV, 0.475)), Lkey);

  // 3. Terminator: grazing Key (dot(N, Lkey) ≈ 0.05) on the horizontal plane so SSS peaks cleanly
  const termSin = Math.sqrt(1 - 0.05 * 0.05);
  const nTerminator = normalize(add(scale(Lkey, 0.05), scale(tHoriz, termSin)), tHoriz);

  // 4. Core Shadow: turned away from Key (dot(N, Lkey) ≈ -0.65), tilted slightly upward for minimal bounce
  const coreSin = Math.sqrt(1 - 0.65 * 0.65);
  const nCore = normalize(add(scale(Lkey, -0.65), scale(tUp, coreSin)), scale(Lkey, -1));

  // 5. Bounce: underside/back-facing normal tilted toward -Y, Lback, and Lrim with grazing Fresnel
  const nBounce = normalize(
    add(add(scale(Lback, 0.55), { x: 0, y: -0.65, z: 0 }), scale(Lrim, 0.35)),
    { x: 0, y: -1, z: 0 }
  );

  const samples: [LightRampLabel, Vec3, Vec3][] = [
    ['Highlight', nHighlight, CAMERA_V],
    ['Lit', nLit, CAMERA_V],
    ['Terminator', nTerminator, nTerminator],
    ['Core Shadow', nCore, nCore],
    ['Bounce', nBounce, CAMERA_V],
  ];

  return samples.map(([label, N, V]) => ({
    label,
    rgb: applyViewMode(evaluateSurface(scene, N, V, shadowVis), viewMode, posterizeSteps),
  }));
}
