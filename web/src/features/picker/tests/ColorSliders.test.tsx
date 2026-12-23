// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSliderMemory } from '../../../color/colorMemory';
import { frame } from '../../../store/frame';
import { selectHslSliders, selectRgbSliders } from '../../../store/slices';
import { fakeWindowFrames, setup } from '../../../store/tests/fakes';
import { pointer } from '../../../tests/dom';
import { ColorSliders } from '../ColorSliders';

const BLACK = { r: 0, g: 0, b: 0 };

let frames: ReturnType<typeof fakeWindowFrames>;
beforeEach(() => {
  frames = fakeWindowFrames();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 10));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Both groups. Only the one that `numbers` names is painted. */
function mount() {
  const main = setup({ frame });
  const shared = { store: main.store, memory: createSliderMemory() };
  const view = render(
    <StrictMode>
      <ColorSliders {...shared} channels={['h', 's', 'l']} select={selectHslSliders} />
      <ColorSliders {...shared} channels={['r', 'g', 'b']} select={selectRgbSliders} />
    </StrictMode>
  );
  const tracks = screen.getAllByRole('slider');
  const [hue, saturation, lightness, ...rgb] = tracks;
  return { ...main, ...view, tracks, hue, saturation, lightness, rgb };
}

const paint = () => act(frames.tick);
const thumbOf = (track: Element) => (track.firstElementChild as HTMLElement).style.left;
const numberOf = (track: Element) => track.nextElementSibling!.textContent;
const at = (clientX: number) => ({ clientX });

describe('color sliders', () => {
  it('are named, with a letter beside them', () => {
    const { tracks, rgb } = mount();
    const read = (name: string) => tracks.map((track) => track.getAttribute(name));
    const names = ['Hue', 'Saturation', 'Lightness', 'Red', 'Green', 'Blue'];
    expect(read('aria-label')).toEqual(names);
    expect(read('aria-valuemin')).toEqual(Array(6).fill('0'));
    expect(read('aria-valuemax')).toEqual(['360', '100', '100', '255', '255', '255']);
    expect(read('tabindex')).toEqual(Array(6).fill('0'));
    expect(tracks.map((track) => track.previousElementSibling!.textContent)).toEqual(['H', 'S', 'L', 'R', 'G', 'B']);
    expect(tracks.slice(0, 3).map((track) => track.getAttribute('aria-valuenow'))).toEqual(['262', '55', '56']);
    // RGB is not chosen.
    expect(rgb[0].hasAttribute('aria-valuenow')).toBe(false);
  });

  it('follow a saturation drag at black, where RGB never changes', () => {
    const { get, saturation } = mount();
    act(() => get().applyColorToActiveTarget(BLACK, { commit: true }));
    act(() => pointer(saturation, 'pointerdown', at(20)));
    paint();
    expect(thumbOf(saturation)).toBe('20%');
    act(() => pointer(saturation, 'pointermove', at(70)));
    paint();
    expect(thumbOf(saturation)).toBe('70%');
    expect(get().currentColor).toEqual(BLACK);
  });

  it('show an edit of one group in the other, and keep what RGB cannot hold', () => {
    const { get, hue, saturation, lightness, rgb } = mount();
    act(() => get().applyColorToActiveTarget(BLACK, { commit: true }));
    act(() => pointer(saturation, 'pointerdown', at(70)));
    act(() => pointer(saturation, 'pointerup', at(70)));
    act(() => pointer(hue, 'pointerdown', at(25)));
    act(() => pointer(hue, 'pointerup', at(25)));
    act(() => get().setNumbers('rgb'));
    paint();
    expect(rgb.map(numberOf)).toEqual(['0', '0', '0']);
    act(() => get().setNumbers('hsl'));
    paint();
    expect([hue, saturation].map(numberOf)).toEqual(['90', '70']);

    act(() => get().setNumbers('rgb'));
    paint();
    act(() => pointer(rgb[0], 'pointerdown', at(100)));
    act(() => pointer(rgb[0], 'pointerup', at(100)));
    act(() => get().setNumbers('hsl'));
    paint();
    expect([hue, saturation, lightness].map(numberOf)).toEqual(['0', '100', '50']);
  });

  it('paint the track, the thumb and the number together', () => {
    const { get, lightness } = mount();
    act(() => get().receiveCspColor({ r: 255, g: 0, b: 0 }));
    paint();
    expect(lightness.style.backgroundImage).toBe(
      'linear-gradient(to right, rgb(0, 0, 0), rgb(255, 0, 0), rgb(255, 255, 255))'
    );
    expect([thumbOf(lightness), numberOf(lightness), lightness.getAttribute('aria-valuenow')]).toEqual(['50%', '50', '50']);
  });

  it('step, jump and commit with the keyboard, and leave other keys alone', () => {
    const { get, bridge, hue } = mount();
    const key = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      act(() => void hue.dispatchEvent(event));
      return event.defaultPrevented;
    };
    const before = get().currentColor;
    expect(key({ key: 'Tab' })).toBe(false);
    expect(get().currentColor).toBe(before);
    const seen = [
      { key: 'Home' }, { key: 'ArrowRight' }, { key: 'ArrowUp', shiftKey: true }, { key: 'ArrowDown' },
      { key: 'End' }, { key: 'ArrowLeft', shiftKey: true },
    ].map((init) => {
      expect(key(init)).toBe(true);
      expect(frames.pending()).toBe(0);
      return numberOf(hue);
    });
    expect(seen).toEqual(['0', '1', '11', '10', '360', '350']);
    expect(bridge.pushColor).toHaveBeenCalledTimes(6);
  });

  it('report nothing more when they are removed during a drag', () => {
    const { get, hue, unmount } = mount();
    act(() => pointer(hue, 'pointerdown', at(10)));
    const { currentColor } = get();
    unmount();
    expect(hue.hasPointerCapture(1)).toBe(false);
    pointer(hue, 'pointermove', at(90));
    pointer(hue, 'pointerup', at(90));
    expect(get().currentColor).toBe(currentColor);
  });
});
