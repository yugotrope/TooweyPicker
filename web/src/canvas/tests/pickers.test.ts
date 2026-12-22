// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ValueEditor } from '../../color/valueEditor';
import { drag, expectRemovable, pointer, stubCanvas2d } from '../../tests/dom';
import { ColorWheelWidget } from '../colorWheel';
import { LumaPaletteWidget } from '../lumaPalette';

const GRAY = { r: 128, g: 128, b: 128 };

beforeEach(stubCanvas2d);

describe('color wheel', () => {
  // Without layout the box is 1x1 at the origin, so this is the middle of the wheel.
  const middle = { clientX: 0.5, clientY: 0.5 };

  it('restores its host', () => {
    const called = vi.fn();
    expectRemovable({
      create: (host) => {
        const wheel = new ColorWheelWidget(host, { onColorChange: called }, 200);
        wheel.update(GRAY, 200, 0, 'square');
        return wheel;
      },
      targets: (host) => [...host.querySelectorAll('canvas')],
      act: ([canvas, ...others]) => {
        expect(others).toHaveLength(0);
        pointer(canvas, 'pointerdown', middle);
        pointer(canvas, 'pointerup', middle);
      },
      called,
    });
  });

  it('reports nothing more when it is removed during a drag', () => {
    const onColorChange = vi.fn();
    const host = document.createElement('div');
    const wheel = new ColorWheelWidget(host, { onColorChange }, 200);
    const canvas = host.querySelector('canvas')!;
    pointer(canvas, 'pointerdown', middle);
    pointer(canvas, 'pointermove', middle);
    expect(onColorChange).toHaveBeenCalledTimes(2);
    wheel.dispose();
    pointer(canvas, 'pointermove', middle);
    pointer(canvas, 'pointerup', middle);
    expect(onColorChange).toHaveBeenCalledTimes(2);
  });
});

describe('color wheel at black', () => {
  /** Drags from the middle to a point outside the shape, which lands on its edge. */
  const pickAt = (shape: 'square' | 'triangle', clientX: number, clientY: number) => {
    const onColorChange = vi.fn();
    const host = document.createElement('div');
    const wheel = new ColorWheelWidget(host, { onColorChange }, 200);
    wheel.update({ r: 200, g: 147, b: 100 }, 28, 50, shape);
    const canvas = host.querySelector('canvas')!;
    pointer(canvas, 'pointerdown', { clientX: 0.5, clientY: 0.5 });
    pointer(canvas, 'pointermove', { clientX, clientY });
    return onColorChange.mock.lastCall!;
  };

  it('reports where on the black edge of the square the marker is', () => {
    const [rgb, edit] = pickAt('square', 0.6, 0.95);
    expect(rgb).toEqual({ r: 0, g: 0, b: 0 });
    expect(edit.hue).toBe(28);
    expect(edit.saturation).toBeGreaterThan(50);
    expect(edit.saturation).toBeLessThan(100);
    expect(pickAt('square', 0.4, 0.95)[1].saturation).toBeLessThan(50);
  });

  it('keeps the saturation in the black corner of the triangle', () => {
    // The middle of the triangle has a saturation of its own, and the corner keeps that.
    const [rgb, edit] = pickAt('triangle', 0.25, 0.93);
    expect(rgb).toEqual({ r: 0, g: 0, b: 0 });
    expect(edit.saturation).toBeCloseTo(50);
  });
});

describe('luma palette', () => {
  const create = (host: HTMLElement, onPick: () => void) => {
    const palette = new LumaPaletteWidget(host, new ValueEditor({ onPick, onValue: onPick }), 8);
    palette.render('focused');
    return palette;
  };

  it('restores its host', () => {
    const called = vi.fn();
    expectRemovable({
      create: (host) => create(host, called),
      targets: (host) => [host],
      act: ([host]) => drag(host),
      called,
    });
  });

  it('reports nothing more when it is removed during a drag', () => {
    const onPick = vi.fn();
    const host = document.createElement('div');
    const palette = create(host, onPick);
    pointer(host, 'pointerdown');
    palette.dispose();
    expect(host.hasPointerCapture(1)).toBe(false);
    pointer(host, 'pointermove');
    pointer(host, 'pointerup');
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});
