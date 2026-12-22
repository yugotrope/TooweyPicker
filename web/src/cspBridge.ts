import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { RGB } from './color/conversions';
import type { LumaPaletteMode } from './color/oklabSlice';
import type { PickerMode, WheelShape } from './state';

export type ThemeMode = 'dark' | 'light';
export type PopupSize = 'small' | 'medium' | 'large';
export type LaunchPosition =
  | 'topLeft'
  | 'top'
  | 'topRight'
  | 'left'
  | 'right'
  | 'bottomLeft'
  | 'bottom'
  | 'bottomRight';

export interface HotkeyConfig {
  vk: number;
  alt: boolean;
  ctrl: boolean;
  shift: boolean;
  label: string;
}

export interface AppSettings {
  theme: ThemeMode;
  autoHideWithCsp: boolean;
  liveSync: boolean;
  dynamicPopupEnabled: boolean;
  defaultPickerMode: PickerMode;
  wheelShape: WheelShape;
  lumaMode: LumaPaletteMode;
  chromaticLumaSlider: boolean;
  popupSize: PopupSize;
  launchPosition: LaunchPosition;
  triggerAltClick: boolean;
  triggerRightClick: boolean;
  triggerEyedropperTool: boolean;
  summonHotkey: HotkeyConfig;
  baseColorHotkey: HotkeyConfig;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  autoHideWithCsp: false,
  liveSync: true,
  dynamicPopupEnabled: true,
  defaultPickerMode: 'wheel',
  wheelShape: 'triangle',
  lumaMode: 'focused',
  chromaticLumaSlider: true,
  popupSize: 'medium',
  launchPosition: 'topRight',
  triggerAltClick: true,
  triggerRightClick: true,
  triggerEyedropperTool: false,
  summonHotkey: {
    vk: 0x43,
    alt: true,
    ctrl: false,
    shift: false,
    label: 'Alt+C',
  },
  baseColorHotkey: {
    vk: 0x42,
    alt: true,
    ctrl: false,
    shift: false,
    label: 'Alt+B',
  },
};

export interface PickerPrefsPayload {
  source: 'main' | 'popup' | 'settings';
  valueLocked: boolean;
  wheelShape: WheelShape;
  lumaMode: LumaPaletteMode;
}

/** A color with the hue (degrees) and HSV saturation (0..100) it was picked with, if known. */
export interface PickedColor extends RGB {
  hue?: number | null;
  saturation?: number | null;
}

export interface PickerColorPayload extends PickedColor {
  source: string;
}

export type CspStatus =
  | { state: 'disconnected'; message?: string | null }
  | { state: 'scanning' }
  | { state: 'connecting'; host: string; port: number }
  | { state: 'connected'; host: string; port: number }
  | { state: 'error'; message: string };

/** False in the browser preview, which has no Rust side. */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const roundRgb = ({ r, g, b }: RGB): RGB => ({
  r: Math.round(r),
  g: Math.round(g),
  b: Math.round(b),
});

export class CspBridgeClient {
  private lastSendAt = 0;
  private pendingColor: PickedColor | null = null;
  private timer: number | null = null;
  private lastBroadcastAt = 0;
  private pendingBroadcast: PickerColorPayload | null = null;
  private broadcastTimer: number | null = null;
  private settingsWrites: Promise<unknown> = Promise.resolve();
  private readonly minIntervalMs = 16; // ~60fps cap

  async getStatus(): Promise<CspStatus> {
    if (!isTauri) return { state: 'disconnected', message: 'Browser preview mode' };
    return invoke<CspStatus>('csp_get_status');
  }

  async scanAndConnect(): Promise<void> {
    if (!isTauri) return;
    await invoke('csp_scan_and_connect');
  }

  async connectUrl(url: string): Promise<void> {
    if (!isTauri) return;
    await invoke('csp_connect_url', { url });
  }

  async reconnect(): Promise<void> {
    if (!isTauri) return;
    await invoke('csp_reconnect');
  }

  async disconnect(): Promise<void> {
    if (!isTauri) return;
    await invoke('csp_disconnect');
  }

  pushColor(rgb: RGB, hue: number, saturation: number): void {
    if (!isTauri) return;
    this.pendingColor = { ...roundRgb(rgb), hue, saturation };
    if (this.timer !== null) return;
    const send = () => {
      this.timer = null;
      this.lastSendAt = performance.now();
      void invoke('csp_set_color', { ...this.pendingColor }).catch((err) =>
        console.warn('csp_set_color failed:', err)
      );
    };
    const wait = this.lastSendAt + this.minIntervalMs - performance.now();
    if (wait <= 0) send();
    else this.timer = window.setTimeout(send, wait);
  }

