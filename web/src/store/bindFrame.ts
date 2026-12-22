import { shallow } from 'zustand/vanilla/shallow';
import { type FrameScheduler, frame } from './frame';

export interface SliceSource<S> {
  getState: () => S;
  subscribe: <U>(
    selector: (state: S) => U,
    listener: (slice: U) => void,
    options: { equalityFn: (a: U, b: U) => boolean }
  ) => () => void;
}

/**
 * Paints now, then once per frame in which the selected slice changed. Fields are compared by
 * reference, so a new object repaints even if its contents are equal. A null slice means hidden
 * and is never painted. Returns a function that stops painting.
 */
export function bindFrame<S, T>(
  store: SliceSource<S>,
  select: (state: S) => T | null,
  paint: (slice: T) => void,
  scheduler: Pick<FrameScheduler, 'request' | 'cancel'> = frame
): () => void {
  const run = () => {
    const slice = select(store.getState());
    if (slice !== null) paint(slice);
  };
  const unsubscribe = store.subscribe(
    select,
    (slice) => (slice === null ? scheduler.cancel(run) : scheduler.request(run)),
    { equalityFn: shallow }
  );
  run();
  return () => {
    unsubscribe();
    scheduler.cancel(run);
  };
}
