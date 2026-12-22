import { useStore } from 'zustand';
import type { SliderMemory } from '../../color/colorMemory';
import { Switch } from '../../components/Switch';
import type { StoreProps } from '../../store/appStore';
import { selectSliders } from '../../store/slices';
import { ColorSliders } from './ColorSliders';
import { HexField } from './HexField';
import { Swatch, useValueReadout } from './readouts';

const KEEP_VALUE = 'Keep value for hue and saturation';

export function SlidersPane({ store, memory }: StoreProps & { memory: SliderMemory }) {
  const { toggleKeepValue } = store.getState();
  const hidden = useStore(store, (s) => s.view.tab !== 'sliders');
  const keepValue = useStore(store, (s) => s.view.keepValue);
  const output = useValueReadout({ store });
  return (
    <div className="flex h-full flex-col justify-between" hidden={hidden}>
      <div className="flex gap-3">
        <div className="flex-1">
          <Swatch store={store} height="h-8" />
        </div>
        <HexField store={store} className="w-24" />
      </div>
      <div className="flex flex-col gap-1.5">
        <ColorSliders
          store={store}
          memory={memory}
          channels={['h', 's', 'l', 'r', 'g', 'b']}
          select={selectSliders}
          longLabel
        />
      </div>
      <div className="flex h-7 items-center gap-2">
        <Switch label={KEEP_VALUE} checked={keepValue} onClick={toggleKeepValue} />
        <span className="flex-1 text-ink-2">{KEEP_VALUE}</span>
        <b className="tabular-nums" ref={output} />
      </div>
    </div>
  );
}
