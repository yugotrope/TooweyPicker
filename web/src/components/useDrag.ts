import { type RefObject, useEffectEvent, useLayoutEffect } from 'react';
import { bindDrag } from './drag';

/** `bindDrag` for a mounted component. */
export function useDrag(
  target: RefObject<HTMLElement | null>,
  move: (x: number, y: number, commit: boolean) => void
): void {
  const onMove = useEffectEvent(move);
  useLayoutEffect(() => {
    const teardown = new AbortController();
    bindDrag(target.current!, (x, y, commit) => onMove(x, y, commit), teardown.signal);
    return () => teardown.abort();
  }, [target]);
}
