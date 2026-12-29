// @vitest-environment happy-dom
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../state';
import { expectOnlySignalListeners, pointer, stubCanvas2d } from '../../tests/dom';
import { FakeRenderer } from '../../tests/webgl';
import { Viewport3D, type ViewportState } from '../viewport3d';

const mocks = vi.hoisted(() => ({
  fromUrl: vi.fn(),
  fromFile: vi.fn(),
}));

vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof THREE>()),
  WebGLRenderer: (await import('../../tests/webgl')).FakeRenderer,
}));

vi.mock('../models', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../models')>()),
  loadModelFromUrl: mocks.fromUrl,
  loadModelFromFile: mocks.fromFile,
}));

/** A load that finishes when the test says so. */
function pendingLoad() {
  const geometry = new THREE.BufferGeometry();
  const freed = vi.spyOn(geometry, 'dispose');
  const group = new THREE.Group().add(new THREE.Mesh(geometry));
  let resolve: (group: THREE.Group) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<THREE.Group>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { group, freed, promise, finish: () => resolve(group), fail: () => reject(new Error('broken')) };
}

function mount() {
  document.body.innerHTML = '<div class="mine"><p>kept</p></div>';
  const host = document.body.firstElementChild as HTMLElement;
  const callbacks = {
    onSampleColor: vi.fn(),
    onKeyPosChange: vi.fn(),
    onRimChange: vi.fn(),
    onModelRotate: vi.fn(),
    onCustomModelLoaded: vi.fn(),
    onCustomModelError: vi.fn(),
  };
  const create = () => new Viewport3D(host, callbacks);
  const calls = () => Object.values(callbacks).reduce((n, cb) => n + cb.mock.calls.length, 0);
  return { host, callbacks, create, calls };
}

const stateWith = (patch: Partial<ViewportState> = {}): ViewportState => ({
  ...createInitialState(),
  ...patch,
});
const settle = () => new Promise((done) => setTimeout(done));
const file = (name: string) => new File(['x'], name);

