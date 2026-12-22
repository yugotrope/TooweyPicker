import { subscribeWithSelector } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { createStore } from 'zustand/vanilla';
import type { ToastMessage } from '../components/Toast';
import {
  type AppSettings,
  type CspBridgeClient,
  type CspStatus,
  DEFAULT_SETTINGS,
  type HotkeyConfig,
} from '../cspBridge';
import { isBusy } from '../cspStatus';
import { SettingsStore } from '../settingsStore';

export type SettingsPage = 'connection' | 'window' | 'picker';
export type HotkeyField = 'summonHotkey' | 'baseColorHotkey';
export type ToggleField = {
  [K in keyof AppSettings]: AppSettings[K] extends boolean ? K : never;
}[keyof AppSettings];

interface SettingsWindowData {
  /** Saved settings with unsaved edits on top. Only `SettingsStore` produces them. */
  settings: AppSettings;
  /** Null until the first status arrives. */
  cspStatus: CspStatus | null;
  page: SettingsPage;
  /** Tells opening the current page again, which scrolls it to the top, from no change. */
  pageOpenCount: number;
  /** The hotkey that takes the next key or mouse button. */
  recording: HotkeyField | null;
  toast: ToastMessage | null;
}

interface SettingsWindowActions {
  /** Pass only the fields the user changed. */
  save: (patch: Partial<AppSettings>) => void;
  toggle: (field: ToggleField) => void;
  resetSettings: () => void;
  receiveSettings: (next: AppSettings) => void;

  openPage: (page: SettingsPage) => void;
  closeWindow: () => void;

  toggleRecording: (field: HotkeyField) => void;
  cancelRecording: () => void;
  saveRecording: (hotkey: HotkeyConfig) => void;

  receiveCspStatus: (status: CspStatus) => void;
  scanAndConnect: () => void;
  reconnect: () => void;
  connectUrl: (url: string) => void;
  disconnect: () => void;
}

interface SettingsWindowDeps {
  bridge: Pick<
    CspBridgeClient,
    | 'patchSettings'
    | 'closeSettingsWindow'
    | 'scanAndConnect'
    | 'reconnect'
    | 'connectUrl'
    | 'disconnect'
  >;
}

/** A copy, because the store freezes what it holds. */
const defaultSettings = (): AppSettings => structuredClone(DEFAULT_SETTINGS);

/** State and actions of the Settings window. Every write goes through `set`, which freezes it. */
export function createSettingsWindowStore({ bridge }: SettingsWindowDeps) {
  return createStore<SettingsWindowData & SettingsWindowActions>()(
    subscribeWithSelector(
      immer((set, get) => {
        const edits = new SettingsStore(defaultSettings(), {
          save: (patch) => bridge.patchSettings(patch),
          onChange: (settings) => set({ settings }),
          onSaveError: (err) => {
            console.error('Failed to save settings:', err);
            set((state) => {
              state.toast = {
                id: (state.toast?.id ?? 0) + 1,
                text: `Could not save settings: ${String(err)}`,
              };
            });
          },
        });
        const save = (patch: Partial<AppSettings>) => void edits.persist(patch);

        const connect = (start: () => Promise<void>) => {
          const { cspStatus } = get();
          if (!cspStatus || !isBusy(cspStatus)) void start();
        };

        return {
          settings: edits.current,
          cspStatus: null,
          page: 'picker',
          pageOpenCount: 0,
          recording: null,
          toast: null,

          save,
          toggle: (field) => save({ [field]: !get().settings[field] }),
          resetSettings: () => {
            set({ recording: null });
            save(defaultSettings());
          },
          receiveSettings: (next) => edits.receive(next),

          openPage: (page) =>
            set((state) => {
              state.page = page;
              state.pageOpenCount += 1;
            }),
          closeWindow: () => void bridge.closeSettingsWindow(),

          toggleRecording: (field) =>
            set((state) => {
              state.recording = state.recording === field ? null : field;
            }),
          cancelRecording: () => set({ recording: null }),
          saveRecording: (hotkey) => {
            const { recording } = get();
            if (!recording) return;
            set({ recording: null });
            save({ [recording]: hotkey });
          },

          receiveCspStatus: (cspStatus) => set({ cspStatus }),
          scanAndConnect: () => connect(() => bridge.scanAndConnect()),
          reconnect: () => connect(() => bridge.reconnect()),
          connectUrl: (text) => {
            const url = text.trim();
            if (url) connect(() => bridge.connectUrl(url));
          },
          disconnect: () => void bridge.disconnect(),
        };
      })
    )
  );
}

export type SettingsWindowStore = ReturnType<typeof createSettingsWindowStore>;
