// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frame } from '../../../store/frame';
import { fakeWindowFrames, setup } from '../../../store/tests/fakes';
import { Mixer } from '../Mixer';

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
      <Mixer store={main.store} />
    </StrictMode>
  );
  const open = (tab: 'mixer' | 'wheel') => {
    act(() => main.get().openTab(tab));
    act(frames.tick);
  };
  open('mixer');
  const cells = screen.getAllByRole('button', { name: 'Use this mix' });
  return { ...main, ...view, open, cells };
}

const corner = (place: string) => screen.getByRole('button', { name: `Edit the ${place} mixer corner` });
const colorOf = (el: HTMLElement) => el.style.backgroundColor;

describe('mixer', () => {
  it('blends its corners over 64 cells that Tab skips', () => {
    const { cells } = mount();
    expect(cells).toHaveLength(64);
    expect(new Set(cells.map((cell) => cell.tabIndex))).toEqual(new Set([-1]));
    const places = ['top left', 'top right', 'bottom left', 'bottom right'];
    expect([0, 7, 56, 63].map((i) => colorOf(cells[i]))).toEqual(places.map((place) => colorOf(corner(place))));
    expect(places.map((place) => colorOf(corner(place)))).toEqual([
      'rgb(255, 196, 140)', 'rgb(72, 202, 208)', 'rgb(110, 28, 62)', 'rgb(30, 50, 120)',
    ]);
    expect(corner('top left').title).toBe('Edit the top left corner');
  });

  it('uses the mix that the cell shows', () => {
    const { get, bridge, cells } = mount();
    act(() => cells[10].click());
    const { r, g, b } = get().currentColor;
    expect(`rgb(${r}, ${g}, ${b})`).toBe(colorOf(cells[10]));
    expect(bridge.pushColor).toHaveBeenCalledTimes(1);
  });

  it('selects a corner and paints its edits', () => {
    const { get, cells } = mount();
    act(() => corner('top right').click());
    expect(get().activeTarget).toBe('cornerTR');
    expect(screen.getAllByRole('button', { pressed: true })).toEqual([corner('top right')]);
    const before = cells.map(colorOf);
    act(() => get().applyColorToActiveTarget(RED, { commit: false }));
    act(frames.tick);
    expect([corner('top right'), cells[7]].map(colorOf)).toEqual(['rgb(200, 20, 30)', 'rgb(200, 20, 30)']);
    // The left column and the bottom row do not depend on it.
    const changed = cells.map((cell, i) => colorOf(cell) !== before[i]);
    expect(changed).toEqual(cells.map((_, i) => i % 8 > 0 && i < 56));
  });

  it('leaves the cells alone while the corners stay the same', () => {
    const { get, open, cells } = mount();
    // A new paint would replace this.
    for (const cell of cells) cell.style.backgroundColor = 'red';
    const propsOf = (cell: HTMLElement) =>
      Object.entries(cell).find(([key]) => key.startsWith('__reactProps'))![1];
    const rendered = cells.map(propsOf);
    open('wheel');
    open('mixer');
    act(() => corner('top left').click());
    act(() => get().applyColorToActiveTarget({ ...get().mixerCorners.tl }, { commit: true }));
    act(frames.tick);
    expect(new Set(cells.map(colorOf))).toEqual(new Set(['red']));
    expect(cells.every((cell, i) => propsOf(cell) === rendered[i])).toBe(true);
    act(() => get().applyColorToActiveTarget(RED, { commit: true }));
    expect(colorOf(cells[0])).toBe('rgb(200, 20, 30)');
  });
});
