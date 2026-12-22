import { type RefObject, useRef } from 'react';
import { useStore } from 'zustand';
import { inkOn } from '../../color/contrast';
import { rgbToCss } from '../../color/conversions';
import { describeTarget } from '../../pickerTabs';
import type { StoreProps } from '../../store/appStore';
import { selectLockedL, selectSwatch } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';

const RESTORE = 'Go back to the previous color';

/** Current color with its name, next to a button that brings the previous color back. */
export function Swatch({ store, height }: StoreProps & { height: string }) {
  const { restorePreviousColor } = store.getState();
  const name = useStore(store, (s) => describeTarget(s.activeTarget));
  const current = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLButtonElement>(null);
  useBindFrame(store, selectSwatch, ({ currentColor, previousColor }) => {
    current.current!.style.backgroundColor = rgbToCss(currentColor);
    current.current!.style.color = inkOn(currentColor);
    previous.current!.style.backgroundColor = rgbToCss(previousColor);
  });
  return (
    <div className={`flex ${height} shrink-0 overflow-hidden rounded-ui`}>
      <span
        className="flex min-w-0 flex-1 items-end px-2 py-1 leading-4 font-semibold"
        ref={current}
      >
        {name}
      </span>
      <button
        type="button"
        className="w-1/5"
        aria-label={RESTORE}
        title={RESTORE}
        onClick={restorePreviousColor}
        ref={previous}
      />
    </div>
  );
}

/** Writes the value into the element that takes the returned ref. */
export function useValueReadout({ store }: StoreProps): RefObject<HTMLElement | null> {
  const output = useRef<HTMLElement>(null);
  useBindFrame(store, selectLockedL, (L) => {
    output.current!.textContent = String(Math.round(L * 100));
  });
  return output;
}
