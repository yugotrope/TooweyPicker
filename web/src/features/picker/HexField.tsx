import { type KeyboardEvent, useLayoutEffect, useRef } from 'react';
import { rgbToHex } from '../../color/conversions';
import type { StoreProps } from '../../store/appStore';
import { selectCurrentColor } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';
import { resolveHexEdit } from './hexEdit';

export function HexField({ store, className }: StoreProps & { className: string }) {
  const { applyColorToActiveTarget, setWindowFocusable } = store.getState();
  const input = useRef<HTMLInputElement>(null);
  /** The text before the edit, or null while nobody edits. */
  const before = useRef<string | null>(null);
  const holdsFocus = useRef(false);

  useBindFrame(store, selectCurrentColor, ({ currentColor }) => {
    if (before.current === null) input.current!.value = rgbToHex(currentColor);
  });

  // Typing needs the window to take focus for a moment.
  const holdFocus = (hold: boolean) => {
    holdsFocus.current = hold;
    setWindowFocusable(hold);
  };
  // React reports no blur for a field that it removes, and the window must not stay focusable.
  useLayoutEffect(
    () => () => {
      if (holdsFocus.current) setWindowFocusable(false);
      holdsFocus.current = false;
    },
    [setWindowFocusable]
  );

  const onFocus = () => {
    before.current = input.current!.value;
    holdFocus(true);
    input.current!.select();
  };
  const onBlur = () => {
    const field = input.current!;
    const { currentColor } = store.getState();
    const edited = resolveHexEdit(before.current ?? field.value, field.value, currentColor);
    before.current = null;
    field.value = rgbToHex(edited ?? currentColor);
    if (edited) applyColorToActiveTarget(edited, { commit: true });
    holdFocus(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') e.currentTarget.value = before.current ?? '';
    if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur();
  };

  return (
    <input
      type="text"
      className={`field tabular-nums ${className}`}
      maxLength={7}
      spellCheck={false}
      autoComplete="off"
      aria-label="Hex color"
      onMouseDown={() => holdFocus(true)}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      ref={input}
    />
  );
}
