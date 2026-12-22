// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type AppSettings, DEFAULT_SETTINGS, type PickerColorPayload } from '../../../cspBridge';
import { fakeWindowFrames } from '../../../store/tests/fakes';
import { stubCanvas2d } from '../../../tests/dom';

type Handler = (payload: unknown) => void;
const { events, listening } = vi.hoisted(() => ({
  events: new Map<string, (payload: unknown) => void>(),
  /** What every listener waits for before it starts. */
  listening: { ready: Promise.resolve() },
}));

vi.mock('../../../cspBridge', async (load) => {
  const on = (event: string) => async (cb: Handler) => {
    await listening.ready;
    events.set(event, cb);
    return () => events.delete(event);
  };
  const actual = await load<typeof import('../../../cspBridge')>();
  class CspBridgeClient {
    onSettingsChanged = on('settings');
    onPopupOpen = on('open');
    onColorChanged = on('color');
    onPickerPrefsSync = on('prefs');
    onPickerColorSync = on('mainColor');
    getSettings = async () => actual.DEFAULT_SETTINGS;
    pushColor() {}
    broadcastPickerColor() {}
    broadcastPickerPrefs() {}
  }
  return { ...actual, CspBridgeClient };
});

const RED = { r: 200, g: 20, b: 30 };
const send = {
  open: (rgb: typeof RED) => events.get('open')!(rgb),
  settings: (patch: Partial<AppSettings>) => events.get('settings')!({ ...DEFAULT_SETTINGS, ...patch }),
  mainColor: (payload: PickerColorPayload) => events.get('mainColor')!(payload),
};
const app = () => document.getElementById('popup-app')!;
const labelled = (label: string) => app().querySelector<HTMLElement>(`[aria-label="${label}"]`)!;

const started = () => vi.waitFor(() => expect(events.size).toBe(5));

let frames: ReturnType<typeof fakeWindowFrames>;
beforeEach(async () => {
  stubCanvas2d();
  frames = fakeWindowFrames();
  document.body.innerHTML = '<div id="popup-app"></div>';
  vi.resetModules();
  await import('../main');
  await started();
});
afterEach(() => {
  window.dispatchEvent(new Event('beforeunload'));
  vi.restoreAllMocks();
});

it('shows the color and the layout of `popup:open` before the event handler returns', () => {
  // The hidden window gets no frames, so this is still waiting when the popup opens.
  send.mainColor({ source: 'main', r: 1, g: 2, b: 3 });
  send.settings({ defaultPickerMode: 'luma', lumaMode: 'focused', popupSize: 'large' });
  send.open(RED);

  expect(app().textContent).toContain('#C8141E');
  expect(labelled('Color wheel').closest('[hidden]')).not.toBeNull();
  const palette = labelled('Every color at the current value') as HTMLCanvasElement;
  expect(palette.closest('[hidden]')).toBeNull();
  expect(palette.width).toBe(248);
  expect(labelled('Focused palette').getAttribute('aria-pressed')).toBe('true');
  expect(frames.pending()).toBe(0);
});

it('applies the theme', () => {
  expect(document.documentElement.dataset.theme).toBe('dark');
  send.settings({ theme: 'light' });
  expect(document.documentElement.dataset.theme).toBe('light');
});

it('releases its listeners, widgets and frames when the window goes away', () => {
  send.mainColor({ source: 'main', ...RED });
  expect(frames.pending()).toBe(1);
  window.dispatchEvent(new Event('beforeunload'));
  expect(events.size).toBe(0);
  expect(app().childNodes).toHaveLength(0);
  expect(frames.pending()).toBe(0);
});

it('releases a listener that starts after the window went away', async () => {
  window.dispatchEvent(new Event('beforeunload'));
  let begin!: () => void;
  listening.ready = new Promise((resolve) => (begin = resolve));
  document.body.innerHTML = '<div id="popup-app"></div>';
  vi.resetModules();
  await import('../main');
  window.dispatchEvent(new Event('beforeunload'));
  begin();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(events.size).toBe(0);
});
