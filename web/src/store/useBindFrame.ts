import { useEffectEvent, useLayoutEffect } from 'react';
import { type SliceSource, bindFrame } from './bindFrame';

/**
 * `bindFrame` for a mounted component: `paint` writes to refs and widgets, and nothing renders.
 * Define `select` outside the component, or every render binds and paints again.
 */
export function useBindFrame<S, T>(
  store: SliceSource<S>,
  select: (state: S) => T | null,
  paint: (slice: T) => void
): void {
  const onPaint = useEffectEvent(paint);
  useLayoutEffect(() => bindFrame(store, select, (slice) => onPaint(slice)), [store, select]);
}
