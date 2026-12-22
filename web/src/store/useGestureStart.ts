import { useRef } from 'react';
import type { AppStore } from './appStore';

/**
 * Handlers for the areas where colors are edited. Each press, and each focus from the keyboard,
 * remembers the color that its first edit turns into the previous one.
 */
export function useGestureStart(store: AppStore) {
  const pointerHeld = useRef(false);
  const { beginGesture } = store.getState();
  const releasePointer = () => {
    pointerHeld.current = false;
  };
  return {
    // React captures at the root, so this runs before the widgets' own listeners edit the color.
    onPointerDownCapture: () => {
      pointerHeld.current = true;
      beginGesture();
    },
    onPointerUp: releasePointer,
    onPointerCancel: releasePointer,
    // Focus also lands during a press, after the press has already changed the color.
    onFocus: () => {
      if (!pointerHeld.current) beginGesture();
    },
  };
}

export type GestureHandlers = ReturnType<typeof useGestureStart>;
