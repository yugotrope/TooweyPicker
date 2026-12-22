// @vitest-environment happy-dom
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AppSettings, type CspStatus, DEFAULT_SETTINGS } from '../../../cspBridge';
import { createDefaultPresets } from '../../../state';
import { fakeWindowFrames } from '../../../store/tests/fakes';
import { pointer, stubCanvas2d } from '../../../tests/dom';
import type { FakeRenderer } from '../../../tests/webgl';

type Handler = (payload: unknown) => void;
const rust = vi.hoisted(() => ({
  events: new Map<string, (payload: unknown) => void>(),
  loadSettings: null as unknown as () => Promise<unknown>,
  loadPresets: null as unknown as () => Promise<string | null>,
  startListening: null as unknown as () => Promise<void>,
  reveal: null as unknown as () => Promise<void>,
}));

vi.mock('three', async (load) => ({
  ...(await load<typeof import('three')>()),
  WebGLRenderer: (await import('../../../tests/webgl')).FakeRenderer,
}));
vi.mock('../../../cspBridge', async (load) => {
  const actual = await load<typeof import('../../../cspBridge')>();
  const on = (event: string) => async (cb: Handler) => {
    await rust.startListening();
    if (rust.events.has(event)) throw new Error(`Second listener for ${event}`);
    rust.events.set(event, cb);
    return () => rust.events.delete(event);
  };
  class CspBridgeClient {
    onSettingsChanged = on('settings');
    onStatusChanged = on('status');
    onSetBaseColor = on('base');
    onColorChanged = on('color');
    onPickerPrefsSync = on('prefs');
    onPickerColorSync = on('popupColor');
    getSettings = () => rust.loadSettings();
    getStatus = async (): Promise<CspStatus> => ({ state: 'disconnected' });
    loadPresets = () => rust.loadPresets();
    showWindowNoActivate = () => rust.reveal();
    pushColor() {}
    broadcastPickerColor() {}
    broadcastPickerPrefs() {}
  }
  return { ...actual, CspBridgeClient };
});

const RED = { r: 200, g: 20, b: 30 };
const SAVED: AppSettings = {
  ...DEFAULT_SETTINGS, theme: 'light', defaultPickerMode: 'luma', lumaMode: 'full', liveSync: false,
};
const EVENTS = ['base', 'color', 'popupColor', 'prefs', 'settings', 'status'];

const app = () => document.getElementById('app')!;
const send = (event: string, payload: unknown) => act(() => rust.events.get(event)!(payload));
const buttonNamed = (text: string) =>
  [...app().querySelectorAll('button')].find((b) => b.textContent === text)!;
const palette = () =>
  app().querySelector<HTMLCanvasElement>('[aria-label="Every color at the current value"]')!;
const lost = () => act(() => void window.dispatchEvent(new Event('beforeunload')));
const start = async () => act(async () => void (await import('../main')));
const started = () => act(() => vi.waitFor(() => expect([...rust.events.keys()].sort()).toEqual(EVENTS)));

/** What is on screen when the window is shown. */
const reveal = vi.fn(async () => {});
let frames: ReturnType<typeof fakeWindowFrames>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  stubCanvas2d();
  frames = fakeWindowFrames();
  rust.loadSettings = async () => DEFAULT_SETTINGS;
  rust.loadPresets = async () => null;
  rust.startListening = async () => {};
  rust.reveal = reveal;
  document.documentElement.setAttribute('style', 'background:#0f0f0f');
  document.body.innerHTML = '<div id="app"></div>';
  vi.resetModules();
});
afterEach(() => {
  lost();
  rust.events.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  reveal.mockReset().mockResolvedValue();
});

