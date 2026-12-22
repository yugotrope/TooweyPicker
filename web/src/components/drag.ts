import { clamp } from '../color/conversions';

/**
 * Reports a captured left-button drag as 0..1 positions inside `el`; the release is the commit.
 * Aborting `signal` ends a drag in progress without a commit.
 */
export function bindDrag(
  el: HTMLElement,
  move: (x: number, y: number, commit: boolean) => void,
  signal: AbortSignal
): void {
  let captured: number | null = null;
  const report = (e: PointerEvent, commit: boolean) => {
    const rect = el.getBoundingClientRect();
    move(
      clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1),
      commit
    );
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    captured = e.pointerId;
    el.setPointerCapture(e.pointerId);
    report(e, false);
  };
  const onMove = (e: PointerEvent) => {
    if (captured !== null) report(e, false);
  };
  const finish = (e: PointerEvent) => {
    if (captured === null) return;
    captured = null;
    report(e, true);
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };
  el.addEventListener('pointerdown', onDown, { signal });
  el.addEventListener('pointermove', onMove, { signal });
  el.addEventListener('pointerup', finish, { signal });
  el.addEventListener('pointercancel', finish, { signal });
  signal.addEventListener('abort', () => {
    if (captured !== null && el.hasPointerCapture(captured)) el.releasePointerCapture(captured);
    captured = null;
  });
}

/** Arrows step by 1, Shift+arrows by 10, Home and End jump. Returns null for any other key. */
export function sliderKeyValue(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey'>,
  current: number,
  max: number
): number | null {
  const step = e.shiftKey ? 10 : 1;
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return clamp(current + step, 0, max);
    case 'ArrowLeft':
    case 'ArrowDown':
      return clamp(current - step, 0, max);
    case 'Home':
      return 0;
    case 'End':
      return max;
    default:
      return null;
  }
}
