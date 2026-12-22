// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

async function createBridge() {
  vi.resetModules();
  const { CspBridgeClient } = await import('../cspBridge');
  return new CspBridgeClient();
}

beforeEach(() => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  vi.useFakeTimers({ now: 1000 });
  vi.advanceTimersByTime(1000);
  invoke.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('sending colors', () => {
  const gray = (n: number) => ({ r: n, g: n, b: n });

  it('sends the first at once and then only the latest, 16 ms apart, to CSP', async () => {
    const bridge = await createBridge();
    bridge.pushColor({ r: 1.4, g: 2.6, b: 3 }, 28, 51);
    expect(invoke.mock.calls).toEqual([
      ['csp_set_color', { r: 1, g: 3, b: 3, hue: 28, saturation: 51 }],
    ]);
    bridge.pushColor(gray(4), 28, 0);
    bridge.pushColor(gray(0), 30, 100);
    vi.advanceTimersByTime(15);
    expect(invoke).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(invoke).toHaveBeenLastCalledWith('csp_set_color', { ...gray(0), hue: 30, saturation: 100 });
    vi.advanceTimersByTime(100);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('does the same for the other window, on its own clock', async () => {
    const bridge = await createBridge();
    bridge.pushColor(gray(1), 28, 51);
    bridge.broadcastPickerColor('main', gray(1), 28, 51);
    expect(invoke).toHaveBeenLastCalledWith('broadcast_picker_color', {
      source: 'main', ...gray(1), hue: 28, saturation: 51,
    });
    bridge.broadcastPickerColor('main', gray(2), 28, 51);
    bridge.broadcastPickerColor('main', gray(3), 28, 60);
    vi.advanceTimersByTime(100);
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(invoke.mock.lastCall![1]).toMatchObject({ ...gray(3), saturation: 60 });
  });
});
