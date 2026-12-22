import { type KeyboardEvent, useRef } from 'react';
import { inkOn } from '../color/contrast';
import { type RGB, rgbToCss } from '../color/conversions';
import type { ValueEditor } from '../color/valueEditor';
import {
  type ScaleKind,
  editValueScale,
  rampKey,
  scalePosition,
  scaleRamp,
} from '../color/valueScale';
import type { SliceSource } from '../store/bindFrame';
import { useBindFrame } from '../store/useBindFrame';
import { sliderKeyValue } from './drag';
import { useDrag } from './useDrag';

interface ValueScaleProps<S> {
  store: SliceSource<S>;
  select: (state: S) => { currentColor: RGB; lockedOklabL: number; kind: ScaleKind } | null;
  editor: ValueEditor;
  orientation: 'vertical' | 'horizontal';
}

export function ValueScale<S>({ store, select, editor, orientation }: ValueScaleProps<S>) {
  const vertical = orientation === 'vertical';
  const host = useRef<HTMLDivElement>(null);
  const ramp = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const kind = useRef<ScaleKind>('chroma');
  const drawn = useRef('');

  useBindFrame(store, select, (s) => {
    editor.sync(s.currentColor, s.lockedOklabL);
    kind.current = s.kind;
    const { memory } = editor;
    const key = rampKey(memory, s.kind);
    if (key !== drawn.current) {
      drawn.current = key;
      const stops = scaleRamp(memory, s.kind).map(rgbToCss).join(',');
      ramp.current!.style.backgroundImage = `linear-gradient(to ${vertical ? 'top' : 'right'}, ${stops})`;
    }
    const position = scalePosition(memory, s.kind) * 100;
    const { style } = thumb.current!;
    if (vertical) style.top = `${100 - position}%`;
    else style.left = `${position}%`;
    style.backgroundColor = rgbToCss(memory.rgb);
    style.color = inkOn(memory.rgb);
    const value = String(Math.round(memory.L * 100));
    if (label.current) label.current.textContent = value;
    host.current!.setAttribute('aria-valuenow', value);
  });

  const edit = (t: number, commit: boolean) => {
    editor.memory = editValueScale(editor.memory, kind.current, t);
    editor.callbacks.onValue(editor.memory.L, editor.memory.rgb, commit);
  };
  useDrag(host, (x, y, commit) => edit(vertical ? 1 - y : x, commit));
  const onKeyDown = (e: KeyboardEvent) => {
    const next = sliderKeyValue(e, scalePosition(editor.memory, kind.current) * 100, 100);
    if (next === null) return;
    e.preventDefault();
    edit(next / 100, true);
  };

  return (
    <div
      className={
        vertical
          ? 'relative h-full cursor-pointer touch-none'
          : 'relative h-4 flex-1 cursor-pointer touch-none'
      }
      tabIndex={0}
      // biome-ignore lint/a11y/useAriaPropsForRole: the paint owns aria-valuenow.
      role="slider"
      aria-label="Value, from black to white"
      aria-orientation={orientation}
      aria-valuemin={0}
      aria-valuemax={100}
      onKeyDown={onKeyDown}
      ref={host}
    >
      <div
        className={vertical ? 'size-full bg-no-repeat' : 'size-full rounded-[2px] bg-no-repeat'}
        ref={ramp}
      />
      <div
        className={
          vertical
            ? 'value-thumb inset-x-0 -mt-2.5 flex h-5 items-center justify-center font-bold tabular-nums'
            : 'value-thumb -inset-y-1 -ml-[5px] w-2.5 rounded-[3px]'
        }
        ref={thumb}
      >
        {vertical && <span ref={label} />}
      </div>
    </div>
  );
}
