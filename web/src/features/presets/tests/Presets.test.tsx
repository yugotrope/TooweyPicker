// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewport3D } from '../../../canvas/viewport3d';
import { createDefaultPresets } from '../../../state';
import { frame } from '../../../store/frame';
import { fakeWindowFrames, setup } from '../../../store/tests/fakes';
import { Presets } from '../Presets';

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
  let drawn = 0;
  const draw = vi.fn<Viewport3D['renderPresetThumbnail']>(() => `data:,${++drawn}`);
  const viewport = { current: { renderPresetThumbnail: draw } as unknown as Viewport3D };
  const { container } = render(
    <StrictMode>
      <Presets store={main.store} viewport={viewport} />
    </StrictMode>
  );
  const slots = [...container.querySelectorAll<HTMLButtonElement>('.grid > button')];
  const images = slots.map((slot) => slot.querySelector('img')!);
  /** The slots drawn by `change` and the frame after it. */
  const drawnBy = (change: () => void) => {
    const before = images.map((image) => image.getAttribute('src'));
    draw.mockClear();
    act(change);
    expect(draw).not.toHaveBeenCalled();
    act(frames.tick);
    const changed = images.flatMap((image, i) => (image.getAttribute('src') === before[i] ? [] : [i]));
    expect(draw).toHaveBeenCalledTimes(changed.length);
    return changed;
  };
  return { ...main, slots, images, draw, drawnBy };
}

const load = async (main: Pick<ReturnType<typeof mount>, 'bridge' | 'get'>, presets: unknown) => {
  main.bridge.loadPresets.mockResolvedValueOnce(JSON.stringify(presets));
  await act(() => main.get().loadSavedPresets());
};
const pressed = (slots: Element[]) => slots.map((slot) => slot.getAttribute('aria-pressed') === 'true').indexOf(true);

describe('preset slots', () => {
  it('draw each thumbnail once, and only when the tab opens', () => {
    const { get, draw, drawnBy, slots } = mount();
    expect(slots).toHaveLength(6);
    expect(draw).not.toHaveBeenCalled();
    expect(drawnBy(() => get().openTab('presets'))).toEqual([0, 1, 2, 3, 4, 5]);
    const { material, lights } = get().presets[5]!;
    expect(draw).toHaveBeenLastCalledWith(material, lights, 96);
    expect(drawnBy(() => get().openTab('wheel'))).toEqual([]);
    expect(drawnBy(() => get().openTab('presets'))).toEqual([]);
    expect(drawnBy(() => get().choosePreset(3))).toEqual([]);
  });

  it('draw only the slots that changed', async () => {
    const main = mount();
    const { get, draw, drawnBy, slots } = main;
    drawnBy(() => get().openTab('presets'));
    act(() => get().toggleSavingPreset());
    expect(drawnBy(() => slots[2].click())).toEqual([2]);
    expect(get().presets[2]!.name).toBe('Preset 3');

    // Everything is loaded again, but two slots look as before only by their content.
    draw.mockClear();
    const saved = createDefaultPresets();
    saved[4]!.material.gloss = 0.99;
    await load(main, saved);
    act(frames.tick);
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('wait with a change until the tab is open', async () => {
    const main = mount();
    const { get, draw, drawnBy } = main;
    drawnBy(() => get().openTab('presets'));
    act(() => get().openTab('wheel'));
    draw.mockClear();
    const saved = createDefaultPresets();
    saved[1]!.name = 'Mine';
    await load(main, saved);
    act(frames.tick);
    expect(draw).not.toHaveBeenCalled();
    expect(drawnBy(() => get().openTab('presets'))).toEqual([1]);
  });

  it('say what a click does', () => {
    const { get, slots } = mount();
    act(() => get().openTab('presets'));
    const label = () => {
      expect(slots[1].title).toBe(slots[1].getAttribute('aria-label'));
      return slots[1].title;
    };
    expect([label(), pressed(slots)]).toEqual(['Neon Rose (slot 2)', 0]);
    act(() => slots[1].click());
    expect(pressed(slots)).toBe(1);
    act(() => get().toggleSavingPreset());
    expect([label(), pressed(slots)]).toEqual(['Save here, over slot 2 (Neon Rose)', -1]);
    act(() => slots[4].click());
    expect([label(), pressed(slots)]).toEqual(['Neon Rose (slot 2)', 4]);
  });

  it('show an empty slot without an image, and take it back when a save fails', async () => {
    const main = mount();
    const { get, bridge, images, slots, drawnBy } = main;
    const saved = createDefaultPresets();
    saved[1] = null;
    await load(main, saved);
    expect(drawnBy(() => get().openTab('presets'))).toEqual([0, 2, 3, 4, 5]);
    expect([images[1].hidden, images[0].hidden, slots[1].title]).toEqual([true, false, 'Empty (slot 2)']);

    bridge.savePresets.mockRejectedValueOnce('no space');
    act(() => get().toggleSavingPreset());
    await act(async () => slots[1].click());
    expect([images[1].hidden, slots[1].title]).toEqual([true, 'Empty (slot 2)']);
    act(() => get().toggleSavingPreset());
    expect(drawnBy(() => slots[1].click())).toEqual([1]);
    expect(images[1].hidden).toBe(false);
  });
});
