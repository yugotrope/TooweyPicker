// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeWithSelector } from 'zustand/middleware';
import { createStore } from 'zustand/vanilla';
import type { RGB } from '../../color/conversions';
import { ValueEditor } from '../../color/valueEditor';
import type { ScaleKind } from '../../color/valueScale';
import { fakeWindowFrames } from '../../store/tests/fakes';
import { pointer, press } from '../../tests/dom';
import { ValueScale } from '../ValueScale';

const RED: RGB = { r: 200, g: 20, b: 30 };

interface State {
  currentColor: RGB;
  lockedOklabL: number;
  kind: ScaleKind;
  shown: boolean;
}
const select = (s: State) => (s.shown ? s : null);

let frames: ReturnType<typeof fakeWindowFrames>;
beforeEach(() => {
  frames = fakeWindowFrames();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount(orientation: 'vertical' | 'horizontal', initial: Partial<State> = {}) {
  const store = createStore<State>()(
    subscribeWithSelector(() => ({
      currentColor: RED, lockedOklabL: 0.5, kind: 'chroma', shown: true, ...initial,
    }))
  );
  const onValue = vi.fn((lockedOklabL: number, currentColor: RGB, _commit: boolean) =>
    store.setState({ lockedOklabL, currentColor })
  );
  const editor = new ValueEditor({ onPick: vi.fn(), onValue });
  const view = render(
    <StrictMode>
      <ValueScale store={store} select={select} editor={editor} orientation={orientation} />
    </StrictMode>
  );
  const host = screen.getByRole('slider');
  const [ramp, thumb] = host.children as unknown as HTMLElement[];
  const set = (state: Partial<State>) => {
    act(() => store.setState(state));
    act(frames.tick);
  };
  return { ...view, store, editor, onValue, host, ramp, thumb, set };
}

const at = (clientX: number, clientY: number) => ({ clientX, clientY });

describe('value scale', () => {
  it.each([
    ['vertical', { top: '40%', left: '' }, 'to top', '60'],
    ['horizontal', { top: '', left: '60%' }, 'to right', ''],
  ] as const)('is a %s slider', (orientation, place, direction, text) => {
    const { host, thumb, ramp } = mount(orientation, { lockedOklabL: 0.6 });
    const attrs = ['tabindex', 'aria-label', 'aria-orientation', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow'];
    expect(attrs.map((name) => host.getAttribute(name))).toEqual([
      '0', 'Value, from black to white', orientation, '0', '100', '60',
    ]);
    expect(thumb.style).toMatchObject(place);
    expect(ramp.style.backgroundImage).toContain(`linear-gradient(${direction}, rgb(0, 0, 0),`);
    expect(thumb.style.backgroundColor).toBe('rgb(200, 20, 30)');
    expect(thumb.style.color).toBe('#ffffff');
    expect(host.textContent).toBe(text);
  });

  it('is dragged along its own axis and commits on release', () => {
    for (const orientation of ['vertical', 'horizontal'] as const) {
      const { host, onValue, unmount } = mount(orientation);
      act(() => pointer(host, 'pointerdown', at(30, 80)));
      act(() => pointer(host, 'pointermove', at(40, 70)));
      act(() => pointer(host, 'pointerup', at(90, 10)));
      expect(onValue.mock.calls.map(([L, , commit]) => [L, commit])).toEqual(
        orientation === 'vertical'
          ? [[expect.closeTo(0.2), false], [expect.closeTo(0.3), false], [0.9, true]]
          : [[0.3, false], [0.4, false], [0.9, true]]
      );
      unmount();
    }
  });

  it('steps, jumps and commits with the keyboard, and leaves other keys alone', () => {
    const { host, onValue } = mount('horizontal');
    const key = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      act(() => void host.dispatchEvent(event));
      return event.defaultPrevented;
    };
    expect(key({ key: 'Tab' })).toBe(false);
    expect(onValue).not.toHaveBeenCalled();
    const values = [
      { key: 'ArrowRight' }, { key: 'ArrowUp', shiftKey: true }, { key: 'ArrowLeft' },
      { key: 'ArrowDown', shiftKey: true }, { key: 'End' }, { key: 'Home' },
    ].map((init) => {
      expect(key(init)).toBe(true);
      const [L, , commit] = onValue.mock.lastCall!;
      expect(commit).toBe(true);
      return Math.round(L * 100);
    });
    expect(values).toEqual([51, 61, 60, 50, 100, 0]);
  });

  it('moves by what it holds still, while the number stays the value', () => {
    const { host, thumb, editor, set } = mount('horizontal');
    expect(thumb.style.left).toBe('50%');
    set({ kind: 'strongColor' });
    const left = Number.parseFloat(thumb.style.left);
    expect(left).toBeCloseTo(editor.memory.ycbcr.y * 100, 3);
    expect(left).not.toBeCloseTo(50, 0);
    expect(host.getAttribute('aria-valuenow')).toBe('50');
    act(() => press(host, 'ArrowRight'));
    expect(editor.memory.ycbcr.y * 100).toBeCloseTo(left + 1, 3);
  });

  it('keeps its color through black', () => {
    const { host, editor, set, thumb } = mount('horizontal');
    const { a, b } = editor.memory;
    act(() => press(host, 'Home'));
    act(frames.tick);
    expect(thumb.style.backgroundColor).toBe('rgb(0, 0, 0)');
    act(() => press(host, 'End'));
    act(frames.tick);
    expect(editor.memory).toMatchObject({ a, b });
    // Another color replaces what it remembered before anything is painted with it.
    set({ currentColor: { r: 128, g: 128, b: 128 }, lockedOklabL: 0.6 });
    expect(editor.memory.a).toBeCloseTo(0, 3);
    expect(thumb.style.backgroundColor).toBe('rgb(128, 128, 128)');
  });

  it('draws the ramp again only when it looks different', () => {
    const { host, ramp, set } = mount('horizontal');
    // A new paint would replace this.
    ramp.style.backgroundImage = 'none';
    for (let x = 10; x < 60; x += 10) {
      act(() => pointer(host, x === 10 ? 'pointerdown' : 'pointermove', at(x, 0)));
      act(frames.tick);
    }
    expect(host.getAttribute('aria-valuenow')).toBe('50');
    expect(ramp.style.backgroundImage).toBe('none');
    set({ currentColor: { r: 20, g: 200, b: 30 } });
    expect(ramp.style.backgroundImage).toContain('linear-gradient');
  });

  it('paints nothing while it is hidden, and everything when it appears', () => {
    const { host, ramp, thumb, set } = mount('vertical', { shown: false });
    set({ currentColor: { r: 1, g: 2, b: 3 } });
    expect(host.hasAttribute('aria-valuenow')).toBe(false);
    set({ shown: true, lockedOklabL: 0.25 });
    expect(host.getAttribute('aria-valuenow')).toBe('25');
    expect(thumb.style.top).toBe('75%');
    expect(ramp.style.backgroundImage).not.toBe('');
  });

  it('reports nothing more when it is removed during a drag', () => {
    const { host, onValue, unmount } = mount('vertical');
    act(() => pointer(host, 'pointerdown', at(0, 50)));
    expect(host.hasPointerCapture(1)).toBe(true);
    unmount();
    expect(host.hasPointerCapture(1)).toBe(false);
    pointer(host, 'pointermove', at(0, 20));
    pointer(host, 'pointerup', at(0, 20));
    expect(onValue).toHaveBeenCalledTimes(1);
  });
});
