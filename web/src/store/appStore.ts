import { subscribeWithSelector } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { createStore } from 'zustand/vanilla';
import { resolveSaturation } from '../color/colorMemory';
import { type RGB, rgbToOklab } from '../color/conversions';
import type { LumaPaletteMode } from '../color/oklabSlice';
import { resolveStableHue } from '../color/wheelMath';
import type { ToastMessage } from '../components/Toast';
import type {
  AppSettings,
  CspBridgeClient,
  CspStatus,
  PickedColor,
  PickerColorPayload,
  PickerPrefsPayload,
} from '../cspBridge';
import { isBusy } from '../cspStatus';
import {
  type PickerTab,
  type PickerView,
  applySharedMode,
  isMaterialTarget,
  isValueLocked,
  lightOfTarget,
  openTab,
} from '../pickerTabs';
import {
  type AppState,
  type ColorTarget,
  type LightRig,
  type ModelType,
  type PosterizeSteps,
  type WheelShape,
  cloneMaterial,
  cloneRig,
  createInitialState,
  getActiveMaterial,
  getTargetColor,
  hydratePresets,
} from '../state';
import { type ColorEdit, publishEdit, setCurrentColor } from './colorEdit';
import type { FrameScheduler } from './frame';

export type NumberMode = 'hsl' | 'rgb';
export type PresetPart = 'both' | 'material' | 'light';
export type StripProp = 'gloss' | 'sssStrength' | 'intensity' | 'spread';

export interface AppData extends AppState {
  view: PickerView;
  numbers: NumberMode;
  presetPart: PresetPart;
  savingPreset: boolean;
  anglePadOpen: boolean;
  /** The selected item's color before its latest edit. */
  previousColor: RGB;
  cspStatus: CspStatus;
  /** A second import leaves `customModelActive` true, so this is what tells it apart. */
  importCount: number;
  /** Side of the square stage in pixels. Mirrors `--stage`, which app.css lowers in short windows. */
  stageSize: number;
  toast: ToastMessage | null;
}

interface AppActions {
  beginGesture: () => void;
  applyColorToActiveTarget: (rgb: RGB, edit: ColorEdit) => void;
  /** A value scale edit: `L` is the new locked value. */
  applyValue: (L: number, rgb: RGB, commit: boolean) => void;
  applySliderColor: (rgb: RGB, hue: number, commit: boolean) => void;
  sampleColor: (rgb: RGB, commit: boolean) => void;
  pickRampSwatch: (index: number, color: RGB) => void;
  pickMix: (rgb: RGB) => void;
  restorePreviousColor: () => void;
  selectTarget: (target: ColorTarget) => void;
  setBaseToCurrent: () => void;

  receiveCspColor: (color: PickedColor) => void;
  receivePopupColor: (payload: PickerColorPayload) => void;
  receiveBaseColor: (rgb: RGB | null) => void;
  receivePickerPrefs: (prefs: PickerPrefsPayload) => void;
  receiveCspStatus: (status: CspStatus) => void;
  applyAppSettings: (next: AppSettings) => void;

  openTab: (tab: PickerTab) => void;
  setNumbers: (numbers: NumberMode) => void;
  setWheelShape: (shape: WheelShape) => void;
  setLumaMode: (mode: LumaPaletteMode) => void;
  toggleLiveSync: () => void;

  setStripValue: (prop: StripProp, value: number) => void;
  setKeyPos: (pos: LightRig['keyPos']) => void;
  setRim: (angle: number, dir: NonNullable<LightRig['rimDir']>) => void;
  rotateModel: (yaw: number, pitch: number) => void;
  showModel: (model: ModelType) => void;
  customModelLoaded: (name: string) => void;
  toggleAnglePad: () => void;
  toggleBlur: () => void;
  toggleViewMode: (mode: 'value' | 'posterize') => void;
  setPosterizeSteps: (steps: PosterizeSteps) => void;
  selectMaterial: (slot: 0 | 1) => void;
  swapMaterials: () => void;

  setPresetPart: (part: PresetPart) => void;
  toggleSavingPreset: () => void;
  cancelSavingPreset: () => void;
  /** Loads the slot, or saves over it while `savingPreset` is on. */
  choosePreset: (index: number) => void;
  loadSavedPresets: () => Promise<void>;

  connectOrOpenSettings: () => void;
  openSettings: () => void;
  /** Typing in a hex field needs the window to take focus for a moment. */
  setWindowFocusable: (focusable: boolean) => void;
  copyImage: (exportPng: () => string) => Promise<void>;
  setStageSize: (size: number) => void;
  /** Shows a short message to the user. */
  notify: (message: string) => void;
}

type AppStoreState = AppData & AppActions;

