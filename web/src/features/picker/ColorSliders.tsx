import { type KeyboardEvent, useRef } from 'react';
import {
  type SliderChannel,
  type SliderMemory,
  channelGradient,
  channelValue,
  editSliderChannel,
  resolveHslMemory,
} from '../../color/colorMemory';
import { sliderKeyValue } from '../../components/drag';
import { useDrag } from '../../components/useDrag';
import { isValueLocked } from '../../pickerTabs';
import type { AppData, StoreProps } from '../../store/appStore';
import { useBindFrame } from '../../store/useBindFrame';

const CHANNELS: Record<SliderChannel, { name: string; max: number }> = {
  h: { name: 'Hue', max: 360 },
  s: { name: 'Saturation', max: 100 },
  l: { name: 'Lightness', max: 100 },
  r: { name: 'Red', max: 255 },
  g: { name: 'Green', max: 255 },
  b: { name: 'Blue', max: 255 },
};

interface ColorSliderProps extends StoreProps {
  /** Shared by every slider in the window, so switching tabs never loses hue. */
  memory: SliderMemory;
  channel: SliderChannel;
  select: (state: AppData) => Pick<AppData, 'currentColor' | 'hueCache'> | null;
  longLabel?: boolean;
}

function ColorSlider({ store, memory, channel, select, longLabel }: ColorSliderProps) {
  const { name, max } = CHANNELS[channel];
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const output = useRef<HTMLSpanElement>(null);

  useBindFrame(store, select, ({ currentColor, hueCache }) => {
    memory.current = resolveHslMemory(memory.current, currentColor, hueCache);
    const value = channelValue(memory.current, channel);
    const text = String(Math.round(value));
    track.current!.style.backgroundImage = channelGradient(memory.current, channel);
    track.current!.setAttribute('aria-valuenow', text);
    thumb.current!.style.left = `${(value / max) * 100}%`;
    output.current!.textContent = text;
  });

  const edit = (t: number, commit: boolean) => {
    const { view, lockedOklabL, applySliderColor } = store.getState();
    const lockedL = isValueLocked(view) ? lockedOklabL : null;
    memory.current = editSliderChannel(memory.current, channel, t, lockedL);
    applySliderColor(memory.current.rgb, memory.current.hue, commit, channel);
  };
  useDrag(track, (x, _y, commit) => edit(x, commit));
  const onKeyDown = (e: KeyboardEvent) => {
    const next = sliderKeyValue(e, channelValue(memory.current, channel), max);
    if (next === null) return;
    e.preventDefault();
    edit(next / max, true);
  };

  return (
    <div className="flex items-center gap-2">
      <span className={longLabel ? 'w-20 text-ink-2' : 'w-3 text-ink-2'}>
        {longLabel ? name : channel.toUpperCase()}
      </span>
      <div
        className="slider-track flex-1"
        tabIndex={0}
        // biome-ignore lint/a11y/useAriaPropsForRole: the paint owns aria-valuenow.
        role="slider"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={max}
        onKeyDown={onKeyDown}
        ref={track}
      >
        <div className="slider-thumb" ref={thumb} />
      </div>
      <span className="w-7 text-right tabular-nums" ref={output} />
    </div>
  );
}

interface ColorSlidersProps extends Omit<ColorSliderProps, 'channel'> {
  channels: readonly SliderChannel[];
}

export function ColorSliders({ channels, ...slider }: ColorSlidersProps) {
  return channels.map((channel) => <ColorSlider {...slider} channel={channel} key={channel} />);
}
