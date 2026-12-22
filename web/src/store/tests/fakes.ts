import { vi } from 'vitest';
import { type AppSettings, DEFAULT_SETTINGS } from '../../cspBridge';
import { type AppStoreDeps, createAppStore } from '../appStore';
import { type FrameScheduler, createFrameScheduler } from '../frame';
import { createPopupStore } from '../popupStore';
import { createSettingsWindowStore } from '../settingsWindowStore';

export function fakeFrames() {
  const queue = new Map<number, () => void>();
  let next = 1;
  return {
    raf: vi.fn((cb: () => void) => {
      queue.set(next, cb);
      return next++;
    }),
    caf: vi.fn((handle: number) => void queue.delete(handle)),
    pending: () => queue.size,
    tick: () => {
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) cb();
    },
  };
}

/** The frames of the window itself, which mounted components paint in. */
export function fakeWindowFrames() {
  const frames = fakeFrames();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(frames.raf as never);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(frames.caf);
  return frames;
}

/** A bridge that records calls, and frames that run on `tick`. */
function fakeDeps() {
  const frames = fakeFrames();
  const frame = createFrameScheduler(frames.raf, frames.caf);
  const bridge = {
    pushColor: vi.fn<AppStoreDeps['bridge']['pushColor']>(),
    broadcastPickerColor: vi.fn<AppStoreDeps['bridge']['broadcastPickerColor']>(),
    broadcastPickerPrefs: vi.fn<AppStoreDeps['bridge']['broadcastPickerPrefs']>(),
    patchSettings: vi.fn(async (patch: Partial<AppSettings>) => patch as AppSettings),
    loadPresets: vi.fn(async (): Promise<string | null> => null),
    savePresets: vi.fn(async (_json: string) => {}),
    openSettingsWindow: vi.fn(async (_tab?: string) => {}),
    scanAndConnect: vi.fn(async () => {}),
    setWindowFocusable: vi.fn(async (_focusable: boolean) => {}),
    copyPngToClipboard: vi.fn(async (_dataUrl: string) => {}),
  };
  return { bridge, frame, tick: frames.tick, pending: frames.pending };
}

/** Mounted components paint through the window's own scheduler, so their tests pass that one. */
interface Overrides {
  frame?: FrameScheduler;
}

export function setup(overrides: Overrides = {}) {
  const deps = { ...fakeDeps(), ...overrides };
  const store = createAppStore(deps);
  return { ...deps, store, get: store.getState };
}

export function setupPopup(overrides: Overrides = {}) {
  const deps = { ...fakeDeps(), ...overrides };
  const store = createPopupStore(deps);
  return { ...deps, store, get: store.getState };
}

export function setupSettings() {
  let saved = DEFAULT_SETTINGS;
  const bridge = {
    patchSettings: vi.fn(async (patch: Partial<AppSettings>) => {
      saved = { ...saved, ...patch };
      return saved;
    }),
    closeSettingsWindow: vi.fn(async () => {}),
    scanAndConnect: vi.fn(async () => {}),
    reconnect: vi.fn(async () => {}),
    connectUrl: vi.fn(async (_url: string) => {}),
    disconnect: vi.fn(async () => {}),
  };
  const store = createSettingsWindowStore({ bridge });
  return { bridge, store, get: store.getState };
}