export interface AppStoreDeps {
  bridge: Pick<
    CspBridgeClient,
    | 'pushColor'
    | 'broadcastPickerColor'
    | 'broadcastPickerPrefs'
    | 'patchSettings'
    | 'loadPresets'
    | 'savePresets'
    | 'openSettingsWindow'
    | 'scanAndConnect'
    | 'setWindowFocusable'
    | 'copyPngToClipboard'
  >;
  frame: Pick<FrameScheduler, 'flush'>;
}

/** While this lasts, a color from CSP is the late reply to the base color hotkey. */
const BASE_SYNC_MS = 180;

function setTargetColor(state: AppData, target: ColorTarget, rgb: RGB): void {
  switch (target) {
    case 'base': getActiveMaterial(state).baseColor = { ...rgb }; break;
    case 'spec': getActiveMaterial(state).specColor = { ...rgb }; break;
    case 'sss': getActiveMaterial(state).sssColor = { ...rgb }; break;
    case 'key': state.lights.key.color = { ...rgb }; break;
    case 'sky': state.lights.sky.color = { ...rgb }; break;
    case 'back': state.lights.back.color = { ...rgb }; break;
    case 'rim': state.lights.rim.color = { ...rgb }; break;
    case 'cornerTL': state.mixerCorners.tl = { ...rgb }; break;
    case 'cornerTR': state.mixerCorners.tr = { ...rgb }; break;
    case 'cornerBL': state.mixerCorners.bl = { ...rgb }; break;
    case 'cornerBR': state.mixerCorners.br = { ...rgb }; break;
    case 'direct': break;
  }
}

/** Picked and incoming colors belong to no item, so they never repaint the model. */
function selectDirect(state: AppData): void {
  if (state.activeTarget === 'direct') return;
  state.previousColor = { ...state.currentColor };
  state.activeTarget = 'direct';
}

function changeView(state: AppData, next: PickerView): void {
  const wasLocked = isValueLocked(state.view);
  if (next.tab !== state.view.tab) state.savingPreset = false;
  state.view = next;
  if (!wasLocked && isValueLocked(next)) {
    state.lockedOklabL = rgbToOklab(state.currentColor).L;
  }
}

function createInitialData(): AppData {
  const state = createInitialState();
  return {
    ...state,
    view: { tab: 'wheel', mode: 'wheel' },
    numbers: 'hsl',
    presetPart: 'both',
    savingPreset: false,
    anglePadOpen: false,
    previousColor: { ...state.currentColor },
    cspStatus: { state: 'disconnected' },
    importCount: 0,
    stageSize: 244,
    toast: null,
  };
}

