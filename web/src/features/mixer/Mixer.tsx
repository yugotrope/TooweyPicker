import { memo, useRef } from 'react';
import { useStore } from 'zustand';
import { rgbToCss } from '../../color/conversions';
import { type MixerCorners, mixCorners } from '../../color/mixer';
import type { ColorTarget } from '../../state';
import type { StoreProps } from '../../store/appStore';
import { selectMixer } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';

const CELLS = Array.from({ length: 64 }, (_, i) => ({ u: (i % 8) / 7, v: Math.floor(i / 8) / 7 }));

interface CornerProps extends StoreProps {
  target: ColorTarget;
  corner: keyof MixerCorners;
  place: string;
}

function Corner({ store, target, corner, place }: CornerProps) {
  const { selectTarget } = store.getState();
  const selected = useStore(store, (s) => s.activeTarget === target);
  const button = useRef<HTMLButtonElement>(null);
  useBindFrame(store, selectMixer, (corners) => {
    button.current!.style.backgroundColor = rgbToCss(corners[corner]);
  });
  return (
    <button
      type="button"
      className="size-7 rounded-[3px] aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-ink"
      aria-label={`Edit the ${place} mixer corner`}
      title={`Edit the ${place} corner`}
      aria-pressed={selected}
      onClick={() => selectTarget(target)}
      ref={button}
    />
  );
}

/** Opening and closing the tab renders the mixer, but not its 64 cells. */
const Cells = memo(function Cells({ store }: StoreProps) {
  const { pickMix } = store.getState();
  const grid = useRef<HTMLDivElement>(null);
  const drawn = useRef('');
  useBindFrame(store, selectMixer, (corners) => {
    const key = JSON.stringify(corners);
    if (key === drawn.current) return;
    drawn.current = key;
    const cells = grid.current!.querySelectorAll('button');
    for (const [i, { u, v }] of CELLS.entries()) {
      cells[i].style.backgroundColor = rgbToCss(mixCorners(corners, u, v));
    }
  });
  return (
    <div className="grid flex-1 grid-cols-8 gap-px" ref={grid}>
      {CELLS.map(({ u, v }) => (
        <button
          type="button"
          className="min-h-0"
          tabIndex={-1}
          aria-label="Use this mix"
          onClick={() => pickMix(mixCorners(store.getState().mixerCorners, u, v))}
          key={`${u} ${v}`}
        />
      ))}
    </div>
  );
});

export function Mixer({ store }: StoreProps) {
  const hidden = useStore(store, (s) => s.view.tab !== 'mixer');
  return (
    <div className="flex h-full gap-1.5" hidden={hidden}>
      <div className="flex flex-col justify-between">
        <Corner store={store} target="cornerTL" corner="tl" place="top left" />
        <Corner store={store} target="cornerBL" corner="bl" place="bottom left" />
      </div>
      <Cells store={store} />
      <div className="flex flex-col justify-between">
        <Corner store={store} target="cornerTR" corner="tr" place="top right" />
        <Corner store={store} target="cornerBR" corner="br" place="bottom right" />
      </div>
    </div>
  );
}