  async showWindowNoActivate(): Promise<void> {
    if (!isTauri) return;
    await invoke('show_window_no_activate');
  }

  async setWindowFocusable(focusable: boolean): Promise<void> {
    if (!isTauri) return;
    await invoke('set_window_focusable', { focusable });
  }

  async getSettings(): Promise<AppSettings> {
    if (!isTauri) {
      try {
        const raw = localStorage.getItem('toowey_settings');
        if (raw) {
          return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
        }
      } catch {
        // Ignore corrupt preview storage
      }
      return {
        ...DEFAULT_SETTINGS,
        summonHotkey: { ...DEFAULT_SETTINGS.summonHotkey },
        baseColorHotkey: { ...DEFAULT_SETTINGS.baseColorHotkey },
      };
    }
    return invoke<AppSettings>('get_settings');
  }

  /** Saves only the given fields. Calls run in order so the last of two quick edits wins. */
  patchSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const run = this.settingsWrites.then(() => this.sendSettingsPatch(patch));
    this.settingsWrites = run.catch(() => {});
    return run;
  }

  private async sendSettingsPatch(patch: Partial<AppSettings>): Promise<AppSettings> {
    if (!isTauri) {
      const next = { ...(await this.getSettings()), ...patch };
      localStorage.setItem('toowey_settings', JSON.stringify(next));
      return next;
    }
    return invoke<AppSettings>('patch_settings', { patch });
  }

  async openSettingsWindow(tab?: string): Promise<void> {
    if (!isTauri) return;
    await invoke('open_settings_window', { tab: tab ?? null });
  }

  async closeSettingsWindow(): Promise<void> {
    if (!isTauri) return;
    await invoke('close_settings_window');
  }

  broadcastPickerPrefs(prefs: PickerPrefsPayload): void {
    if (!isTauri) return;
    void invoke('broadcast_picker_prefs', {
      source: prefs.source,
      valueLocked: prefs.valueLocked,
      wheelShape: prefs.wheelShape,
      lumaMode: prefs.lumaMode,
    }).catch((err) => console.warn('broadcast_picker_prefs failed:', err));
  }

  broadcastPickerColor(source: string, rgb: RGB, hue: number, saturation: number): void {
    if (!isTauri) return;
    this.pendingBroadcast = { source, ...roundRgb(rgb), hue, saturation };
    if (this.broadcastTimer !== null) return;
    const send = () => {
      this.broadcastTimer = null;
      this.lastBroadcastAt = performance.now();
      void invoke('broadcast_picker_color', { ...this.pendingBroadcast }).catch((err) =>
        console.warn('broadcast_picker_color failed:', err)
      );
    };
    const wait = this.lastBroadcastAt + this.minIntervalMs - performance.now();
    if (wait <= 0) send();
    else this.broadcastTimer = window.setTimeout(send, wait);
  }

  async copyPngToClipboard(dataUrl: string): Promise<void> {
    if (!isTauri) {
      // Browser fallback: download or copy
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      if (navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      }
      return;
    }
    await invoke('copy_png_base64_to_clipboard', { dataUrl });
  }

  async loadPresets(): Promise<string | null> {
    if (!isTauri) return localStorage.getItem('toowey_presets');
    return invoke<string | null>('load_presets');
  }

  async savePresets(json: string): Promise<void> {
    if (!isTauri) {
      localStorage.setItem('toowey_presets', json);
      return;
    }
    await invoke('save_presets', { json });
  }

  async onStatusChanged(cb: (status: CspStatus) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<CspStatus>('csp:status-changed', (e) => cb(e.payload));
  }

  async onColorChanged(cb: (color: PickedColor) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<PickedColor>('csp:color-changed', (e) => cb(e.payload));
  }

  async onPopupOpen(cb: (rgb: RGB) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<RGB>('popup:open', (e) => cb(e.payload));
  }

  async onPickerPrefsSync(cb: (prefs: PickerPrefsPayload) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<PickerPrefsPayload>('picker:prefs-sync', (e) => cb(e.payload));
  }

  async onPickerColorSync(cb: (payload: PickerColorPayload) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<PickerColorPayload>('picker:color-sync', (e) => cb(e.payload));
  }

  async onSettingsChanged(cb: (settings: AppSettings) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<AppSettings>('settings:changed', (e) => cb(e.payload));
  }

  async onSettingsOpenTab(cb: (tab: string) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<string>('settings:open-tab', (e) => cb(e.payload));
  }

  async onSettingsHidden(cb: () => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen('settings:hidden', () => cb());
  }

  async onSetBaseColor(cb: (rgb: RGB | null) => void): Promise<UnlistenFn> {
    if (!isTauri) return () => {};
    return listen<RGB | null>('viewport:set-base-color', (e) => cb(e.payload));
  }
}
