import { type RefObject, useRef } from 'react';
import { useStore } from 'zustand';
import { ColorWheelWidget } from '../../canvas/colorWheel';
import type { Viewport3D } from '../../canvas/viewport3d';
import type { SliderMemory, WheelMemory } from '../../color/colorMemory';
import type { ValueEditor } from '../../color/valueEditor';
import { Group } from '../../components/Group';
import { Pick } from '../../components/Pick';
import { useWidget } from '../../components/useWidget';
import { ValueScale } from '../../components/ValueScale';
import { COMPACT_TABS } from '../../pickerTabs';
import type { StoreProps } from '../../store/appStore';
import {
  selectHslSliders,
  selectRgbSliders,
  selectValueScale,
  selectWheel,
} from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';
import { Mixer } from '../mixer/Mixer';
import { Presets } from '../presets/Presets';
import { ColorSliders } from './ColorSliders';
import { HexField } from './HexField';
import { Swatch, useValueReadout } from './readouts';

/** The row with the value scale below the wheel takes the rest of the stage. */
const wheelSize = (stageSize: number) => stageSize - 44;

function Wheel({ store, memory }: StoreProps & { memory: WheelMemory }) {
  const hidden = useStore(store, (s) => s.view.tab !== 'wheel');
  const host = useRef<HTMLDivElement>(null);
  const wheel = useWidget(host, (el) => {
    const { applyColorToActiveTarget, stageSize } = store.getState();
    const callbacks = { onColorChange: applyColorToActiveTarget };
    return new ColorWheelWidget(el, callbacks, wheelSize(stageSize), memory);
  });
  useBindFrame(store, selectWheel, (s) => {
    wheel.current!.setSize(wheelSize(s.stageSize));
    wheel.current!.update(s.currentColor, s.hueCache, s.saturationCache, s.wheelShape);
  });
  return <div className="grid size-full place-items-center" hidden={hidden} ref={host} />;
}

function CompactSliders({ store, memory }: StoreProps & { memory: SliderMemory }) {
  const { setNumbers } = store.getState();
  const numbers = useStore(store, (s) => s.numbers);
  return (
    <>
      <Group label="Slider type" className="flex gap-3">
        <Pick label="HSL" pressed={numbers === 'hsl'} onClick={() => setNumbers('hsl')} />
        <Pick label="RGB" pressed={numbers === 'rgb'} onClick={() => setNumbers('rgb')} />
      </Group>
      <div className="flex flex-col gap-1" hidden={numbers !== 'hsl'}>
        <ColorSliders
          store={store}
          memory={memory}
          channels={['h', 's', 'l']}
          select={selectHslSliders}
        />
      </div>
      <div className="flex flex-col gap-1" hidden={numbers !== 'rgb'}>
        <ColorSliders
          store={store}
          memory={memory}
          channels={['r', 'g', 'b']}
          select={selectRgbSliders}
        />
      </div>
    </>
  );
}

function ValueRow({ store, editor }: StoreProps & { editor: ValueEditor }) {
  const output = useValueReadout({ store });
  return (
    <div className="flex h-7 items-center gap-2">
      <span className="w-10 text-ink-2">Value</span>
      <ValueScale store={store} select={selectValueScale} editor={editor} orientation="horizontal" />
      <span className="w-7 text-right font-bold tabular-nums" ref={output} />
    </div>
  );
}

interface CompactPaneProps extends StoreProps {
  wheelMemory: WheelMemory;
  sliderMemory: SliderMemory;
  valueEditor: ValueEditor;
  viewport: RefObject<Viewport3D | null>;
}

/** What the compact tabs show, next to the controls they share. */
export function CompactPane({
  store,
  wheelMemory,
  sliderMemory,
  valueEditor,
  viewport,
}: CompactPaneProps) {
  const hidden = useStore(store, (s) => !COMPACT_TABS.includes(s.view.tab));
  return (
    <div className="flex h-full flex-col justify-between" hidden={hidden}>
      <div className="flex gap-3">
        <div className="size-[calc(var(--stage)-44px)] shrink-0">
          <Wheel store={store} memory={wheelMemory} />
          <Mixer store={store} />
          <Presets store={store} viewport={viewport} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <Swatch store={store} height="h-10" />
          <HexField store={store} className="w-full" />
          <CompactSliders store={store} memory={sliderMemory} />
        </div>
      </div>
      <ValueRow store={store} editor={valueEditor} />
    </div>
  );
}
