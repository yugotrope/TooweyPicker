import { subscribeWithSelector } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { createStore } from 'zustand/vanilla';
import { type RGB, rgbToOklab } from '../color/conversions';
import type { LumaPaletteMode } from '../color/oklabSlice';
import type {
  AppSettings,
  CspBridgeClient,
  PickedColor,
  PickerColorPayload,
  PickerPrefsPayload,
  PopupSize,
} from '../cspBridge';
import type { PickerMode, WheelShape } from '../state';
import {
  type ColorEdit,
  type EditedColor,
  type PublishDeps,
  publishEdit,
  setCurrentColor,
} from './colorEdit';

export interface PopupData extends EditedColor {
  /** The color the popup was opened with. */
  originalColor: RGB;
  mode: PickerMode;
  wheelShape: WheelShape;
  lumaMode: LumaPaletteMode;
  chromaticLumaSlider: boolean;
  liveSync: boolean;
  popupSize: PopupSize;
}

interface PopupActions {
  /** Starts over from the color CSP reported. */
  open: (rgb: RGB) => void;
  applyColor: (rgb: RGB, edit: ColorEdit) => void;
  /** A value scale edit: `L` is the new locked value. */
  applyValue: (L: number, rgb: RGB, commit: boolean) => void;
  restoreOriginalColor: () => void;

  receiveCspColor: (color: PickedColor) => void;
  receiveMainColor: (payload: PickerColorPayload) => void;
  receivePickerPrefs: (prefs: PickerPrefsPayload) => void;
  applyAppSettings: (next: AppSettings) => void;

  setMode: (mode: PickerMode) => void;
  setWheelShape: (shape: WheelShape) => void;
  setLumaMode: (mode: LumaPaletteMode) => void;
}

interface PopupStoreDeps extends PublishDeps {
  bridge: PublishDeps['bridge'] & Pick<CspBridgeClient, 'broadcastPickerPrefs'>;
}

function createInitialData(): PopupData {
  const color = { r: 128, g: 82, b: 205 };
  return {
    originalColor: color,
    currentColor: { ...color },
    hueCache: 262,
    saturationCache: 60,
    lockedOklabL: rgbToOklab(color).L,
    mode: 'wheel',
    wheelShape: 'triangle',
    lumaMode: 'focused',
    chromaticLumaSlider: true,
    liveSync: true,
    popupSize: 'medium',
  };
}

/** Opening the palette locks the value of the color on screen. */
function changeMode(state: PopupData, next: PickerMode): void {
  if (state.mode !== 'luma' && next === 'luma') {
    state.lockedOklabL = rgbToOklab(state.currentColor).L;
  }
  state.mode = next;
}

/** State and actions of the popup. Every write goes through `set`, which freezes it. */
export function createPopupStore({ bridge, frame }: PopupStoreDeps) {
  return createStore<PopupData & PopupActions>()(
    subscribeWithSelector(
      immer((set, get) => {
        let lastAppliedSettings: AppSettings | null = null;

        /** An edit made in this window, which CSP and the main window need to hear about. */
        const applyEdit = (rgb: RGB, edit: ColorEdit, lockedL?: number) => {
          set((state) => {
            setCurrentColor(state, rgb, edit);
            if (lockedL !== undefined) state.lockedOklabL = lockedL;
          });
          publishEdit({ bridge, frame }, 'popup', rgb, get(), edit.commit);
        };

        const receiveExternalColor = ({ r, g, b, ...picked }: PickedColor) =>
          set((state) => setCurrentColor(state, { r, g, b }, picked));

        const broadcastPrefs = () => {
          const { mode, wheelShape, lumaMode } = get();
          bridge.broadcastPickerPrefs({
            source: 'popup',
            valueLocked: mode === 'luma',
            wheelShape,
            lumaMode,
          });
        };

        return {
          ...createInitialData(),

          open: (rgb) =>
            set((state) => {
              state.originalColor = { ...rgb };
              setCurrentColor(state, rgb);
            }),
          applyColor: (rgb, edit) => applyEdit(rgb, edit),
          applyValue: (L, rgb, commit) => applyEdit(rgb, { commit, keepLockedL: true }, L),
          restoreOriginalColor: () => applyEdit(get().originalColor, { commit: true }),

          receiveCspColor: receiveExternalColor,
          receiveMainColor: ({ source, ...color }) => {
            if (source !== 'popup') receiveExternalColor(color);
          },
          receivePickerPrefs: (prefs) => {
            if (prefs.source === 'popup') return;
            set((state) => {
              changeMode(state, prefs.valueLocked ? 'luma' : 'wheel');
              state.wheelShape = prefs.wheelShape;
              state.lumaMode = prefs.lumaMode;
            });
          },
          applyAppSettings: (next) => {
            const prev = lastAppliedSettings;
            lastAppliedSettings = { ...next };
            set((state) => {
              state.chromaticLumaSlider = next.chromaticLumaSlider;
              state.liveSync = next.liveSync;
              state.popupSize = next.popupSize;
              // Choices made in this window last until the saved default itself changes.
              if (!prev || prev.defaultPickerMode !== next.defaultPickerMode) {
                changeMode(state, next.defaultPickerMode);
              }
              if (!prev || prev.wheelShape !== next.wheelShape) state.wheelShape = next.wheelShape;
              if (!prev || prev.lumaMode !== next.lumaMode) state.lumaMode = next.lumaMode;
            });
          },

          setMode: (mode) => {
            set((state) => changeMode(state, mode));
            broadcastPrefs();
          },
          setWheelShape: (wheelShape) => {
            set({ wheelShape });
            broadcastPrefs();
          },
          setLumaMode: (lumaMode) => {
            set({ lumaMode });
            broadcastPrefs();
          },
        };
      })
    )
  );
}

export type PopupStore = ReturnType<typeof createPopupStore>;
