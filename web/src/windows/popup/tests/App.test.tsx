// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { Profiler, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WheelMemory } from '../../../color/colorMemory';
import { rgbToHsv } from '../../../color/conversions';
import { ValueEditor } from '../../../color/valueEditor';
import { DEFAULT_SETTINGS } from '../../../cspBridge';
import { frame } from '../../../store/frame';
import { fakeWindowFrames, setupPopup } from '../../../store/tests/fakes';
import { pointer, press, stubCanvas2d } from '../../../tests/dom';
import { created, disposals } from '../../../tests/tracked';
import { App } from '../App';

const tracked = vi.hoisted(() => async (load: () => Promise<object>, name: string) => {
  const { tracked } = await import('../../../tests/tracked');
  return tracked(await load(), name as never);
});
vi.mock('../../../canvas/colorWheel', (load) => tracked(load, 'ColorWheelWidget'));
vi.mock('../../../canvas/lumaPalette', (load) => tracked(load, 'LumaPaletteWidget'));

const RED = { r: 200, g: 20, b: 30 };

let frames: ReturnType<typeof fakeWindowFrames>;
beforeEach(() => {
  stubCanvas2d();
  created.clear();
  frames = fakeWindowFrames();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount() {
  const popup = setupPopup({ frame });
  const { applyColor, applyValue } = popup.get();
  const memory = {
    wheelMemory: { sv: null } as WheelMemory,
    valueEditor: new ValueEditor({
      onPick: (rgb, commit) => applyColor(rgb, { commit, keepLockedL: true }),
      onValue: applyValue,
    }),
  };
  const onRender = vi.fn();
  const ui = (
    <StrictMode>
      <Profiler id="popup" onRender={onRender}>
        <App store={popup.store} {...memory} />
      </Profiler>
    </StrictMode>
  );
  return { ...popup, memory, onRender, ui, ...render(ui) };
}

const wheel = () => screen.getByLabelText('Color wheel');
const palette = () => screen.getByLabelText('Every color at the current value').parentElement!;
const scale = () => screen.getByLabelText('Value, from black to white');
const button = (name: string) => screen.getByRole('button', { name });
const hexShown = () => screen.getByText(/^#[0-9A-F]{6}$/i).textContent!.toUpperCase();

// Without layout every box is 1x1 at the origin, so positions run from 0 to 1.
const at = (x: number, y: number) => ({ clientX: x, clientY: y });

describe('popup window', () => {
  it('creates each widget twice under StrictMode and keeps one', () => {
    const { container, unmount } = mount();
    expect([...created.keys()].sort()).toEqual(['ColorWheelWidget', 'LumaPaletteWidget']);
    for (const name of created.keys()) expect(disposals(name), name).toEqual([1, 0]);
    expect(container.querySelectorAll('canvas')).toHaveLength(2);
    expect(container.querySelectorAll('.palette-cursor')).toHaveLength(1);
    expect(container.querySelectorAll('.value-thumb')).toHaveLength(1);

    unmount();
    for (const name of created.keys()) expect(disposals(name), name).toEqual([1, 1]);
  });

  it.each([
    ['wheel', wheel],
    ['palette', palette],
    ['value scale', scale],
  ] as const)('commits nothing to React during a %s drag', (name, target) => {
    const { get, onRender } = mount();
    if (name !== 'wheel') act(() => button('Palette').click());
    onRender.mockClear();
    const before = get().currentColor;
    const seen = new Set<string>();
    act(() => pointer(target(), 'pointerdown', at(0.5, 0.5)));
    for (let i = 1; i <= 120; i++) {
      act(() => pointer(target(), 'pointermove', at(0.5 + i / 1000, 0.5 - i / 1000)));
      act(frames.tick);
      seen.add(hexShown());
    }
    act(() => pointer(target(), 'pointerup', at(0.62, 0.38)));
    expect(get().currentColor).not.toEqual(before);
    expect(seen.size).toBeGreaterThan(10);
    expect(onRender).not.toHaveBeenCalled();
    expect(frames.pending()).toBe(0);
  });

  it('asks for one frame per change, and none once it is painted', () => {
    const { get } = mount();
    expect(frames.raf).not.toHaveBeenCalled();
    act(() => get().receiveCspColor(RED));
    act(() => get().receiveCspColor(RED));
    expect(frames.raf).toHaveBeenCalledTimes(1);
    expect(hexShown()).not.toBe('#C8141E');
    act(frames.tick);
    expect(hexShown()).toBe('#C8141E');
    expect(frames.pending()).toBe(0);

    act(() => get().setWheelShape('square'));
    act(frames.tick);
    expect(frames.pending()).toBe(0);
    expect(frames.raf).toHaveBeenCalledTimes(2);
  });

  it('shows one picker with its own tools', () => {
    const { get } = mount();
    const shown = () => [wheel().closest('[hidden]'), scale().closest('[hidden]')].map((el) => el === null);
    expect(shown()).toEqual([true, false]);
    expect(button('Wheel').getAttribute('aria-pressed')).toBe('true');
    act(() => button('Square').click());
    expect(button('Square').getAttribute('aria-pressed')).toBe('true');
    expect(button('Triangle').getAttribute('aria-pressed')).toBe('false');

    act(() => button('Palette').click());
    expect(shown()).toEqual([false, true]);
    expect(screen.queryByRole('button', { name: 'Square' })).toBeNull();
    act(() => button('Full palette').click());
    expect(button('Full palette').getAttribute('aria-pressed')).toBe('true');
    expect(get()).toMatchObject({ mode: 'luma', wheelShape: 'square', lumaMode: 'full' });
  });

  it('moves the Full palette scale along luma while strong color is on', () => {
    const { get } = mount();
    act(() => get().receiveCspColor(RED));
    act(() => button('Palette').click());
    act(() => button('Full palette').click());
    act(frames.tick);
    const place = () => 100 - Number.parseFloat((scale().lastElementChild as HTMLElement).style.top);
    const value = get().lockedOklabL * 100;
    expect(place()).not.toBeCloseTo(value, 0);
    act(() => get().applyAppSettings({ ...DEFAULT_SETTINGS, defaultPickerMode: 'luma', lumaMode: 'full', chromaticLumaSlider: false }));
    act(frames.tick);
    expect(place()).toBeCloseTo(value, 3);
    expect(scale().textContent).toBe(String(Math.round(value)));
  });

  it('paints a commit at once and restores the original color', () => {
    const { get } = mount();
    act(() => get().open(RED));
    act(frames.tick);
    act(() => button('Palette').click());
    act(frames.tick);
    act(() => press(scale(), 'Home'));
    expect(frames.pending()).toBe(0);
    expect(hexShown()).toBe('#000000');
    act(() => button('Go back to the color from Clip Studio Paint').click());
    expect(hexShown()).toBe('#C8141E');
  });

  it('keeps the unquantized picker values when it is mounted again', () => {
    const { get, memory, ui, unmount } = mount();
    const pickAt = (target: Element, x: number, y: number) => {
      act(() => pointer(target, 'pointerdown', at(x, y)));
      act(() => pointer(target, 'pointerup', at(x, y)));
    };
    pickAt(wheel(), 0.42, 0.62);
    const picked = memory.wheelMemory.sv!;
    expect(rgbToHsv(get().currentColor).s).not.toBeCloseTo(picked.s, 3);
    unmount();
    const second = render(ui);
    pickAt(wheel(), 0.5, 0.08);
    expect(memory.wheelMemory.sv).toMatchObject({ s: picked.s, v: picked.v });

    act(() => button('Palette').click());
    act(frames.tick);
    pickAt(palette(), 0.45, 0.4);
    const value = memory.valueEditor.memory;
    second.unmount();
    render(ui);
    expect(memory.valueEditor.memory).toBe(value);
  });
});
