import type { HotkeyConfig } from './cspBridge';

type Modifiers = Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'shiftKey'>;

export const HOTKEY_OFF: HotkeyConfig = {
  vk: 0,
  alt: false,
  ctrl: false,
  shift: false,
  label: 'Disabled',
};

const MOUSE_BUTTONS: Record<number, [vk: number, label: string]> = {
  1: [0x04, 'Middle Click'],
  2: [0x02, 'Right Click'],
  3: [0x05, 'Mouse4'],
  4: [0x06, 'Mouse5'],
};

function withModifiers(e: Modifiers, vk: number, keyLabel: string): HotkeyConfig {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(keyLabel);
  return { vk, alt: e.altKey, ctrl: e.ctrlKey, shift: e.shiftKey, label: parts.join('+') };
}

/** Null for keys that cannot be a hotkey, including a modifier on its own. */
export function keyEventToHotkey(e: Modifiers & Pick<KeyboardEvent, 'code'>): HotkeyConfig | null {
  const { code } = e;
  if (/^Key[A-Z]$/.test(code)) return withModifiers(e, code.charCodeAt(3), code.slice(3));
  if (/^Digit[0-9]$/.test(code)) return withModifiers(e, code.charCodeAt(5), code.slice(5));
  // VK_F1 = 0x70
  if (/^F([1-9]|1[0-2])$/.test(code)) return withModifiers(e, 0x6f + Number(code.slice(1)), code);
  if (code === 'Space') return withModifiers(e, 0x20, 'Space');
  if (code === 'Backquote') return withModifiers(e, 0xc0, '`');
  return null;
}

/** Null for the left button, which has to keep working as a click. */
export function mouseEventToHotkey(e: Modifiers & Pick<MouseEvent, 'button'>): HotkeyConfig | null {
  const button = MOUSE_BUTTONS[e.button];
  return button ? withModifiers(e, ...button) : null;
}
