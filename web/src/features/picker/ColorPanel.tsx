import type { RefObject } from 'react';
import { useStore } from 'zustand';
import type { Viewport3D } from '../../canvas/viewport3d';
import type { SliderMemory, WheelMemory } from '../../color/colorMemory';
import type { LumaPaletteMode } from '../../color/oklabSlice';
import type { ValueEditor } from '../../color/valueEditor';
import { Group } from '../../components/Group';
import { Pick } from '../../components/Pick';
import { Seg } from '../../components/Seg';
import { Switch } from '../../components/Switch';
import type { PickerTab } from '../../pickerTabs';
import type { WheelShape } from '../../state';
import type { StoreProps } from '../../store/appStore';
import type { GestureHandlers } from '../../store/useGestureStart';
import { CompactPane } from './CompactPane';
import { PalettePane } from './PalettePane';
import { SlidersPane } from './SlidersPane';

const TABS: [tab: PickerTab, label: string][] = [
  ['wheel', 'Wheel'],
  ['luma', 'Luma Palette'],
  ['sliders', 'Sliders'],
  ['mixer', 'Mixer'],
  ['presets', 'Presets'],
];
const WHEEL_SHAPES: [value: WheelShape, text: string][] = [
  ['triangle', 'Triangle'],
  ['square', 'Square'],
];
const PALETTE_SHAPES: [value: LumaPaletteMode, text: string][] = [
  ['focused', 'Focused'],
  ['full', 'Full'],
];

/** What the pickers remember beyond RGB. Created outside React, so no remount can reset it. */
export interface PickerMemory {
  wheelMemory: WheelMemory;
  sliderMemory: SliderMemory;
  valueEditor: ValueEditor;
}

function ToolTabs({ store }: StoreProps) {
  const { openTab } = store.getState();
  const current = useStore(store, (s) => s.view.tab);
  return (
    <Group label="Color tools" className="flex h-9 items-center justify-between">
      {TABS.map(([tab, label]) => (
        <Pick label={label} pressed={tab === current} onClick={() => openTab(tab)} key={tab} />
      ))}
    </Group>
  );
}

function SendRow({ store }: StoreProps) {
  const { toggleLiveSync, setWheelShape, setLumaMode } = store.getState();
  const tab = useStore(store, (s) => s.view.tab);
  const liveSync = useStore(store, (s) => s.liveSync);
  const wheelShape = useStore(store, (s) => s.wheelShape);
  const lumaMode = useStore(store, (s) => s.lumaMode);
  return (
    <div className="mt-1.5 flex h-7 items-center gap-2">
      <Switch
        label="Send colors to Clip Studio Paint while dragging"
        checked={liveSync}
        onClick={toggleLiveSync}
      />
      <span className="flex-1 text-ink-2">Send while dragging</span>
      <div hidden={tab !== 'wheel'}>
        <Seg label="Wheel shape" items={WHEEL_SHAPES} value={wheelShape} onPick={setWheelShape} />
      </div>
      <div hidden={tab !== 'luma'}>
        <Seg label="Palette shape" items={PALETTE_SHAPES} value={lumaMode} onPick={setLumaMode} />
      </div>
    </div>
  );
}

interface ColorPanelProps extends StoreProps, PickerMemory {
  gesture: GestureHandlers;
  viewport: RefObject<Viewport3D | null>;
}

export function ColorPanel({
  store,
  gesture,
  viewport,
  wheelMemory,
  sliderMemory,
  valueEditor,
}: ColorPanelProps) {
  return (
    <section className="shrink-0 bg-panel px-3 pt-1.5 pb-2.5" {...gesture}>
      <ToolTabs store={store} />
      <div className="mt-1 h-(--stage)">
        <PalettePane store={store} editor={valueEditor} />
        <CompactPane
          store={store}
          wheelMemory={wheelMemory}
          sliderMemory={sliderMemory}
          valueEditor={valueEditor}
          viewport={viewport}
        />
        <SlidersPane store={store} memory={sliderMemory} />
      </div>
      <SendRow store={store} />
    </section>
  );
}
