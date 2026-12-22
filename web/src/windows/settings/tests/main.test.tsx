// @vitest-environment happy-dom
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type AppSettings, type CspStatus, DEFAULT_SETTINGS } from '../../../cspBridge';
import { stubCanvas2d } from '../../../tests/dom';

type Handler = (payload: unknown) => void;
const rust = vi.hoisted(() => ({
  events: new Map<string, (payload: unknown) => void>(),
  loadSettings: null as unknown as () => Promise<unknown>,
  startListening: null as unknown as () => Promise<void>,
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
    onSettingsOpenTab = on('page');
    onSettingsHidden = on('hidden');
    getSettings = () => rust.loadSettings();
    getStatus = async (): Promise<CspStatus> => ({ state: 'disconnected' });
    patchSettings = () => new Promise(() => {});
  }
  return { ...actual, CspBridgeClient };
});

const send = (event: string, payload: unknown) => act(() => rust.events.get(event)!(payload));
const app = () => document.getElementById('settings-app')!;
const title = () => app().querySelector('section:not([hidden]) h1')?.textContent;
const buttonNamed = (text: string) =>
  [...app().querySelectorAll('button')].find((b) => b.textContent === text)!;
const theme = () => document.documentElement.dataset.theme;

const start = async () => act(async () => void (await import('../main')));
const started = () => act(() => vi.waitFor(() => expect(rust.events.size).toBe(4)));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  stubCanvas2d();
  rust.loadSettings = async () => DEFAULT_SETTINGS;
  rust.startListening = async () => {};
  document.documentElement.setAttribute('style', 'background:#0f0f0f');
  document.body.innerHTML = '<div id="settings-app"></div>';
  vi.resetModules();
});
afterEach(() => {
  act(() => void window.dispatchEvent(new Event('beforeunload')));
  rust.events.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('opens the page another window asks for', async () => {
  await start();
  await started();
  expect(title()).toBe('Dynamic Color Picker');
  send('page', 'connection');
  expect(title()).toBe('Connection');
  send('page', 'nowhere');
  expect(title()).toBe('Connection');
  send('page', 'window');
  expect(title()).toBe('Window');
});

it('opens it even if the settings have not loaded yet', async () => {
  let load!: (settings: AppSettings) => void;
  rust.loadSettings = () => new Promise((resolve) => (load = resolve));
  await start();
  await act(() => vi.waitFor(() => expect(rust.events.has('page')).toBe(true)));
  send('page', 'connection');
  load(DEFAULT_SETTINGS);
  await started();
  expect(title()).toBe('Connection');
});

it('applies the theme from the start, from an edit and from another window', async () => {
  document.documentElement.dataset.theme = '';
  await start();
  await started();
  expect(theme()).toBe('dark');
  expect(document.documentElement.style.background).toBe('');
  act(() => buttonNamed('Light').click());
  expect(theme()).toBe('light');
  act(() => buttonNamed('Dark').click());
  expect(theme()).toBe('dark');
});

it('shows settings and a status that arrive from elsewhere', async () => {
  await start();
  await started();
  expect(app().querySelector('[role="status"]')?.textContent).toBe('Not connected');
  send('settings', { ...DEFAULT_SETTINGS, theme: 'light', popupSize: 'small' });
  expect(theme()).toBe('light');
  expect(buttonNamed('Small').getAttribute('aria-pressed')).toBe('true');
  send('status', { state: 'scanning' });
  expect(app().querySelector('[role="status"]')?.textContent).toBe('Scanning…');
});

it('stops recording a hotkey when the window is closed, because closing only hides it', async () => {
  await start();
  await started();
  const recorder = () => app().querySelector<HTMLElement>('[data-hotkey-recorder]')!;
  act(() => recorder().click());
  expect(recorder().textContent).toBe('Press keys');
  send('hidden', null);
  expect(recorder().textContent).toBe('Alt+C');
});

it('releases its listeners when the window goes away', async () => {
  await start();
  await started();
  act(() => void window.dispatchEvent(new Event('beforeunload')));
  expect(rust.events.size).toBe(0);
  expect(app().childNodes).toHaveLength(0);
});

it('releases a listener that starts after the window went away', async () => {
  const pending: (() => void)[] = [];
  rust.startListening = () => new Promise((resolve) => pending.push(resolve));
  await start();
  expect(pending).toHaveLength(2);
  act(() => void window.dispatchEvent(new Event('beforeunload')));
  rust.startListening = async () => {};
  for (const resolve of pending) resolve();
  await vi.waitFor(() => expect(rust.events.size).toBe(0));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(rust.events.size).toBe(0);
});
