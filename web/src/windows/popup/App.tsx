import { useRef } from 'react';
import { useStore } from 'zustand';
import { ColorWheelWidget } from '../../canvas/colorWheel';
import { LumaPaletteWidget } from '../../canvas/lumaPalette';
import type { WheelMemory } from '../../color/colorMemory';
import { rgbToCss, rgbToHex } from '../../color/conversions';
import type { ValueEditor } from '../../color/valueEditor';
import { scaleKindFor } from '../../color/valueScale';
import { SHAPE_ICONS } from '../../components/Icons';
import { Pick } from '../../components/Pick';
import { ToolButton } from '../../components/ToolButton';
import { useWidget } from '../../components/useWidget';
import { ValueScale } from '../../components/ValueScale';
import type { PopupSize } from '../../cspBridge';
import type { PopupData, PopupStore } from '../../store/popupStore';
import { useBindFrame } from '../../store/useBindFrame';

/** Stage height at each size in `window_dimensions()` (Rust); the wheel fits inside with a margin. */
const STAGE_SIZE: Record<PopupSize, { palette: number; wheel: number }> = {
  small: { palette: 180, wheel: 176 },
  medium: { palette: 208, wheel: 204 },
  large: { palette: 248, wheel: 244 },
};

const RESTORE = 'Go back to the color from Clip Studio Paint';

interface StoreProps {
  store: PopupStore;
}

/** What the pickers remember beyond RGB. Created outside React, so no remount can reset it. */
export interface PickerMemory {
  wheelMemory: WheelMemory;
  valueEditor: ValueEditor;
}

// Both panes stay mounted: only `hidden` changes, so their cached layers are kept.
const selectWheel = (s: PopupData) =>
  s.mode === 'wheel'
    ? {
        currentColor: s.currentColor,
        hueCache: s.hueCache,
        saturationCache: s.saturationCache,
        wheelShape: s.wheelShape,
        popupSize: s.popupSize,
      }
    : null;

function WheelPane({ store, memory }: StoreProps & { memory: WheelMemory }) {
  const hidden = useStore(store, (s) => s.mode !== 'wheel');
  const host = useRef<HTMLDivElement>(null);
  const wheel = useWidget(host, (el) => {
    const { applyColor, popupSize } = store.getState();
    const callbacks = { onColorChange: applyColor };
    return new ColorWheelWidget(el, callbacks, STAGE_SIZE[popupSize].wheel, memory);
  });
  useBindFrame(store, selectWheel, (s) => {
    wheel.current!.setSize(STAGE_SIZE[s.popupSize].wheel);
    wheel.current!.update(s.currentColor, s.hueCache, s.saturationCache, s.wheelShape);
  });
  return <div className="grid size-full place-items-center" hidden={hidden} ref={host} />;
}

const selectPalette = (s: PopupData) =>
  s.mode === 'luma'
    ? {
        currentColor: s.currentColor,
        lockedOklabL: s.lockedOklabL,
        lumaMode: s.lumaMode,
        popupSize: s.popupSize,
      }
    : null;

const selectPaletteScale = (s: PopupData) =>
  s.mode === 'luma'
    ? {
        currentColor: s.currentColor,
        lockedOklabL: s.lockedOklabL,
        kind: scaleKindFor(s.lumaMode, s.chromaticLumaSlider),
      }
    : null;

function PalettePane({ store, editor }: StoreProps & { editor: ValueEditor }) {
  const hidden = useStore(store, (s) => s.mode !== 'luma');
  const host = useRef<HTMLDivElement>(null);
  const palette = useWidget(
    host,
    (el) => new LumaPaletteWidget(el, editor, STAGE_SIZE[store.getState().popupSize].palette)
  );
  useBindFrame(store, selectPalette, (s) => {
    editor.sync(s.currentColor, s.lockedOklabL);
    palette.current!.setSize(STAGE_SIZE[s.popupSize].palette);
    palette.current!.render(s.lumaMode);
  });
  return (
    <div className="flex h-full" hidden={hidden}>
      <div className="w-7 shrink-0 bg-ground py-2.5 [--behind:var(--ground)]">
        <ValueScale store={store} select={selectPaletteScale} editor={editor} orientation="vertical" />
      </div>
      <div className="aspect-square h-full overflow-hidden" ref={host} />
    </div>
  );
}

