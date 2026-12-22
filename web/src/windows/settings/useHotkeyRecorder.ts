import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { useStore } from 'zustand';
import { HOTKEY_OFF, keyEventToHotkey, mouseEventToHotkey } from '../../hotkeys';
import type { HotkeyField, SettingsWindowStore } from '../../store/settingsWindowStore';

/** Turns a button into one that starts and stops a recording. */
export interface RecorderProps {
  'data-hotkey-recorder': '';
  onClick: () => void;
}

/** The click and the context menu follow the release of the button within this time. */
const AFTER_RELEASE_MS = 250;

const isRecorder = (target: EventTarget | null) =>
  target instanceof Element && target.hasAttribute('data-hotkey-recorder');

/**
 * Records a hotkey while `recording` is set. A press that is recorded, or that cancels on a hotkey
 * button, must do nothing else, so its release, click and context menu are held back, however long
 * it lasts. The listeners exist only during a recording and until the key or button is up. Returns
 * the props for each button.
 */
export function useHotkeyRecorder(
  store: SettingsWindowStore
): (field: HotkeyField) => RecorderProps {
  const { toggleRecording, cancelRecording, saveRecording } = store.getState();
  const recording = useStore(store, (s) => s.recording !== null);
  /** Infinity while the button is down. */
  const [guardUntil, setGuardUntil] = useState(0);
  /** The recorded key until it is released: its repeats would press the focused button. */
  const [heldKey, setHeldKey] = useState<string | null>(null);
  const isGuarded = () => performance.now() < guardUntil;
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const onMouseDown = useEffectEvent((e: MouseEvent) => {
    if (e.button === 0) {
      cancelRecording();
      if (isRecorder(e.target)) {
        swallow(e);
        setGuardUntil(Infinity);
      }
      return;
    }
    const hotkey = mouseEventToHotkey(e);
    if (!hotkey) return;
    swallow(e);
    setGuardUntil(Infinity);
    saveRecording(hotkey);
  });

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    swallow(e);
    if (e.key === 'Escape') {
      cancelRecording();
      return;
    }
    const clears = e.key === 'Backspace' || e.key === 'Delete';
    const hotkey = clears ? { ...HOTKEY_OFF } : keyEventToHotkey(e);
    if (!hotkey) return;
    setHeldKey(e.code);
    saveRecording(hotkey);
  });

  const onMouseFollowUp = useEffectEvent((e: Event) => {
    if (recording || isGuarded()) swallow(e);
    if (e.type === 'mouseup' && guardUntil === Infinity) {
      setGuardUntil(performance.now() + AFTER_RELEASE_MS);
    }
  });

  useLayoutEffect(() => {
    if (!recording) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    window.addEventListener('mousedown', (e) => onMouseDown(e), { capture: true, signal });
    window.addEventListener('keydown', (e) => onKeyDown(e), { signal });
    return () => listeners.abort();
  }, [recording]);

  const guarding = recording || guardUntil > 0;
  useLayoutEffect(() => {
    if (!guarding) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    for (const type of ['mouseup', 'auxclick', 'contextmenu']) {
      window.addEventListener(type, (e) => onMouseFollowUp(e), { capture: true, signal });
    }
    // Without focus the release may never arrive.
    window.addEventListener('blur', () => setGuardUntil(0), { signal });
    return () => listeners.abort();
  }, [guarding]);

  useLayoutEffect(() => {
    if (heldKey === null) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    const onHeldKeyDown = (e: KeyboardEvent) => {
      if (e.repeat && e.code === heldKey) swallow(e);
    };
    const onRelease = (e: KeyboardEvent) => {
      if (e.code === heldKey) setHeldKey(null);
    };
    window.addEventListener('keydown', onHeldKeyDown, { capture: true, signal });
    window.addEventListener('keyup', onRelease, { capture: true, signal });
    // Without focus the release never arrives.
    window.addEventListener('blur', () => setHeldKey(null), { signal });
    return () => listeners.abort();
  }, [heldKey]);

  useEffect(() => {
    if (guardUntil === 0 || guardUntil === Infinity) return;
    const timer = window.setTimeout(() => setGuardUntil(0), guardUntil - performance.now());
    return () => window.clearTimeout(timer);
  }, [guardUntil]);

  return (field) => ({
    'data-hotkey-recorder': '',
    onClick: () => {
      if (!isGuarded()) toggleRecording(field);
    },
  });
}