describe('startup', () => {
  it('shows the window once, with the saved settings and presets painted', async () => {
    const presets = createDefaultPresets();
    presets[0]!.name = 'Mine';
    rust.loadSettings = async () => SAVED;
    rust.loadPresets = async () => JSON.stringify(presets);
    reveal.mockImplementation(async () => {
      expect([...rust.events.keys()].sort()).toEqual(EVENTS);
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(document.documentElement.style.background).toBe('');
      expect(palette().closest('[hidden]')).toBeNull();
      // The hidden window got no frame, so this was painted by hand: Full draws half the texels.
      expect(palette().width).toBe(122);
      expect(buttonNamed('Full').getAttribute('aria-pressed')).toBe('true');
      expect(frames.pending()).toBe(0);
    });
    await start();
    await started();
    await vi.waitFor(() => expect(reveal).toHaveBeenCalledTimes(1));
    await expect(reveal.mock.results[0].value).resolves.toBeUndefined();
    act(() => buttonNamed('Presets').click());
    act(frames.tick);
    expect(app().querySelector('[title="Mine (slot 1)"]')).not.toBeNull();
  });

  it('shows it after 400 ms if the settings take longer, and not again', async () => {
    vi.useFakeTimers();
    let load!: (settings: AppSettings) => void;
    rust.loadSettings = () => new Promise((resolve) => (load = resolve));
    await start();
    await act(() => vi.advanceTimersByTimeAsync(399));
    expect(reveal).not.toHaveBeenCalled();
    // The defaults were painted when everything was mounted.
    expect(app().querySelector<HTMLInputElement>('[aria-label="Hex color"]')!.value).toBe('#8052CD');
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(reveal).toHaveBeenCalledTimes(1);
    load(SAVED);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(rust.events.size).toBe(EVENTS.length);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(reveal).toHaveBeenCalledTimes(1);
  });
});

it('paints a commit before the handler returns, with the selection it changed', async () => {
  await start();
  await started();
  const canvas = app().querySelector('.viewport-canvas')!;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
  const press = { clientX: 50, clientY: 50 };
  act(() => {
    pointer(canvas, 'pointerdown', press);
    pointer(canvas, 'pointerup', press);
    expect(app().textContent).toContain('Picked color');
    expect(buttonNamed('Base').getAttribute('aria-pressed')).toBe('false');
    expect(app().querySelector<HTMLInputElement>('[aria-label="Hex color"]')!.value).toBe('#FFFFFF');
    expect(frames.pending()).toBe(0);
  });
});

it('shows what other windows and Clip Studio Paint send', async () => {
  await start();
  await started();
  send('color', RED);
  act(frames.tick);
  expect(app().querySelector<HTMLInputElement>('[aria-label="Hex color"]')!.value).toBe('#C8141E');
  send('status', { state: 'error', message: 'No QR code was found.' });
  expect(app().querySelector('header [role="status"]')!.textContent).toBe('Failed, retry');
  expect(app().querySelector('.toast.show')!.textContent).toBe('No QR code was found.');
  send('prefs', { source: 'popup', valueLocked: true, wheelShape: 'square', lumaMode: 'full' });
  expect(palette().closest('[hidden]')).toBeNull();
});

it('follows the height of the window and its visibility, until it goes away', async () => {
  const query = Object.assign(new EventTarget(), { matches: false });
  vi.spyOn(window, 'matchMedia').mockReturnValue(query as never);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  await start();
  await started();
  const wheel = app().querySelector<HTMLElement>('[aria-label="Color wheel"]')!;
  expect(wheel.style.width).toBe('200px');
  query.matches = true;
  act(() => void query.dispatchEvent(new Event('change')));
  act(frames.tick);
  expect(wheel.style.width).toBe('176px');

  const inactive = () => document.documentElement.hasAttribute('data-window-inactive');
  const setVisibility = (state: DocumentVisibilityState) => {
    visibility.mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.dispatchEvent(new Event('blur'));
  expect(inactive()).toBe(false);
  setVisibility('hidden');
  expect(inactive()).toBe(true);
  setVisibility('visible');
  expect(inactive()).toBe(false);

  const stop = vi.spyOn(query, 'removeEventListener');
  lost();
  expect(stop).toHaveBeenCalledTimes(1);
  setVisibility('hidden');
  expect(inactive()).toBe(false);
});

describe('when the window goes away', () => {
  it('releases its listeners, widgets and frames', async () => {
    await start();
    await started();
    const { WebGLRenderer } = (await import('three')) as unknown as { WebGLRenderer: typeof FakeRenderer };
    WebGLRenderer.made.splice(0, WebGLRenderer.made.length - 2);
    send('color', RED);
    expect(frames.pending()).toBe(1);
    lost();
    expect(rust.events.size).toBe(0);
    expect(app().childNodes).toHaveLength(0);
    expect(frames.pending()).toBe(0);
    expect(WebGLRenderer.made.map((r) => r.forceContextLoss.mock.calls.length)).toEqual([1, 1]);
  });

  it('releases a listener that starts afterwards', async () => {
    const pending: (() => void)[] = [];
    rust.startListening = () => new Promise((resolve) => pending.push(resolve));
    await start();
    expect(pending).toHaveLength(1);
    lost();
    rust.startListening = async () => {};
    for (const resolve of pending) resolve();
    await vi.waitFor(() => expect(reveal).toHaveBeenCalled());
    expect(rust.events.size).toBe(0);
  });
});
