// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { pointer } from '../../tests/dom';
import { bindDrag, sliderKeyValue } from '../drag';

describe('a drag', () => {
  it('reports places inside the element, and the release as the commit', () => {
    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 100, 50));
    const move = vi.fn();
    bindDrag(el, move, new AbortController().signal);
    pointer(el, 'pointermove', { clientX: 60, clientY: 45 });
    pointer(el, 'pointerdown', { clientX: 60, clientY: 45, button: 2 });
    expect(move).not.toHaveBeenCalled();

    pointer(el, 'pointerdown', { clientX: 60, clientY: 45 });
    pointer(el, 'pointermove', { clientX: 500, clientY: -500 });
    expect(el.hasPointerCapture(1)).toBe(true);
    pointer(el, 'pointerup', { clientX: 35, clientY: 30 });
    expect(el.hasPointerCapture(1)).toBe(false);
    pointer(el, 'pointermove', { clientX: 60, clientY: 45 });
    expect(move.mock.calls).toEqual([[0.5, 0.5, false], [1, 0, false], [0.25, 0.2, true]]);
  });

  it('releases the pointer and reports nothing more when interrupted, not even a commit', () => {
    const el = document.createElement('div');
    const move = vi.fn();
    const teardown = new AbortController();
    bindDrag(el, move, teardown.signal);
    pointer(el, 'pointerdown');
    pointer(el, 'pointermove');
    expect(move).toHaveBeenCalledTimes(2);
    expect(el.hasPointerCapture(1)).toBe(true);

    teardown.abort();
    expect(el.hasPointerCapture(1)).toBe(false);
    pointer(el, 'pointermove');
    pointer(el, 'pointerup');
    pointer(el, 'pointercancel');
    expect(move).toHaveBeenCalledTimes(2);
  });

  it('does not carry over to a new one on the same element', () => {
    const el = document.createElement('div');
    const first = new AbortController();
    bindDrag(el, vi.fn(), first.signal);
    pointer(el, 'pointerdown');
    first.abort();
    const move = vi.fn();
    bindDrag(el, move, new AbortController().signal);
    pointer(el, 'pointermove');
    pointer(el, 'pointerup');
    expect(move).not.toHaveBeenCalled();
  });
});

describe('slider keys', () => {
  const press = (key: string, shiftKey = false, current = 50) =>
    sliderKeyValue({ key, shiftKey }, current, 100);

  it('steps, jumps and stays in range', () => {
    expect(press('ArrowRight')).toBe(51);
    expect(press('ArrowDown', true)).toBe(40);
    expect(press('ArrowUp', true, 95)).toBe(100);
    expect(press('Home')).toBe(0);
    expect(press('End')).toBe(100);
    expect(press('Tab')).toBeNull();
  });
});
