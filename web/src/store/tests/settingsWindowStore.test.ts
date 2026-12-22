import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../cspBridge';
import { setupSettings } from './fakes';

const F5 = { vk: 0x74, alt: false, ctrl: false, shift: false, label: 'F5' };

afterEach(() => void vi.restoreAllMocks());

describe('settings window store', () => {
  it('rolls back only the edit that failed and reports it', async () => {
    const { get, bridge } = setupSettings();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    bridge.patchSettings.mockRejectedValueOnce('disk full');
    get().toggle('liveSync');
    get().save({ popupSize: 'large' });
    expect(get().settings).toMatchObject({ liveSync: false, popupSize: 'large' });
    await vi.waitFor(() => expect(get().toast).not.toBeNull());
    expect(get().toast?.text).toBe('Could not save settings: disk full');
    expect(get().settings).toEqual({ ...DEFAULT_SETTINGS, popupSize: 'large' });
  });

  it('gives a repeated error a new id', async () => {
    const { get, bridge } = setupSettings();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    bridge.patchSettings.mockRejectedValue('locked');
    get().toggle('liveSync');
    await vi.waitFor(() => expect(get().toast?.id).toBe(1));
    get().toggle('liveSync');
    await vi.waitFor(() => expect(get().toast?.id).toBe(2));
  });

  it('keeps an unsaved edit when another window changes a different field', () => {
    const { get } = setupSettings();
    get().save({ theme: 'light' });
    get().receiveSettings({ ...DEFAULT_SETTINGS, liveSync: false });
    expect(get().settings).toMatchObject({ theme: 'light', liveSync: false });
  });

  it('saves a recording to the hotkey it was started for, once', () => {
    const { get, bridge } = setupSettings();
    get().saveRecording(F5);
    expect(bridge.patchSettings).not.toHaveBeenCalled();
    get().toggleRecording('summonHotkey');
    get().toggleRecording('baseColorHotkey');
    get().saveRecording(F5);
    get().saveRecording(F5);
    expect(bridge.patchSettings.mock.calls).toEqual([[{ baseColorHotkey: F5 }]]);
    expect(get().recording).toBeNull();
  });

  it('resets every field, ends a recording and leaves the defaults writable', () => {
    const { get, bridge } = setupSettings();
    get().toggleRecording('summonHotkey');
    get().resetSettings();
    expect(get().recording).toBeNull();
    expect(bridge.patchSettings.mock.calls).toEqual([[DEFAULT_SETTINGS]]);
    get().openPage('window');
    expect(Object.isFrozen(get().settings.summonHotkey)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SETTINGS.summonHotkey)).toBe(false);
  });

  it('does not start a second connection while one is running', () => {
    const { get, bridge } = setupSettings();
    const { scanAndConnect, reconnect, connectUrl, disconnect } = get();
    scanAndConnect();
    expect(bridge.scanAndConnect).toHaveBeenCalledTimes(1);
    for (const status of [{ state: 'scanning' }, { state: 'connecting', host: 'a', port: 1 }] as const) {
      get().receiveCspStatus(status);
      scanAndConnect();
      reconnect();
      connectUrl('https://example.com');
    }
    expect(bridge.scanAndConnect).toHaveBeenCalledTimes(1);
    expect(bridge.reconnect).not.toHaveBeenCalled();
    expect(bridge.connectUrl).not.toHaveBeenCalled();
    disconnect();
    expect(bridge.disconnect).toHaveBeenCalledTimes(1);

    get().receiveCspStatus({ state: 'error', message: 'No QR code was found.' });
    reconnect();
    connectUrl('   ');
    connectUrl('  https://example.com/x ');
    expect(bridge.reconnect).toHaveBeenCalledTimes(1);
    expect(bridge.connectUrl.mock.calls).toEqual([['https://example.com/x']]);
  });
});