beforeEach(() => {
  stubCanvas2d();
  FakeRenderer.made.length = 0;
  mocks.fromUrl.mockReset();
  mocks.fromFile.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('removing the viewport', () => {
  it('leaves one set of nodes when it is created again, and none at the end', () => {
    const { host, create } = mount();
    const before = host.outerHTML;
    const first = create();
    first.update(stateWith());
    const mounted = host.outerHTML;
    expect(host.children).toHaveLength(6);
    first.dispose();
    expect(host.outerHTML).toBe(before);

    const second = create();
    second.update(stateWith());
    first.dispose();
    expect(host.outerHTML).toBe(mounted);
    second.dispose();
    expect(host.outerHTML).toBe(before);
  });

  it('gives up its WebGL context and its observer, once', () => {
    const disconnect = vi.spyOn(ResizeObserver.prototype, 'disconnect');
    const viewport = mount().create();
    viewport.dispose();
    viewport.dispose();
    const [renderer] = FakeRenderer.made;
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('ignores every event and update afterwards', () => {
    const { host, create, calls } = mount();
    const viewport = expectOnlySignalListeners(create);
    viewport.update(stateWith());
    const nodes = [host, ...host.querySelectorAll('*')];
    viewport.dispose();

    const [{ render }] = FakeRenderer.made;
    render.mockClear();
    viewport.update(stateWith());
    viewport.setAnglePadOpen(true);
    const types = [
      'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'dblclick', 'wheel',
      'contextmenu', 'dragover', 'dragleave', 'drop',
    ];
    for (const node of nodes) {
      for (const type of types) {
        const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1 });
        node.dispatchEvent(event);
        expect(event.defaultPrevented, type).toBe(false);
      }
    }
    expect(calls()).toBe(0);
    expect(render).not.toHaveBeenCalled();
  });

  it.each([
    ['.viewport-canvas', { button: 2 }],
    ['.viewport-canvas', { button: 0 }],
    ['[title="Drag to move the key light"]', {}],
    ['[title="Drag to move the rim light"]', {}],
  ])('ends a drag in progress on %s with %o', (selector, init) => {
    const { host, create, calls } = mount();
    const viewport = create();
    viewport.update(stateWith());
    const el = host.querySelector(selector)!;
    pointer(el, 'pointerdown', init);
    pointer(el, 'pointermove', init);
    const during = calls();
    expect(during).toBeGreaterThan(0);
    viewport.dispose();
    pointer(el, 'pointermove', init);
    pointer(el, 'pointerup', init);
    expect(calls()).toBe(during);
  });

  it('frees the built-in model and an imported one', async () => {
    const { create } = mount();
    const viewport = create();
    const load = pendingLoad();
    mocks.fromFile.mockReturnValue(load.promise);
    const freed = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    load.finish();
    await viewport.loadCustomFile(file('a.obj'));
    expect(freed).toHaveBeenCalledTimes(1);
    expect(load.freed).not.toHaveBeenCalled();
    viewport.dispose();
    expect(load.freed).toHaveBeenCalledTimes(1);
  });
});

describe('a model that finishes loading late', () => {
  const head = () => stateWith({ model: 'planar' });

  it('shows the bundled head while the viewport is alive', async () => {
    const load = pendingLoad();
    mocks.fromUrl.mockReturnValue(load.promise);
    const viewport = mount().create();
    viewport.update(head());
    await settle();
    load.finish();
    await settle();
    expect(load.group.parent).not.toBeNull();
    viewport.update(stateWith());
    expect(load.freed).not.toHaveBeenCalled();
    viewport.dispose();
    expect(load.freed).toHaveBeenCalledTimes(1);
  });

  it.each(['finish', 'fail'] as const)('ignores a bundled head that will %s after dispose', async (end) => {
    const warn = vi.spyOn(console, 'warn');
    const load = pendingLoad();
    mocks.fromUrl.mockReturnValue(load.promise);
    const viewport = mount().create();
    viewport.update(head());
    await settle();
    viewport.dispose();
    const [{ render }] = FakeRenderer.made;
    render.mockClear();
    load[end]();
    await settle();
    expect(load.group.parent).toBeNull();
    expect(load.freed).toHaveBeenCalledTimes(end === 'finish' ? 1 : 0);
    expect(render).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(mocks.fromUrl).toHaveBeenCalledTimes(1);
  });

  it.each(['finish', 'fail'] as const)('ignores an import that will %s after dispose', async (end) => {
    const { create, calls } = mount();
    const load = pendingLoad();
    mocks.fromFile.mockReturnValue(load.promise);
    const viewport = create();
    const done = viewport.loadCustomFile(file('a.obj'));
    viewport.dispose();
    load[end]();
    await done;
    expect(load.group.parent).toBeNull();
    expect(load.freed).toHaveBeenCalledTimes(end === 'finish' ? 1 : 0);
    expect(calls()).toBe(0);
  });

  it('keeps the newer of two overlapping imports', async () => {
    const { callbacks, create } = mount();
    const older = pendingLoad();
    const newer = pendingLoad();
    mocks.fromFile.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const viewport = create();
    const imports = [viewport.loadCustomFile(file('old.obj')), viewport.loadCustomFile(file('new.obj'))];
    newer.finish();
    await imports[1];
    older.finish();
    await imports[0];
    expect(callbacks.onCustomModelLoaded.mock.calls).toEqual([['new.obj']]);
    expect(newer.group.parent).not.toBeNull();
    expect(newer.freed).not.toHaveBeenCalled();
    expect(older.group.parent).toBeNull();
    expect(older.freed).toHaveBeenCalledTimes(1);
  });

  it('still shows an older import when the newer one is broken', async () => {
    const { callbacks, create } = mount();
    const older = pendingLoad();
    const newer = pendingLoad();
    mocks.fromFile.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const viewport = create();
    const imports = [viewport.loadCustomFile(file('old.obj')), viewport.loadCustomFile(file('new.obj'))];
    newer.fail();
    await imports[1];
    older.finish();
    await imports[0];
    expect(callbacks.onCustomModelError).toHaveBeenCalledTimes(1);
    expect(older.group.parent).not.toBeNull();
  });
});

describe('the included head', () => {
  const head = () => stateWith({ model: 'planar' });

  // The installed app serves .glb files as text/html, because Tauri does not know the type.
  it('is shown even when it is served as a web page', async () => {
    const headers = { 'content-type': 'text/html' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { headers })));
    const load = pendingLoad();
    mocks.fromUrl.mockReturnValue(load.promise);
    const viewport = mount().create();
    viewport.update(head());
    load.finish();
    await settle();
    expect(mocks.fromUrl.mock.calls.map(([url]) => url)).toEqual(['/models/asaro.glb']);
    expect(load.group.parent).not.toBeNull();
  });

  it('is replaced by the simple head when it cannot be loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.fromUrl.mockRejectedValue(new Error('missing'));
    const viewport = mount().create();
    viewport.update(head());
    await settle();
    viewport.update(stateWith({ model: 'sphere' }));
    viewport.update(head());
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(mocks.fromUrl).toHaveBeenCalledTimes(1);
  });
});

