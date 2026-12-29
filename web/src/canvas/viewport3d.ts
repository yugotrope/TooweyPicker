import * as THREE from 'three';
import { type RGB, clamp, rgbToCss, rgbToNormalized } from '../color/conversions';
import {
  type AppState,
  type LightRig,
  type MaterialConfig,
  type ModelType,
  type PosterizeSteps,
  type ViewportViewMode,
  builtInModelToShow,
  getActiveMaterial,
} from '../state';
import { buildModelGroup, loadModelFromFile, loadModelFromUrl } from './models';

const VERTEX_SHADER = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>

  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vec3 transformedNormal = normalMatrix * normal;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPosition.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
    #include <shadowmap_vertex>
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>

  varying vec3 vNormal;
  varying vec3 vViewDir;

  uniform vec3 uBaseColor;
  uniform vec3 uSpecColor;
  uniform float uGloss;
  uniform vec3 uSssColor;
  uniform float uSssStrength;

  uniform vec3 uKeyDir;
  uniform vec3 uKeyColor;
  uniform float uKeyIntensity;
  uniform float uKeySpread;

  uniform vec3 uSkyColor;
  uniform float uSkyIntensity;
  uniform float uSkySpread;

  uniform vec3 uBackDir;
  uniform vec3 uBackColor;
  uniform float uBackIntensity;
  uniform float uBackSpread;

  uniform vec3 uRimDir;
  uniform vec3 uRimColor;
  uniform float uRimIntensity;
  uniform float uRimSpread;

  uniform int uViewMode;
  uniform float uPosterizeSteps;

  vec3 toLinear(vec3 c) {
    return pow(max(c, vec3(0.0)), vec3(2.2));
  }

  vec3 toSrgb(vec3 c) {
    return pow(clamp(c, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));
  }

  vec3 softToneMap(vec3 x) {
    return x / (vec3(1.0) + x * 0.24);
  }

  float srgbChannelToLinear(float c) {
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
  }

  float linearChannelToSrgb(float c) {
    float clamped = clamp(c, 0.0, 1.0);
    return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * pow(clamped, 1.0 / 2.4) - 0.055;
  }

  float cbrtSafe(float x) {
    return x <= 0.0 ? 0.0 : pow(x, 1.0 / 3.0);
  }

  vec3 srgbToOklab(vec3 srgb) {
    vec3 c = clamp(srgb, vec3(0.0), vec3(1.0));
    float lr = srgbChannelToLinear(c.r);
    float lg = srgbChannelToLinear(c.g);
    float lb = srgbChannelToLinear(c.b);

    float l = cbrtSafe(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    float m = cbrtSafe(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    float s = cbrtSafe(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

    return vec3(
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    );
  }

  vec3 oklabToLinearRgb(vec3 lab) {
    float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
    float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
    float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;

    float l = l_ * l_ * l_;
    float m = m_ * m_ * m_;
    float s = s_ * s_ * s_;

    return vec3(
      +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    );
  }

  bool inLinearGamut(vec3 rgb, float eps) {
    return rgb.r >= -eps && rgb.r <= 1.0 + eps &&
           rgb.g >= -eps && rgb.g <= 1.0 + eps &&
           rgb.b >= -eps && rgb.b <= 1.0 + eps;
  }

  vec3 clampOklabToSrgbAtL(float L, float a, float b) {
    float clampedL = clamp(L, 0.001, 0.999);
    vec3 lin = oklabToLinearRgb(vec3(clampedL, a, b));
    if (!inLinearGamut(lin, 1e-4)) {
      float lo = 0.0;
      float hi = 1.0;
      for (int i = 0; i < 16; i++) {
        float mid = (lo + hi) * 0.5;
        vec3 candidate = oklabToLinearRgb(vec3(clampedL, a * mid, b * mid));
        if (inLinearGamut(candidate, 0.0)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      lin = oklabToLinearRgb(vec3(clampedL, a * lo, b * lo));
    }
    return vec3(
      linearChannelToSrgb(lin.r),
      linearChannelToSrgb(lin.g),
      linearChannelToSrgb(lin.b)
    );
  }

  vec3 applyViewModeColor(vec3 srgb) {
    if (uViewMode == 0) return srgb;
    vec3 lab = srgbToOklab(srgb);
    if (uViewMode == 1) {
      float L = clamp(lab.x, 0.0, 1.0);
      float g = linearChannelToSrgb(L * L * L);
      return vec3(g);
    }
    float steps = max(uPosterizeSteps, 1.0);
    float band = min(floor(clamp(lab.x, 0.0, 1.0) * steps), steps - 1.0);
    float quantizedL = (band + 0.5) / steps;
    return clampOklabToSrgbAtL(quantizedL, lab.y, lab.z);
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);

    vec3 albedo = toLinear(uBaseColor);
    vec3 specTint = toLinear(uSpecColor);
    vec3 scatterTint = toLinear(uSssColor);
    float s = clamp(uSssStrength, 0.0, 1.0);
    vec3 keyLin = toLinear(uKeyColor);

    float keyShadow = 1.0;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow dirShadow = directionalLightShadows[0];
      keyShadow = getShadow(
        directionalShadowMap[0],
        dirShadow.shadowMapSize,
        dirShadow.shadowIntensity,
        dirShadow.shadowBias,
        dirShadow.shadowRadius,
        vDirectionalShadowCoord[0]
      );
    #endif

    // 1. Key Light (velvety studio diffuse + shadow-preserving Gaussian terminator SSS + GGX specular)
    vec3 Lkey = normalize(uKeyDir);
    float ndlRaw = dot(N, Lkey);
    float wrap = clamp(uKeySpread * 0.42, 0.0, 0.42);
    float ndlWrap = max((ndlRaw + wrap) / (1.0 + wrap), 0.0);
    float keyTerm = ndlWrap * smoothstep(-wrap - 0.08, -wrap + 0.22, ndlRaw);
    float shadowVis = mix(0.18, 1.0, keyShadow);
    float termCenter = -wrap * 0.25;
    float dist = (ndlRaw - termCenter) / 0.22;
    float gauss = exp(-dist * dist);
    float shadowMask = smoothstep(-wrap - 0.12, -wrap + 0.18, ndlRaw);
    vec3 sssScatter = scatterTint * (gauss * shadowMask * s * 0.32);
    vec3 sssAbsorb = vec3(1.0) - (vec3(1.0) - scatterTint) * (gauss * shadowMask * s * 0.45);
    vec3 shadowRgb = shadowVis <= 0.0
      ? vec3(0.0)
      : pow(vec3(shadowVis), mix(vec3(1.0), vec3(1.0) - scatterTint * 0.55, s));
    vec3 diffFactor = (vec3(keyTerm) * sssAbsorb + sssScatter) * shadowRgb;
    vec3 keyDiff = albedo * keyLin * diffFactor * uKeyIntensity * 0.92;

    vec3 H = normalize(Lkey + V);
    float ndh = max(dot(N, H), 0.0);
    float ndv = max(dot(N, V), 0.001);
    float ndlPos = max(ndlRaw, 0.0);
    float rough = mix(0.88, 0.12, clamp(uGloss, 0.0, 1.0));
    float a = rough * rough;
    float a2 = a * a;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * denom * denom + 1e-5);
    float k = (rough + 1.0) * (rough + 1.0) * 0.125;
    float Gv = ndv / (ndv * (1.0 - k) + k);
    float Gl = ndlPos / (ndlPos * (1.0 - k) + k);
    float F = mix(0.03, 0.85, pow(1.0 - max(dot(H, V), 0.0), 5.0));
    float specBrdf = (D * Gv * Gl * F) / (4.0 * ndv * ndlPos + 0.001);
    vec3 keySpec = specTint * keyLin * specBrdf * ndlPos * shadowVis * uKeyIntensity * mix(0.14, 1.15, clamp(uGloss, 0.0, 1.0));

    // View-dependent backlit transmission (Barré-Brisebois / Frostbite single-pass translucency)
    vec3 backLightRaw = Lkey + N * 0.45;
    vec3 backLightDir = length(backLightRaw) > 1e-5 ? normalize(backLightRaw) : Lkey;
    float transBase = clamp(dot(V, -backLightDir), 0.0, 1.0);
    float transKey = transBase * transBase * transBase;
    float edge = max(1.0 - ndv, 0.0);
    float thinMask = (edge > 0.0 ? pow(edge, 1.8) : 0.0) * (1.0 - smoothstep(-0.35, 0.25, ndlRaw));
    vec3 sssBack = albedo * scatterTint * keyLin * transKey * thinMask * uKeyIntensity * s * 1.1;

    // 2. Sky Light (silky upper-hemisphere ambient dome — zero horizontal crease)
    float skyHemi = smoothstep(-0.55, 0.92, N.y);
    float skyExp = mix(2.0, 0.65, clamp(uSkySpread, 0.0, 1.0));
    float ndlSky = pow(skyHemi, skyExp);
    vec3 skyDiff = albedo * toLinear(uSkyColor) * ndlSky * uSkyIntensity * 0.58;

    // 3. Ground / Back Bounce Light (velvety underside reflected glow + opposite-side fill)
    vec3 Lback = normalize(uBackDir);
    float groundBand = smoothstep(0.08, -0.58, N.y);
    float dirBounce = pow(clamp(dot(N, Lback) * 0.5 + 0.5, 0.0, 1.0), mix(3.2, 1.25, clamp(uBackSpread, 0.0, 1.0)));
    float bounceMask = mix(groundBand, dirBounce, 0.42);
    float corePreserve = mix(1.0, 0.35, keyTerm * shadowVis);
    // Reflected light blends tinted base + luminous bounce tint so underside glows cleanly
    vec3 bounceTint = mix(albedo * toLinear(uBackColor), toLinear(uBackColor) * 0.55, 0.38);
    vec3 backDiff = bounceTint * bounceMask * corePreserve * uBackIntensity * 0.92;

    // 4. Rim Light (luminous Fresnel grazing edge anchored in world space)
    vec3 Lrim = normalize(uRimDir);
    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), mix(3.6, 1.45, clamp(uRimSpread, 0.0, 1.0)));
    float rimDirMask = smoothstep(-0.35, 0.65, dot(N, Lrim));
    vec3 rimContrib = toLinear(uRimColor) * fresnel * rimDirMask * uRimIntensity * 1.25;

    // Luminous painterly base ambient so shadows stay readable & paintable (never crushed black)
    vec3 ambient = albedo * vec3(0.095);
    vec3 linearColor = ambient + keyDiff + sssBack + keySpec + skyDiff + backDiff + rimContrib;
    vec3 srgbColor = toSrgb(softToneMap(linearColor));
    gl_FragColor = vec4(applyViewModeColor(srgbColor), 1.0);
  }
`;

function createLitMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    lights: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        uBaseColor: { value: new THREE.Vector3(0.5, 0.32, 0.8) },
        uSpecColor: { value: new THREE.Vector3(0.6, 1.0, 0.76) },
        uGloss: { value: 0.42 },
        uSssColor: { value: new THREE.Vector3(220 / 255, 72 / 255, 48 / 255) },
        uSssStrength: { value: 0 },

        uKeyDir: { value: new THREE.Vector3(-0.35, 0.42, 0.84) },
        uKeyColor: { value: new THREE.Vector3(0.47, 0.96, 0.82) },
        uKeyIntensity: { value: 1.15 },
        uKeySpread: { value: 0.55 },

        uSkyColor: { value: new THREE.Vector3(0.5, 0.65, 1.0) },
        uSkyIntensity: { value: 0.55 },
        uSkySpread: { value: 0.8 },

        uBackDir: { value: new THREE.Vector3(0.5, -0.5, -0.1) },
        uBackColor: { value: new THREE.Vector3(0.92, 0.3, 0.57) },
        uBackIntensity: { value: 0.75 },
        uBackSpread: { value: 0.55 },

        uRimDir: { value: new THREE.Vector3(0.8, -0.5, -0.25) },
        uRimColor: { value: new THREE.Vector3(1.0, 0.5, 0.75) },
        uRimIntensity: { value: 0.9 },
        uRimSpread: { value: 0.4 },

        uViewMode: { value: 0 },
        uPosterizeSteps: { value: 4.0 },
      },
    ]),
  });
}

function getWorldKeyDir(lights: LightRig): THREE.Vector3 {
  const kx = lights.keyPos.x;
  const ky = lights.keyPos.y;
  const kz =
    lights.keyPos.z ?? Math.sqrt(Math.max(0.06, 1 - clamp(kx * kx + ky * ky, 0, 0.94)));
  return new THREE.Vector3(kx, ky, kz).normalize();
}

function getWorldRimDir(lights: LightRig): THREE.Vector3 {
  if (lights.rimDir) {
    return new THREE.Vector3(lights.rimDir.x, lights.rimDir.y, lights.rimDir.z).normalize();
  }
  return new THREE.Vector3(Math.cos(lights.rimAngle), Math.sin(lights.rimAngle), -0.22).normalize();
}

const VIEW_MODE_UNIFORM: Record<ViewportViewMode, number> = {
  color: 0,
  value: 1,
  posterize: 2,
};

function applyUniforms(
  mat: THREE.ShaderMaterial,
  materialCfg: MaterialConfig,
  lights: LightRig,
  viewMode: ViewportViewMode = 'color',
  posterizeSteps: PosterizeSteps = 4
): void {
  const [br, bg, bb] = rgbToNormalized(materialCfg.baseColor);
  const [sr, sg, sb] = rgbToNormalized(materialCfg.specColor);
  const [sssr, sssg, sssb] = rgbToNormalized(materialCfg.sssColor);
  mat.uniforms.uBaseColor.value.set(br, bg, bb);
  mat.uniforms.uSpecColor.value.set(sr, sg, sb);
  mat.uniforms.uGloss.value = materialCfg.gloss;
  mat.uniforms.uSssColor.value.set(sssr, sssg, sssb);
  mat.uniforms.uSssStrength.value = materialCfg.sssStrength;

  const keyDir = getWorldKeyDir(lights);
  mat.uniforms.uKeyDir.value.copy(keyDir);

  const [kr, kg, kb] = rgbToNormalized(lights.key.color);
  mat.uniforms.uKeyColor.value.set(kr, kg, kb);
  mat.uniforms.uKeyIntensity.value = lights.key.intensity;
  mat.uniforms.uKeySpread.value = lights.key.spread;

  const [skr, skg, skb] = rgbToNormalized(lights.sky.color);
  mat.uniforms.uSkyColor.value.set(skr, skg, skb);
  mat.uniforms.uSkyIntensity.value = lights.sky.intensity;
  mat.uniforms.uSkySpread.value = lights.sky.spread;

  const rimDir = getWorldRimDir(lights);
  mat.uniforms.uRimDir.value.copy(rimDir);
  const [rr, rg, rb] = rgbToNormalized(lights.rim.color);
  mat.uniforms.uRimColor.value.set(rr, rg, rb);
  mat.uniforms.uRimIntensity.value = lights.rim.intensity;
  mat.uniforms.uRimSpread.value = lights.rim.spread;

  mat.uniforms.uBackDir.value
    .set(
      -keyDir.x * 0.85 + rimDir.x * 0.35,
      -keyDir.y * 0.5 - 0.45,
      -keyDir.z * 0.25 + 0.15
    )
    .normalize();
  const [bkr, bkg, bkb] = rgbToNormalized(lights.back.color);
  mat.uniforms.uBackColor.value.set(bkr, bkg, bkb);
  mat.uniforms.uBackIntensity.value = lights.back.intensity;
  mat.uniforms.uBackSpread.value = lights.back.spread;

  mat.uniforms.uViewMode.value = VIEW_MODE_UNIFORM[viewMode];
  mat.uniforms.uPosterizeSteps.value = posterizeSteps;
}

/** Close enough that the model fills the canvas between the strip and the tabs. */
const DEFAULT_CAMERA_DISTANCE = 3.6;

/** Everything `update` draws from, so a caller can tell when a redraw is due. */
export type ViewportState = Pick<
  AppState,
  | 'materials'
  | 'activeMaterialSlot'
  | 'lights'
  | 'modelRotation'
  | 'model'
  | 'customModelActive'
  | 'blurViewport'
  | 'viewMode'
  | 'posterizeSteps'
>;

interface Viewport3DCallbacks {
  onSampleColor: (rgb: RGB, commit: boolean) => void;
  onKeyPosChange: (pos: { x: number; y: number; z: number }) => void;
  onRimChange: (angle: number, dir: { x: number; y: number; z: number }) => void;
  onModelRotate: (yaw: number, pitch: number) => void;
  /** Must set `customModelActive` and call `update()`, or the next update drops the import. */
  onCustomModelLoaded: (name: string) => void;
  onCustomModelError?: (err: string) => void;
}

/** Longest side of a copied image, so that it stays sharp on a large canvas. */
const COPY_SIZE = 2048;
/** Same as `.viewport-canvas.blurred` in app.css. */
const BLUR_PX = 5;

export class Viewport3D {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private keyShadowLight: THREE.DirectionalLight;
  private primaryMat: THREE.ShaderMaterial;
  private primaryGroup: THREE.Group;
  private currentModelType: ModelType = 'sphere';

  private externalAsaroGroup: THREE.Group | null = null;
  private externalAsaroChecked = false;
  private customImportedGroup: THREE.Group | null = null;
  private importsStarted = 0;
  private lastImportShown = 0;
  private latestState: ViewportState | null = null;

  private sunHandle: HTMLDivElement;
  private rimHandle: HTMLDivElement;
  private anglePad: HTMLDivElement;
  private dropOverlay: HTMLDivElement;

  private anglePadOpen = false;
  private blurEnabled = false;
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D;
  private sampleCacheDirty = true;
  private resizeObserver: ResizeObserver;
  private teardown = new AbortController();

  private thumbScene: THREE.Scene | null = null;
  private thumbCamera: THREE.PerspectiveCamera | null = null;
  private thumbMat: THREE.ShaderMaterial | null = null;
  private thumbGeo: THREE.BufferGeometry | null = null;
  private thumbTarget: THREE.WebGLRenderTarget | null = null;
  private thumbHiCanvas: HTMLCanvasElement | null = null;
  private thumbHiCtx: CanvasRenderingContext2D | null = null;
  private thumbCanvas: HTMLCanvasElement | null = null;
  private thumbCtx: CanvasRenderingContext2D | null = null;
  private thumbPixels: Uint8Array | null = null;
  private thumbSize = 0;

  private width = 330;
  private height = 224;
  private cameraDistance = DEFAULT_CAMERA_DISTANCE;
  private currentYaw = 0;
  private currentPitch = 0;

  constructor(
    private host: HTMLElement,
    private callbacks: Viewport3DCallbacks
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'viewport-canvas';
    this.host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, this.width / this.height, 0.1, 20);
    this.camera.position.set(0, 0, this.cameraDistance);

    this.keyShadowLight = new THREE.DirectionalLight(0xffffff, 1.0);
    this.keyShadowLight.position.set(-1.7, 2.0, 4.0);
    this.keyShadowLight.castShadow = true;
    this.keyShadowLight.shadow.mapSize.set(1024, 1024);
    this.keyShadowLight.shadow.camera.left = -1.55;
    this.keyShadowLight.shadow.camera.right = 1.55;
    this.keyShadowLight.shadow.camera.top = 1.55;
    this.keyShadowLight.shadow.camera.bottom = -1.55;
    this.keyShadowLight.shadow.camera.near = 1.0;
    this.keyShadowLight.shadow.camera.far = 9.0;
    this.keyShadowLight.shadow.bias = -0.0006;
    this.keyShadowLight.shadow.normalBias = 0.022;
    this.keyShadowLight.shadow.radius = 2.5;
    this.scene.add(this.keyShadowLight);
    this.scene.add(this.keyShadowLight.target);

    this.primaryMat = createLitMaterial();

    this.primaryGroup = buildModelGroup('sphere', this.primaryMat);
    this.enableShadows(this.primaryGroup);
    this.scene.add(this.primaryGroup);

    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = this.width;
    this.sampleCanvas.height = this.height;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true })!;

    this.sunHandle = document.createElement('div');
    this.sunHandle.className = 'light-handle';
    this.sunHandle.title = 'Drag to move the key light';
    this.sunHandle.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="4.4" fill="currentColor" stroke="#111111" stroke-width="2.2"/><path d="M12 2.2v2.9M12 18.9v2.9M2.2 12h2.9M18.9 12h2.9M5.1 5.1l2.1 2.1M16.8 16.8l2.1 2.1M18.9 5.1l-2.1 2.1M7.2 16.8l-2.1 2.1" stroke="#111111" stroke-width="3.6" stroke-linecap="round"/><path d="M12 2.2v2.9M12 18.9v2.9M2.2 12h2.9M18.9 12h2.9M5.1 5.1l2.1 2.1M16.8 16.8l2.1 2.1M18.9 5.1l-2.1 2.1M7.2 16.8l-2.1 2.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="4.1" fill="currentColor" stroke="#111111" stroke-width="1.4"/></svg>`;
    this.host.appendChild(this.sunHandle);

    this.rimHandle = document.createElement('div');
    this.rimHandle.className = 'light-handle';
    this.rimHandle.title = 'Drag to move the rim light';
    this.rimHandle.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="7.2" fill="none" stroke="#111111" stroke-width="4.2"/><circle cx="12" cy="12" r="4.1" fill="currentColor" stroke="#111111" stroke-width="1.8"/><circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
    this.host.appendChild(this.rimHandle);

    this.anglePad = document.createElement('div');
    this.anglePad.className = 'angle-pad';
    this.anglePad.hidden = true;
    this.anglePad.innerHTML = `
      <button type="button" data-y="-0.55" data-p="0.32" title="View from the upper left" aria-label="View from the upper left">↖</button>
      <button type="button" data-y="0" data-p="0.42" title="View from above" aria-label="View from above">↑</button>
      <button type="button" data-y="0.55" data-p="0.32" title="View from the upper right" aria-label="View from the upper right">↗</button>
      <button type="button" data-y="-0.65" data-p="0" title="View from the left" aria-label="View from the left">←</button>
      <button type="button" data-y="0" data-p="0" data-reset="1" title="Reset angle and zoom" aria-label="Reset angle and zoom">•</button>
      <button type="button" data-y="0.65" data-p="0" title="View from the right" aria-label="View from the right">→</button>
      <button type="button" data-y="-0.55" data-p="-0.32" title="View from the lower left" aria-label="View from the lower left">↙</button>
      <button type="button" data-y="0" data-p="-0.42" title="View from below" aria-label="View from below">↓</button>
      <button type="button" data-y="0.55" data-p="-0.32" title="View from the lower right" aria-label="View from the lower right">↘</button>
    `;
    this.host.appendChild(this.anglePad);

    this.dropOverlay = document.createElement('div');
    this.dropOverlay.className = 'drop-overlay';
    this.dropOverlay.hidden = true;
    this.dropOverlay.textContent = 'Drop a .glb, .obj or .stl model';
    this.host.appendChild(this.dropOverlay);

    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.round(entry.contentRect.width));
        const h = Math.max(1, Math.round(entry.contentRect.height));
        if (w !== this.width || h !== this.height) {
          this.handleResize(w, h);
        }
      }
    });
    this.resizeObserver.observe(this.host);

    this.bindInteractions();
  }

  private handleResize(w: number, h: number): void {
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.sampleCanvas.width = w;
    this.sampleCanvas.height = h;
    this.sampleCacheDirty = true;
    if (this.latestState) {
      this.positionHandles(this.latestState);
      this.renderer.render(this.scene, this.camera);
    }
  }

  private async loadBundledAsaro(): Promise<void> {
    if (this.externalAsaroChecked) return;
    this.externalAsaroChecked = true;
    const { signal } = this.teardown;
    try {
      // Do not check the content type first: Tauri serves .glb files as text/html in the installed app.
      const group = await loadModelFromUrl('/models/asaro.glb', this.primaryMat);
      if (signal.aborted) {
        this.disposeGroupGeometries(group);
        return;
      }
      this.externalAsaroGroup = group;
      if (this.currentModelType === 'planar' && !this.customImportedGroup && this.latestState) {
        this.swapPrimaryMesh(this.externalAsaroGroup);
        this.update(this.latestState);
      }
    } catch (err) {
      if (signal.aborted) return;
      console.warn('Could not load the included head. Showing the simple one instead.', err);
    }
  }

  private disposeGroupGeometries(group: THREE.Group): void {
    const disposed = new Set<THREE.BufferGeometry>();
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry && !disposed.has(mesh.geometry)) {
        disposed.add(mesh.geometry);
        mesh.geometry.dispose();
      }
    });
  }

  async loadCustomFile(file: File): Promise<void> {
    const { signal } = this.teardown;
    if (signal.aborted) return;
    const order = ++this.importsStarted;
    try {
      const group = await loadModelFromFile(file, this.primaryMat);
      // A large file can finish after a smaller one that was picked later.
      if (signal.aborted || order < this.lastImportShown) {
        this.disposeGroupGeometries(group);
        return;
      }
      this.lastImportShown = order;
      this.customImportedGroup = group;
      this.swapPrimaryMesh(group);
      this.callbacks.onCustomModelLoaded(file.name);
    } catch (err) {
      if (signal.aborted) return;
      this.callbacks.onCustomModelError?.(String(err));
    }
  }

  private enableShadows(group: THREE.Group): void {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
  }

  private swapPrimaryMesh(next: THREE.Group): void {
    const prev = this.primaryGroup;
    this.scene.remove(prev);
    if (prev !== next && prev !== this.externalAsaroGroup) {
      this.disposeGroupGeometries(prev);
    }
    this.primaryGroup = next;
    this.primaryGroup.rotation.set(0, 0, 0);
    this.enableShadows(this.primaryGroup);
    this.scene.add(this.primaryGroup);
    this.sampleCacheDirty = true;
  }

  private bindInteractions(): void {
    const { signal } = this.teardown;

    // Drag-and-drop .glb / .gltf / .obj onto viewport
    this.host.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.dropOverlay.hidden = false;
    }, { signal });
    this.host.addEventListener('dragleave', () => {
      this.dropOverlay.hidden = true;
    }, { signal });
    this.host.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropOverlay.hidden = true;
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        void this.loadCustomFile(file);
      }
    }, { signal });

    // Sun handle drag
    let dragSun = false;
    this.sunHandle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dragSun = true;
      this.sunHandle.setPointerCapture(e.pointerId);
    }, { signal });
    this.sunHandle.addEventListener('pointermove', (e) => {
      if (!dragSun) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const cx = rect.width * 0.5;
      const cy = rect.height * 0.5;
      const r = Math.min(rect.width, rect.height) * 0.42;
      let nx = (e.clientX - rect.left - cx) / r;
      let ny = -(e.clientY - rect.top - cy) / r;
      const len = Math.hypot(nx, ny);
      if (len > 0.94) {
        nx = (nx / len) * 0.94;
        ny = (ny / len) * 0.94;
      }
      const nz = Math.sqrt(Math.max(0.06, 1 - nx * nx - ny * ny));
      const worldKey = new THREE.Vector3(nx, ny, nz)
        .normalize()
        .transformDirection(this.camera.matrixWorld);
      this.callbacks.onKeyPosChange({ x: worldKey.x, y: worldKey.y, z: worldKey.z });
    }, { signal });
    const endSun = (e: PointerEvent) => {
      dragSun = false;
      if (this.sunHandle.hasPointerCapture(e.pointerId)) {
        this.sunHandle.releasePointerCapture(e.pointerId);
      }
    };
    this.sunHandle.addEventListener('pointerup', endSun, { signal });
    this.sunHandle.addEventListener('pointercancel', endSun, { signal });

    // Rim perimeter handle drag
    let dragRim = false;
    this.rimHandle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dragRim = true;
      this.rimHandle.setPointerCapture(e.pointerId);
    }, { signal });
    this.rimHandle.addEventListener('pointermove', (e) => {
      if (!dragRim) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const cx = rect.width * 0.5;
      const cy = rect.height * 0.5;
      const dx = e.clientX - rect.left - cx;
      const dy = -(e.clientY - rect.top - cy);
      const angle = Math.atan2(dy, dx);
      const worldRim = new THREE.Vector3(Math.cos(angle), Math.sin(angle), -0.22)
        .normalize()
        .transformDirection(this.camera.matrixWorld);
      this.callbacks.onRimChange(angle, { x: worldRim.x, y: worldRim.y, z: worldRim.z });
    }, { signal });
    const endRim = (e: PointerEvent) => {
      dragRim = false;
      if (this.rimHandle.hasPointerCapture(e.pointerId)) {
        this.rimHandle.releasePointerCapture(e.pointerId);
      }
    };
    this.rimHandle.addEventListener('pointerup', endRim, { signal });
    this.rimHandle.addEventListener('pointercancel', endRim, { signal });

    // Angle pad buttons
    this.anglePad.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      e.stopPropagation();
      if (btn.dataset.reset === '1') {
        this.cameraDistance = DEFAULT_CAMERA_DISTANCE;
      }
      const yaw = parseFloat(btn.dataset.y || '0');
      const pitch = parseFloat(btn.dataset.p || '0');
      this.callbacks.onModelRotate(yaw, pitch);
    }, { signal });

    // Canvas sampling (left drag), camera orbit (right drag or Shift+drag), & mouse-wheel zoom
    const canvas = this.renderer.domElement;
    let mode: 'none' | 'sample' | 'orbit' = 'none';
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.cameraDistance = clamp(this.cameraDistance * Math.exp(e.deltaY * 0.0012), 1.65, 7.5);
        if (this.latestState) {
          this.update(this.latestState);
        }
      },
      { passive: false, signal }
    );

    canvas.addEventListener('dblclick', (e) => {
      if (!this.isPointOnModel(e.clientX, e.clientY)) {
        this.cameraDistance = DEFAULT_CAMERA_DISTANCE;
        this.callbacks.onModelRotate(0, 0);
      }
    }, { signal });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
        mode = 'orbit';
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button === 0) {
        if (!this.isPointOnModel(e.clientX, e.clientY)) {
          mode = 'orbit';
          lastX = e.clientX;
          lastY = e.clientY;
          canvas.setPointerCapture(e.pointerId);
          return;
        }
        mode = 'sample';
        canvas.setPointerCapture(e.pointerId);
        this.sampleAtClientPoint(e.clientX, e.clientY, false);
      }
    }, { signal });

    canvas.addEventListener('pointermove', (e) => {
      if (mode === 'sample') {
        this.sampleAtClientPoint(e.clientX, e.clientY, false);
      } else if (mode === 'orbit') {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        // Advanced here, not when drawn, because a second move can come before the next frame.
        this.currentYaw -= dx * 0.012;
        this.currentPitch = clamp(this.currentPitch + dy * 0.012, -1.35, 1.35);
        this.callbacks.onModelRotate(this.currentYaw, this.currentPitch);
      }
    }, { signal });

    const endCanvas = (e: PointerEvent) => {
      if (mode === 'sample') {
        this.sampleAtClientPoint(e.clientX, e.clientY, true);
      }
      mode = 'none';
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    };
    canvas.addEventListener('pointerup', endCanvas, { signal });
    canvas.addEventListener('pointercancel', endCanvas, { signal });
  }

  private readCanvasPixel(clientX: number, clientY: number): Uint8ClampedArray | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const ny = (clientY - rect.top) / Math.max(1, rect.height);
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;

    if (this.sampleCacheDirty) {
      this.sampleCtx.clearRect(0, 0, this.width, this.height);
      this.sampleCtx.filter = this.blurEnabled ? `blur(${BLUR_PX}px)` : 'none';
      this.sampleCtx.drawImage(this.renderer.domElement, 0, 0, this.width, this.height);
      this.sampleCtx.filter = 'none';
      this.sampleCacheDirty = false;
    }

    const px = clamp(Math.floor(nx * this.width), 0, this.width - 1);
    const py = clamp(Math.floor(ny * this.height), 0, this.height - 1);
    return this.sampleCtx.getImageData(px, py, 1, 1).data;
  }

  private isPointOnModel(clientX: number, clientY: number): boolean {
    const data = this.readCanvasPixel(clientX, clientY);
    return data !== null && data[3] >= 20;
  }

  private sampleAtClientPoint(clientX: number, clientY: number, commit: boolean): void {
    const data = this.readCanvasPixel(clientX, clientY);
    if (!data || data[3] < 20) return;

    this.callbacks.onSampleColor({ r: data[0], g: data[1], b: data[2] }, commit);
  }

  private positionHandles(state: ViewportState): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = rect.width || this.width;
    const h = rect.height || this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.42;

    const viewKey = getWorldKeyDir(state.lights).transformDirection(this.camera.matrixWorldInverse);
    const sx = cx + viewKey.x * r;
    const sy = cy - viewKey.y * r;
    this.sunHandle.style.left = `${sx}px`;
    this.sunHandle.style.top = `${sy}px`;
    this.sunHandle.style.color = rgbToCss(state.lights.key.color);
    this.sunHandle.style.opacity = viewKey.z < 0 ? '0.5' : '1';

    const viewRim = getWorldRimDir(state.lights).transformDirection(this.camera.matrixWorldInverse);
    const rimAng = Math.atan2(viewRim.y, viewRim.x);
    const rimR = Math.min(w, h) * 0.45;
    const rx = cx + Math.cos(rimAng) * rimR;
    const ry = cy - Math.sin(rimAng) * rimR;
    this.rimHandle.style.left = `${rx}px`;
    this.rimHandle.style.top = `${ry}px`;
    this.rimHandle.style.color = rgbToCss(state.lights.rim.color);
  }

  private updateCameraOrbit(yaw: number, pitch: number): void {
    this.currentYaw = yaw;
    this.currentPitch = pitch;
    const cosP = Math.cos(pitch);
    const camX = Math.sin(yaw) * cosP * this.cameraDistance;
    const camY = Math.sin(pitch) * this.cameraDistance;
    const camZ = Math.cos(yaw) * cosP * this.cameraDistance;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
  }

  setAnglePadOpen(open: boolean): void {
    this.anglePadOpen = open;
    if (this.latestState) this.update(this.latestState);
  }

  update(state: ViewportState): void {
    if (this.teardown.signal.aborted) return;
    this.latestState = state;

    const nextModel = builtInModelToShow(state, {
      model: this.currentModelType,
      isCustom: this.customImportedGroup !== null,
    });
    if (nextModel) {
      this.customImportedGroup = null;
      if (nextModel === 'planar') {
        if (this.externalAsaroGroup) {
          this.swapPrimaryMesh(this.externalAsaroGroup);
        } else {
          this.swapPrimaryMesh(buildModelGroup('planar', this.primaryMat));
          void this.loadBundledAsaro();
        }
      } else {
        this.swapPrimaryMesh(buildModelGroup(nextModel, this.primaryMat));
      }
      this.currentModelType = nextModel;
    }

    this.primaryGroup.rotation.set(0, 0, 0);
    this.updateCameraOrbit(state.modelRotation.yaw, state.modelRotation.pitch);

    const keyDir = getWorldKeyDir(state.lights);
    this.keyShadowLight.position.copy(keyDir).multiplyScalar(4.8);
    this.keyShadowLight.target.position.set(0, 0, 0);
    this.keyShadowLight.target.updateMatrixWorld();

    applyUniforms(
      this.primaryMat,
      getActiveMaterial(state),
      state.lights,
      state.viewMode,
      state.posterizeSteps
    );

    if (this.blurEnabled !== state.blurViewport) {
      this.blurEnabled = state.blurViewport;
      this.sampleCacheDirty = true;
    }
    this.renderer.domElement.classList.toggle('blurred', state.blurViewport);
    this.anglePad.hidden = !this.anglePadOpen || (state.model === 'sphere' && !this.customImportedGroup);

    this.positionHandles(state);
    this.renderer.render(this.scene, this.camera);
    this.sampleCacheDirty = true;
  }

  renderPresetThumbnail(material: MaterialConfig, lights: LightRig, size: number): string {
    const hiSize = size * 2;
    if (!this.thumbScene || !this.thumbCamera || !this.thumbMat) {
      this.thumbScene = new THREE.Scene();
      this.thumbCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 10);
      this.thumbCamera.position.set(0, 0, 3.6);
      this.thumbMat = createLitMaterial();
      this.thumbGeo = new THREE.SphereGeometry(1, 36, 28);
      const mesh = new THREE.Mesh(this.thumbGeo, this.thumbMat);
      this.thumbScene.add(mesh);
    }

    if (!this.thumbTarget || this.thumbSize !== size) {
      this.thumbTarget?.dispose();
      this.thumbTarget = new THREE.WebGLRenderTarget(hiSize, hiSize, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
      });
      this.thumbHiCanvas = document.createElement('canvas');
      this.thumbHiCanvas.width = hiSize;
      this.thumbHiCanvas.height = hiSize;
      this.thumbHiCtx = this.thumbHiCanvas.getContext('2d')!;
      this.thumbCanvas = document.createElement('canvas');
      this.thumbCanvas.width = size;
      this.thumbCanvas.height = size;
      this.thumbCtx = this.thumbCanvas.getContext('2d')!;
      this.thumbCtx.imageSmoothingEnabled = true;
      this.thumbCtx.imageSmoothingQuality = 'high';
      this.thumbPixels = new Uint8Array(hiSize * hiSize * 4);
      this.thumbSize = size;
    }

    applyUniforms(this.thumbMat, material, lights);

    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.thumbTarget);
    this.renderer.clear();
    this.renderer.render(this.thumbScene, this.thumbCamera);
    this.renderer.readRenderTargetPixels(this.thumbTarget, 0, 0, hiSize, hiSize, this.thumbPixels!);
    this.renderer.setRenderTarget(prevTarget);

    const imgData = this.thumbHiCtx!.createImageData(hiSize, hiSize);
    const dst = imgData.data;
    const src = this.thumbPixels!;
    const rowBytes = hiSize * 4;
    for (let y = 0; y < hiSize; y++) {
      const srcOffset = (hiSize - 1 - y) * rowBytes;
      const dstOffset = y * rowBytes;
      dst.set(src.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
    }
    this.thumbHiCtx!.putImageData(imgData, 0, 0);

    this.thumbCtx!.clearRect(0, 0, size, size);
    this.thumbCtx!.drawImage(this.thumbHiCanvas!, 0, 0, size, size);
    return this.thumbCanvas!.toDataURL('image/png');
  }

  exportPngDataUrl(): string {
    const { renderer } = this;
    const ratio = COPY_SIZE / Math.max(this.width, this.height);
    const out = document.createElement('canvas');
    out.width = Math.round(this.width * ratio);
    out.height = Math.round(this.height * ratio);
    const ctx = out.getContext('2d')!;
    if (this.blurEnabled) ctx.filter = `blur(${BLUR_PX * ratio}px)`;

    const onScreen = renderer.getPixelRatio();
    renderer.setPixelRatio(ratio);
    renderer.render(this.scene, this.camera);
    ctx.drawImage(renderer.domElement, 0, 0, out.width, out.height);
    // Before the browser paints, so the larger drawing is never shown.
    renderer.setPixelRatio(onScreen);
    renderer.render(this.scene, this.camera);
    return out.toDataURL('image/png');
  }

  dispose(): void {
    if (this.teardown.signal.aborted) return;
    this.teardown.abort();
    this.resizeObserver.disconnect();
    for (const el of [
      this.renderer.domElement,
      this.sunHandle,
      this.rimHandle,
      this.anglePad,
      this.dropOverlay,
    ]) {
      el.remove();
    }
    // An import on screen is the primary group, so this frees it too.
    this.disposeGroupGeometries(this.primaryGroup);
    if (this.externalAsaroGroup && this.externalAsaroGroup !== this.primaryGroup) {
      this.disposeGroupGeometries(this.externalAsaroGroup);
    }
    this.keyShadowLight.shadow.map?.dispose();
    this.primaryMat.dispose();
    this.thumbGeo?.dispose();
    this.thumbMat?.dispose();
    this.thumbTarget?.dispose();
    this.renderer.dispose();
    // Browsers allow about 16 live contexts, and garbage collection frees them too late.
    this.renderer.forceContextLoss();
  }
}
