// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frame } from '../../../store/frame';
import { fakeWindowFrames, setup } from '../../../store/tests/fakes';
import { pointer, press } from '../../../tests/dom';
import { HexField } from '../HexField';

const RED = { r: 200, g: 20, b: 30 };

let frames: ReturnType<typeof fakeWindowFrames>;
beforeEach(() => {
  frames = fakeWindowFrames();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount() {
  const main = setup({ frame });
  const view = render(
    <StrictMode>
      <HexField store={main.store} className="w-full" />
    </StrictMode>
  );
  const field = screen.getByLabelText<HTMLInputElement>('Hex color');
  const focusable = () => main.bridge.setWindowFocusable.mock.calls.map(([on]) => on);
  return { ...main, ...view, field, focusable };
}

describe('hex field', () => {
  it('shows the color, in the next frame', () => {
    const { get, field, focusable } = mount();
    expect(field.value).toBe('#8052CD');
    act(() => get().receiveCspColor(RED));
    act(frames.tick);
    expect(field.value).toBe('#C8141E');
    expect(focusable()).toEqual([]);
  });

  it('takes window focus before the click lands, and selects its text', () => {
    const { field, focusable } = mount();
    act(() => pointer(field, 'mousedown'));
    expect(focusable()).toEqual([true]);
    act(() => field.focus());
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 7]);
    act(() => field.blur());
    expect(focusable()).toEqual([true, true, false]);
  });

  it.each([
    ['Enter', '#c8141e', '#C8141E', 1],
    ['Enter', 'nope', '#8052CD', 0],
    ['Enter', '#8052cd', '#8052CD', 0],
    ['Escape', '#c8141e', '#8052CD', 0],
  ])('ends with %s after %s', (key, typed, shown, commits) => {
    const { get, bridge, field, focusable } = mount();
    act(() => field.focus());
    field.value = typed;
    act(() => press(field, 'a'));
    expect(document.activeElement).toBe(field);
    act(() => press(field, key));
    expect(document.activeElement).not.toBe(field);
    expect(field.value).toBe(shown);
    expect(bridge.pushColor).toHaveBeenCalledTimes(commits);
    if (commits) expect(get().currentColor).toEqual(RED);
    expect(focusable()).toEqual([true, false]);
  });

  it('keeps what is typed while colors arrive, and shows the latest one afterwards', () => {
    const { get, bridge, field } = mount();
    act(() => field.focus());
    field.value = '#77';
    act(() => get().receiveCspColor(RED));
    act(frames.tick);
    expect(field.value).toBe('#77');
    act(() => field.blur());
    expect(field.value).toBe('#C8141E');
    expect(bridge.pushColor).not.toHaveBeenCalled();
    act(() => get().receiveCspColor({ r: 1, g: 2, b: 3 }));
    act(frames.tick);
    expect(field.value).toBe('#010203');
  });

  it('gives window focus back, once and without a commit, when removed while typing', () => {
    const { bridge, field, focusable, unmount } = mount();
    act(() => field.focus());
    field.value = '#ff0000';
    unmount();
    expect(focusable()).toEqual([true, false]);
    expect(bridge.pushColor).not.toHaveBeenCalled();
  });

  it('leaves window focus alone when removed at rest', () => {
    const { field, focusable, unmount } = mount();
    act(() => field.focus());
    act(() => field.blur());
    unmount();
    expect(focusable()).toEqual([true, false]);
  });
});