describe('orbit', () => {
  it('adds up two moves within one frame', () => {
    const { host, callbacks, create } = mount();
    const viewport = create();
    viewport.update(stateWith({ modelRotation: { yaw: 0.5, pitch: 0.1 } }));
    const canvas = host.querySelector('canvas')!;
    pointer(canvas, 'pointerdown', { button: 2, clientX: 100, clientY: 100 });
    pointer(canvas, 'pointermove', { clientX: 90, clientY: 105 });
    pointer(canvas, 'pointermove', { clientX: 80, clientY: 110 });
    const [yaw, pitch] = callbacks.onModelRotate.mock.lastCall!;
    expect(yaw).toBeCloseTo(0.5 + 20 * 0.012);
    expect(pitch).toBeCloseTo(0.1 + 10 * 0.012);
  });
});

it('copies the model at 2048 px and puts the size on screen back', () => {
  const { create } = mount();
  const viewport = create();
  const [renderer] = FakeRenderer.made;
  viewport.update(stateWith());
  renderer.setPixelRatio(1.5);
  const steps: string[] = [];
  renderer.setPixelRatio.mockImplementation((ratio) => {
    renderer.pixelRatio = ratio;
    steps.push(`ratio ${ratio.toFixed(2)}`);
  });
  renderer.render.mockImplementation(() => void steps.push('render'));
  const copied: HTMLCanvasElement[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
    copied.push(this);
    return 'data:image/png;base64,';
  });
  viewport.exportPngDataUrl();
  expect(steps).toEqual(['ratio 6.21', 'render', 'ratio 1.50', 'render']);
  expect([copied[0].width, copied[0].height]).toEqual([2048, 1390]);
});

it('updates uSssColor and uSssStrength uniforms from the active material', () => {
  const { create } = mount();
  const viewport = create();
  const [renderer] = FakeRenderer.made;
  const state = stateWith();
  state.materials[0].sssColor = { r: 218, g: 68, b: 44 };
  state.materials[0].sssStrength = 0.45;
  viewport.update(state);

  const [scene] = renderer.render.mock.lastCall!;
  let mat: THREE.ShaderMaterial | null = null;
  (scene as THREE.Scene).traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.material instanceof THREE.ShaderMaterial) {
      mat = mesh.material;
    }
  });
  expect(mat).not.toBeNull();
  expect(mat!.uniforms.uSssColor.value.x).toBeCloseTo(218 / 255);
  expect(mat!.uniforms.uSssColor.value.y).toBeCloseTo(68 / 255);
  expect(mat!.uniforms.uSssColor.value.z).toBeCloseTo(44 / 255);
  expect(mat!.uniforms.uSssStrength.value).toBeCloseTo(0.45);
});

it('updates uViewMode and uPosterizeSteps uniforms and keeps preset thumbnails in color mode', () => {
  const { create } = mount();
  const viewport = create();
  const [renderer] = FakeRenderer.made;

  const findMat = (scene: THREE.Scene): THREE.ShaderMaterial | null => {
    let found: THREE.ShaderMaterial | null = null;
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material instanceof THREE.ShaderMaterial) {
        found = mesh.material;
      }
    });
    return found;
  };

  viewport.update(stateWith({ viewMode: 'color', posterizeSteps: 4 }));
  let primaryMat = findMat(renderer.render.mock.lastCall![0] as THREE.Scene);
  expect(primaryMat!.uniforms.uViewMode.value).toBe(0);
  expect(primaryMat!.uniforms.uPosterizeSteps.value).toBe(4);

  viewport.update(stateWith({ viewMode: 'value', posterizeSteps: 4 }));
  primaryMat = findMat(renderer.render.mock.lastCall![0] as THREE.Scene);
  expect(primaryMat!.uniforms.uViewMode.value).toBe(1);

  const state = stateWith({ viewMode: 'posterize', posterizeSteps: 5 });
  viewport.update(state);
  primaryMat = findMat(renderer.render.mock.lastCall![0] as THREE.Scene);
  expect(primaryMat!.uniforms.uViewMode.value).toBe(2);
  expect(primaryMat!.uniforms.uPosterizeSteps.value).toBe(5);

  viewport.renderPresetThumbnail(state.materials[0], state.lights, 48);
  const thumbMat = findMat(renderer.render.mock.lastCall![0] as THREE.Scene);
  expect(thumbMat).not.toBeNull();
  expect(thumbMat).not.toBe(primaryMat);
  expect(thumbMat!.uniforms.uViewMode.value).toBe(0);
});