const selectReadout = (s: PopupData) => ({
  currentColor: s.currentColor,
  originalColor: s.originalColor,
  lockedOklabL: s.lockedOklabL,
});

function Readout({ store }: StoreProps) {
  const { restoreOriginalColor } = store.getState();
  const current = useRef<HTMLSpanElement>(null);
  const original = useRef<HTMLButtonElement>(null);
  const hex = useRef<HTMLSpanElement>(null);
  const value = useRef<HTMLElement>(null);
  useBindFrame(store, selectReadout, (s) => {
    current.current!.style.backgroundColor = rgbToCss(s.currentColor);
    original.current!.style.backgroundColor = rgbToCss(s.originalColor);
    hex.current!.textContent = rgbToHex(s.currentColor);
    value.current!.textContent = String(Math.round(s.lockedOklabL * 100));
  });
  return (
    <div className="flex h-[34px] shrink-0 items-center gap-2.5 px-2.5 pt-1">
      <div className="flex h-6 w-11 overflow-hidden rounded-[5px]">
        <span className="flex-1" ref={current} />
        <button
          type="button"
          className="w-1/3"
          aria-label={RESTORE}
          title={RESTORE}
          onClick={restoreOriginalColor}
          ref={original}
        />
      </div>
      <span className="flex-1 font-bold tabular-nums" ref={hex} />
      <span className="whitespace-nowrap text-ink-2">
        Value <b className="text-ink tabular-nums" ref={value} />
      </span>
    </div>
  );
}

function PaletteTools({ store }: StoreProps) {
  const { setLumaMode } = store.getState();
  const lumaMode = useStore(store, (s) => s.lumaMode);
  return (
    <>
      <ToolButton
        icon={SHAPE_ICONS.focusedPalette}
        label="Focused palette"
        pressed={lumaMode === 'focused'}
        onClick={() => setLumaMode('focused')}
      />
      <ToolButton
        icon={SHAPE_ICONS.fullPalette}
        label="Full palette"
        pressed={lumaMode === 'full'}
        onClick={() => setLumaMode('full')}
      />
    </>
  );
}

function WheelTools({ store }: StoreProps) {
  const { setWheelShape } = store.getState();
  const wheelShape = useStore(store, (s) => s.wheelShape);
  return (
    <>
      <ToolButton
        icon={SHAPE_ICONS.triangle}
        label="Triangle"
        pressed={wheelShape === 'triangle'}
        onClick={() => setWheelShape('triangle')}
      />
      <ToolButton
        icon={SHAPE_ICONS.square}
        label="Square"
        pressed={wheelShape === 'square'}
        onClick={() => setWheelShape('square')}
      />
    </>
  );
}

function ModeRow({ store }: StoreProps) {
  const { setMode } = store.getState();
  const mode = useStore(store, (s) => s.mode);
  return (
    <div className="flex h-8 shrink-0 items-center gap-3 px-2.5 pb-0.5">
      <Pick label="Palette" pressed={mode === 'luma'} onClick={() => setMode('luma')} />
      <Pick label="Wheel" pressed={mode === 'wheel'} onClick={() => setMode('wheel')} />
      <span className="flex-1" />
      <div className="flex">
        {mode === 'luma' ? <PaletteTools store={store} /> : <WheelTools store={store} />}
      </div>
    </div>
  );
}

export function App({ store, wheelMemory, valueEditor }: StoreProps & PickerMemory) {
  return (
    <div className="flex h-screen flex-col bg-panel">
      {/* The rows under the stage take 66 px, which leaves a 28 px scale beside the square at every size. */}
      <div className="h-[calc(100vh-66px)] w-full shrink-0">
        <PalettePane store={store} editor={valueEditor} />
        <WheelPane store={store} memory={wheelMemory} />
      </div>
      <Readout store={store} />
      <ModeRow store={store} />
    </div>
  );
}
