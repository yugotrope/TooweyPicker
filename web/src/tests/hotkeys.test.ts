import { describe, expect, it } from 'vitest';
import { keyEventToHotkey, mouseEventToHotkey } from '../hotkeys';

const NONE = { altKey: false, ctrlKey: false, shiftKey: false };
const key = (code: string, held: Partial<typeof NONE> = {}) =>
  keyEventToHotkey({ code, ...NONE, ...held });
const mouse = (button: number, held: Partial<typeof NONE> = {}) =>
  mouseEventToHotkey({ button, ...NONE, ...held });

describe('keyEventToHotkey', () => {
  it.each([
    ['KeyA', 0x41, 'A'],
    ['KeyZ', 0x5a, 'Z'],
    ['Digit0', 0x30, '0'],
    ['Digit9', 0x39, '9'],
    ['F1', 0x70, 'F1'],
    ['F12', 0x7b, 'F12'],
    ['Space', 0x20, 'Space'],
    ['Backquote', 0xc0, '`'],
  ])('maps %s to its Windows virtual key', (code, vk, label) => {
    expect(key(code)).toEqual({ vk, alt: false, ctrl: false, shift: false, label });
  });

  it.each([
    'F13', 'Numpad1', 'Enter', 'Tab', 'ArrowUp', 'Minus', 'AltLeft', 'ControlLeft', 'ShiftRight', '',
  ])('ignores %s', (code) => {
    expect(key(code, { altKey: true })).toBeNull();
  });

  it('keeps the held modifiers and names them in a fixed order', () => {
    expect(key('KeyK', { shiftKey: true, altKey: true, ctrlKey: true })).toEqual({
      vk: 0x4b, alt: true, ctrl: true, shift: true, label: 'Ctrl+Alt+Shift+K',
    });
    expect(key('F5', { shiftKey: true })).toMatchObject({ shift: true, alt: false, label: 'Shift+F5' });
  });
});

describe('mouseEventToHotkey', () => {
  it.each([
    [1, 0x04, 'Middle Click'],
    [2, 0x02, 'Right Click'],
    [3, 0x05, 'Mouse4'],
    [4, 0x06, 'Mouse5'],
  ])('maps button %i to its Windows virtual key', (button, vk, label) => {
    expect(mouse(button)).toEqual({ vk, alt: false, ctrl: false, shift: false, label });
    expect(mouse(button, { ctrlKey: true })).toMatchObject({ vk, ctrl: true, label: `Ctrl+${label}` });
  });

  it('ignores the left button and buttons Windows has no key for', () => {
    expect(mouse(0)).toBeNull();
    expect(mouse(5)).toBeNull();
  });
});