/** State and actions of the main window. Every write goes through `set`, which freezes it. */
export function createAppStore({ bridge, frame }: AppStoreDeps) {
  return createStore<AppStoreState>()(
    subscribeWithSelector(
      immer((set, get) => {
        /** Color when the current gesture began. It becomes `previousColor` once the gesture edits. */
        let gestureStart: RGB | null = null;
        let lastAppliedSettings: AppSettings | null = null;
        let baseSyncUntil = 0;

        const notify = (text: string) =>
          set((state) => {
            state.toast = { id: (state.toast?.id ?? 0) + 1, text };
          });

        /** An edit made in this window, which CSP and the popup need to hear about. */
        const applyEdit = (rgb: RGB, edit: ColorEdit, prepare?: (state: AppData) => void) => {
          const before = gestureStart;
          gestureStart = null;
          set((state) => {
            state.activeRampIndex = null;
            prepare?.(state);
            if (before) state.previousColor = before;
            setCurrentColor(state, rgb, edit);
            setTargetColor(state, state.activeTarget, rgb);
          });
          publishEdit({ bridge, frame }, 'main', rgb, get(), edit.commit);
        };

        const receiveExternalColor = ({ r, g, b, ...picked }: PickedColor) => {
          set((state) => {
            state.activeRampIndex = null;
            selectDirect(state);
            setCurrentColor(state, { r, g, b }, picked);
          });
        };

        const showColorOfTarget = (state: AppData, target: ColorTarget) => {
          const color = getTargetColor(state, target);
          state.activeRampIndex = null;
          state.activeTarget = target;
          state.saturationCache = resolveSaturation(
            color,
            state.currentColor,
            state.saturationCache
          );
          state.currentColor = { ...color };
          state.previousColor = { ...color };
          state.hueCache = resolveStableHue(color, state.hueCache);
          state.lockedOklabL = rgbToOklab(color).L;
          gestureStart = null;
        };

        /** After materials or lights were replaced under the current selection. */
        const refreshAfterSceneChange = (state: AppData) => {
          const { activeTarget } = state;
          if (isMaterialTarget(activeTarget) || lightOfTarget(activeTarget)) {
            showColorOfTarget(state, activeTarget);
          }
        };

        const applyBaseColorFromCsp = ({ r, g, b, ...picked }: PickedColor) => {
          const rgb = { r, g, b };
          set((state) => {
            state.activeRampIndex = null;
            const replaced = { ...getActiveMaterial(state).baseColor };
            setTargetColor(state, 'base', rgb);
            if (state.activeTarget === 'base' || state.activeTarget === 'direct') {
              setCurrentColor(state, rgb, picked);
              showColorOfTarget(state, state.activeTarget);
              state.previousColor = replaced;
            }
          });
        };

        const broadcastPrefs = () => {
          const { view, wheelShape, lumaMode } = get();
          bridge.broadcastPickerPrefs({
            source: 'main',
            valueLocked: view.mode === 'luma',
            wheelShape,
            lumaMode,
          });
        };

        const loadPreset = (index: number) => {
          const preset = get().presets[index];
          if (!preset) {
            notify('This slot is empty');
            return;
          }
          set((state) => {
            state.activeRampIndex = null;
            state.selectedPresetIndex = index;
            if (state.presetPart !== 'light') {
              state.materials[state.activeMaterialSlot] = cloneMaterial(preset.material);
            }
            if (state.presetPart !== 'material') state.lights = cloneRig(preset.lights);
            refreshAfterSceneChange(state);
          });
        };

        const savePreset = (index: number) => {
          const replaced = get().presets[index];
          set((state) => {
            state.presets[index] = {
              name: `Preset ${index + 1}`,
              material: cloneMaterial(getActiveMaterial(state)),
              lights: cloneRig(state.lights),
            };
            state.selectedPresetIndex = index;
            state.savingPreset = false;
          });
          bridge.savePresets(JSON.stringify(get().presets)).then(
            () => notify(`Saved to slot ${index + 1}`),
            (err) => {
              set((state) => {
                state.presets[index] = replaced;
              });
              notify(`Could not save the preset: ${String(err)}`);
            }
          );
        };

        return {
          ...createInitialData(),

          beginGesture: () => {
            gestureStart = get().currentColor;
          },
          applyColorToActiveTarget: (rgb, edit) => applyEdit(rgb, edit),
          applyValue: (L, rgb, commit) =>
            applyEdit(rgb, { commit, keepLockedL: true }, (state) => {
              state.lockedOklabL = L;
            }),
          applySliderColor: (rgb, hue, commit) => applyEdit(rgb, { commit, hue }),
          sampleColor: (rgb, commit) => applyEdit(rgb, { commit }, selectDirect),
          pickRampSwatch: (index, color) => {
            gestureStart = get().currentColor;
            applyEdit(color, { commit: true }, (state) => {
              selectDirect(state);
              state.activeRampIndex = index;
            });
          },
          pickMix: (rgb) =>
            applyEdit(rgb, { commit: true }, (state) => {
              // Editing a corner with its own mix would change the mix under the pointer.
              if (state.activeTarget.startsWith('corner')) selectDirect(state);
            }),
          restorePreviousColor: () => {
            gestureStart = get().currentColor;
            applyEdit(get().previousColor, { commit: true });
          },
          selectTarget: (target) => set((state) => showColorOfTarget(state, target)),
          setBaseToCurrent: () => {
            applyBaseColorFromCsp(get().currentColor);
            notify('Base set to the current color');
          },

          receiveCspColor: (color) => {
            if (performance.now() < baseSyncUntil) applyBaseColorFromCsp(color);
            else receiveExternalColor(color);
          },
          receivePopupColor: ({ source, ...color }) => {
            if (source !== 'main') receiveExternalColor(color);
          },
          receiveBaseColor: (rgb) => {
            baseSyncUntil = performance.now() + BASE_SYNC_MS;
            applyBaseColorFromCsp(rgb ?? get().currentColor);
            notify('Base set from Clip Studio Paint');
          },
          receivePickerPrefs: (prefs) => {
            if (prefs.source === 'main') return;
            set((state) => {
              changeView(state, applySharedMode(state.view, prefs.valueLocked ? 'luma' : 'wheel'));
              state.wheelShape = prefs.wheelShape;
              state.lumaMode = prefs.lumaMode;
            });
          },
          receiveCspStatus: (status) => {
            set((state) => {
              state.cspStatus = { ...status };
            });
            if (status.state === 'error') notify(status.message);
          },
          applyAppSettings: (next) => {
            const prev = lastAppliedSettings;
            lastAppliedSettings = { ...next };
            set((state) => {
              state.liveSync = next.liveSync;
              state.chromaticLumaSlider = next.chromaticLumaSlider;
              // Choices made in this window last until the saved default itself changes.
              if (!prev || prev.defaultPickerMode !== next.defaultPickerMode) {
                changeView(state, applySharedMode(state.view, next.defaultPickerMode));
              }
              if (!prev || prev.wheelShape !== next.wheelShape) state.wheelShape = next.wheelShape;
              if (!prev || prev.lumaMode !== next.lumaMode) state.lumaMode = next.lumaMode;
            });
          },

          openTab: (tab) => {
            const { mode } = get().view;
            set((state) => changeView(state, openTab(state.view, tab)));
            if (get().view.mode !== mode) broadcastPrefs();
          },
          setNumbers: (numbers) => set({ numbers }),
          setWheelShape: (wheelShape) => {
            set({ wheelShape });
            broadcastPrefs();
          },
          setLumaMode: (lumaMode) => {
            set({ lumaMode });
            broadcastPrefs();
          },
          toggleLiveSync: () => {
            const liveSync = !get().liveSync;
            set({ liveSync });
            bridge.patchSettings({ liveSync }).catch((err) => {
              set({ liveSync: lastAppliedSettings?.liveSync ?? !liveSync });
              notify(`Could not save the setting: ${String(err)}`);
            });
          },

          setStripValue: (prop, value) =>
            set((state) => {
              state.activeRampIndex = null;
              if (prop === 'gloss' || prop === 'sssStrength') {
                getActiveMaterial(state)[prop] = value;
              } else {
                const light = lightOfTarget(state.activeTarget);
                if (light) state.lights[light][prop] = value;
              }
            }),
          setKeyPos: (pos) =>
            set((state) => {
              state.activeRampIndex = null;
              state.lights.keyPos = { ...pos };
            }),
          setRim: (angle, dir) =>
            set((state) => {
              state.activeRampIndex = null;
              state.lights.rimAngle = angle;
              state.lights.rimDir = { ...dir };
            }),
          // A new object even for the same angle: a view reset may have changed only the zoom.
          rotateModel: (yaw, pitch) =>
            set((state) => {
              state.modelRotation = { yaw, pitch };
            }),
          showModel: (model) =>
            set((state) => {
              state.model = model;
              state.customModelActive = false;
              state.modelRotation = { yaw: 0, pitch: 0 };
            }),
          customModelLoaded: (name) => {
            set((state) => {
              state.customModelActive = true;
              state.importCount += 1;
            });
            // Any redraw with the older state would drop the import, so do not wait for a frame.
            frame.flush();
            notify(`Loaded ${name}`);
          },
          toggleAnglePad: () => set({ anglePadOpen: !get().anglePadOpen }),
          toggleBlur: () => set({ blurViewport: !get().blurViewport }),
          toggleViewMode: (mode) =>
            set((state) => {
              state.activeRampIndex = null;
              state.viewMode = state.viewMode === mode ? 'color' : mode;
            }),
          setPosterizeSteps: (posterizeSteps) => set({ posterizeSteps, activeRampIndex: null }),
          selectMaterial: (slot) =>
            set((state) => {
              state.activeRampIndex = null;
              state.activeMaterialSlot = slot;
              refreshAfterSceneChange(state);
            }),
          swapMaterials: () =>
            set((state) => {
              state.activeRampIndex = null;
              state.materials.reverse();
              refreshAfterSceneChange(state);
            }),

          setPresetPart: (presetPart) => set({ presetPart }),
          toggleSavingPreset: () => set({ savingPreset: !get().savingPreset }),
          cancelSavingPreset: () => set({ savingPreset: false }),
          choosePreset: (index) => (get().savingPreset ? savePreset(index) : loadPreset(index)),
          loadSavedPresets: async () => {
            try {
              const saved = await bridge.loadPresets();
              const presets = hydratePresets(saved ? JSON.parse(saved) : null);
              if (presets) {
                set((state) => {
                  state.presets = presets;
                });
              }
            } catch (err) {
              console.warn('Could not load saved presets:', err);
            }
          },

          connectOrOpenSettings: () => {
            const { cspStatus } = get();
            if (isBusy(cspStatus)) return;
            if (cspStatus.state === 'connected') void bridge.openSettingsWindow('connection');
            else void bridge.scanAndConnect();
          },
          openSettings: () => void bridge.openSettingsWindow(),
          setWindowFocusable: (focusable) => void bridge.setWindowFocusable(focusable),
          copyImage: async (exportPng) => {
            try {
              frame.flush();
              await bridge.copyPngToClipboard(exportPng());
              notify('Image copied. Paste it in Clip Studio Paint');
            } catch (err) {
              notify(`Copy failed: ${String(err)}`);
            }
          },
          setStageSize: (stageSize) => set({ stageSize }),
          notify,
        };
      })
    )
  );
}

export type AppStore = ReturnType<typeof createAppStore>;

export interface StoreProps {
  store: AppStore;
}
