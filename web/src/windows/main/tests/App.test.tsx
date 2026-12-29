// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { Profiler, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Viewport3D } from '../../../canvas/viewport3d';
import { createSliderMemory } from '../../../color/colorMemory';
import { ValueEditor } from '../../../color/valueEditor';
import { DEFAULT_SETTINGS } from '../../../cspBridge';
import type { PickerMemory } from '../../../features/picker/ColorPanel';
import type { AppData } from '../../../store/appStore';
import { frame } from '../../../store/frame';
import { fakeWindowFrames, setup } from '../../../store/tests/fakes';
import { drag, pointer, press, stubCanvas2d } from '../../../tests/dom';
import { created, disposals } from '../../../tests/tracked';
import { FakeRenderer } from '../../../tests/webgl';
import { App } from '../App';

vi.mock('three', async (load) => ({
  ...(await load<typeof import('three')>()),
  WebGLRenderer: (await import('../../../tests/webgl')).FakeRenderer,
}));
vi.mock('../../../canvas/models', async (load) => ({
  ...(await load<typeof import('../../../canvas/models')>()),
  loadModelFromUrl: () => new Promise(() => {}),
}));
const tracked = vi.hoisted(() => async (load: () => Promise<object>, name: string) => {
  const { tracked } = await import('../../../tests/tracked');
  return tracked(await load(), name as never);
});
vi.mock('../../../canvas/viewport3d', (load) => tracked(load, 'Viewport3D'));
vi.mock('../../../canvas/colorWheel', (load) => tracked(load, 'ColorWheelWidget'));
vi.mock('../../../canvas/lumaPalette', (load) => tracked(load, 'LumaPaletteWidget'));

const RED = { r: 200, g: 20, b: 30 };

let frames: ReturnType<typeof fakeWindowFrames>;
beforeEach(() => {
  stubCanvas2d();
  created.clear();
  FakeRenderer.made.length = 0;
  frames = fakeWindowFrames();
  // Every element fills the same square, so 0..100 px is the whole range of a widget.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mount() {
  const main = setup({ frame });
  const { applyColorToActiveTarget, applyValue } = main.get();
  const memory: PickerMemory = {
    wheelMemory: { sv: null },
    sliderMemory: createSliderMemory(),
    valueEditor: new ValueEditor({
      onPick: (rgb, commit) => applyColorToActiveTarget(rgb, { commit, keepLockedL: true }),
      onValue: applyValue,
    }),
  };
  const onRender = vi.fn();
  const ui = (
    <StrictMode>
      <Profiler id="main" onRender={onRender}>
        <App store={main.store} {...memory} />
      </Profiler>
    </StrictMode>
  );
  return { ...main, memory, onRender, ui, ...render(ui) };
}

const isShown = (el: Element) => el.closest('[hidden]') === null;
const shown = <T extends Element>(els: T[]): T => {
  const visible = els.filter(isShown);
  expect(visible).toHaveLength(1);
  return visible[0];
};
const button = (name: string) => shown(screen.getAllByRole('button', { name, hidden: true }));
const slider = (name: string) =>
  shown(screen.getAllByRole<HTMLInputElement>('slider', { name, hidden: true }));
const rangeOf = (label: string) =>
  shown(screen.getAllByText(label).filter((el) => el.closest('label') !== null))
    .closest('label')!
    .querySelector('input')!;
const hexField = () => shown(screen.getAllByLabelText<HTMLInputElement>('Hex color'));
const wheel = () => screen.getByLabelText('Color wheel');
const palette = () => screen.getByLabelText('Every color at the current value').parentElement!;
const canvas = () => document.querySelector<HTMLCanvasElement>('.viewport-canvas')!;
const previousSwatch = () => button('Go back to the previous color');
const currentSwatch = () => previousSwatch().previousElementSibling as HTMLElement;
const isPressed = (name: string) => button(name).getAttribute('aria-pressed') === 'true';
const click = (name: string) => act(() => button(name).click());
const paint = () => act(frames.tick);
const at = (x: number, y: number) => ({ clientX: x, clientY: y });
const css = ({ r, g, b }: AppData['currentColor']) => `rgb(${r}, ${g}, ${b})`;
const liveRenderers = () =>
  FakeRenderer.made.filter((r) => r.forceContextLoss.mock.calls.length === 0);

describe('mounting', () => {
  it('creates each widget twice under StrictMode and keeps one', () => {
    const { container, unmount } = mount();
    expect([...created.keys()].sort()).toEqual([
      'ColorWheelWidget', 'LumaPaletteWidget', 'Viewport3D',
    ]);
    for (const name of created.keys()) expect(disposals(name), name).toEqual([1, 0]);
    expect(FakeRenderer.made).toHaveLength(2);
    expect(liveRenderers()).toHaveLength(1);

    const count = (selector: string) => container.querySelectorAll(selector).length;
    expect(count('.viewport-canvas')).toBe(1);
    expect(liveRenderers()[0].domElement).toBe(canvas());
    expect(count('canvas')).toBe(3);
    expect(count('.light-handle')).toBe(2);
    expect(count('.angle-pad')).toBe(1);
    expect(count('.value-thumb')).toBe(2);
    expect(count('.slider-track')).toBe(6);
    expect(count('[aria-label$="mixer corner"]')).toBe(4);
    expect(count('img')).toBe(6);

    unmount();
    for (const name of created.keys()) expect(disposals(name), name).toEqual([1, 1]);
    expect(liveRenderers()).toHaveLength(0);
  });

  it('draws thumbnails with the live viewport, also when Presets is open from the start', () => {
    const { get, ui, unmount } = mount();
    const draw = vi.spyOn(Viewport3D.prototype, 'renderPresetThumbnail');
    click('Presets');
    expect(draw).not.toHaveBeenCalled();
    paint();
    expect(draw).toHaveBeenCalledTimes(6);
    unmount();

    draw.mockClear();
    FakeRenderer.made.length = 0;
    const { container } = render(ui);
    expect(draw).toHaveBeenCalledTimes(6);
    for (const img of container.querySelectorAll('img')) expect(img.getAttribute('src')).toBeTruthy();
    const [disposed, live] = FakeRenderer.made;
    expect(liveRenderers()).toEqual([live]);
    disposed.readRenderTargetPixels.mockClear();
    live.readRenderTargetPixels.mockClear();
    act(() => get().toggleSavingPreset());
    act(() => get().choosePreset(2));
    paint();
    expect(live.readRenderTargetPixels).toHaveBeenCalledTimes(1);
    expect(disposed.readRenderTargetPixels).not.toHaveBeenCalled();
  });

  it('keeps the unquantized slider values when it is mounted again', () => {
    const { get, ui, unmount } = mount();
    act(() => get().applyColorToActiveTarget({ r: 0, g: 0, b: 0 }, { commit: true }));
    act(() => pointer(slider('Saturation'), 'pointerdown', at(70, 0)));
    act(() => pointer(slider('Saturation'), 'pointerup', at(70, 0)));
    expect(slider('Saturation').getAttribute('aria-valuenow')).toBe('70');
    unmount();
    render(ui);
    expect(slider('Saturation').getAttribute('aria-valuenow')).toBe('70');
  });
});

describe('dragging', () => {
  type Move = (el: HTMLElement, step: number) => void;
  const native: Move = (el, step) => pointer(el, 'pointermove', at(20 + step / 2, 60 - step / 4));
  const range: Move = (el, step) => {
    (el as HTMLInputElement).value = String(0.1 + step / 150);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const handle = (title: string) => () => screen.getByTitle(title);
  const cases: [string, () => HTMLElement, Move, PointerEventInit, string[], (s: AppData) => unknown][] = [
    ['the wheel', wheel, native, {}, [], (s) => s.currentColor],
    ['the palette', palette, native, {}, ['Luma Palette'], (s) => s.currentColor],
    ['a value scale', () => slider('Value, from black to white'), native, {}, [], (s) => s.lockedOklabL],
    ['the palette scale', () => slider('Value, from black to white'), native, {}, ['Luma Palette', 'Full'], (s) => s.currentColor],
    ['a color slider', () => slider('Hue'), native, {}, [], (s) => s.currentColor],
    ['a slider next to the wheel', () => slider('Red'), native, {}, ['RGB'], (s) => s.currentColor],
    ['a mixer corner', () => slider('Hue'), native, {}, ['Mixer', 'Edit the top left mixer corner'], (s) => s.mixerCorners.tl],
    ['gloss', () => rangeOf('Gloss'), range, {}, [], (s) => s.materials[0].gloss],
    ['sss', () => rangeOf('SSS'), range, {}, [], (s) => s.materials[0].sssStrength],
    ['light intensity', () => rangeOf('Intensity'), range, {}, ['Key'], (s) => s.lights.key.intensity],
    ['light spread', () => rangeOf('Spread'), range, {}, ['Rim'], (s) => s.lights.rim.spread],
    ['the key light', handle('Drag to move the key light'), native, {}, [], (s) => s.lights.keyPos],
    ['the rim light', handle('Drag to move the rim light'), native, {}, [], (s) => s.lights.rimAngle],
    ['the model', canvas, native, { button: 2 }, [], (s) => s.modelRotation],
  ];

  it.each(cases)('%s commits nothing to React', (_name, target, move, init, before, read) => {
    const { get, onRender } = mount();
    for (const name of before) click(name);
    paint();
    onRender.mockClear();
    const el = target();
    const seen = new Set<string>();
    act(() => pointer(el, 'pointerdown', { ...at(20, 60), ...init }));
    for (let step = 1; step <= 120; step++) {
      act(() => move(el, step));
      paint();
      expect(frames.pending()).toBe(0);
      seen.add(JSON.stringify(read(get())));
    }
    act(() => pointer(el, 'pointerup', { ...at(80, 30), ...init }));
    expect(seen.size).toBeGreaterThan(10);
    expect(onRender).not.toHaveBeenCalled();
    expect(frames.pending()).toBe(0);
  });

  it('on the model renders only the change of the selection, on the first move', () => {
    const { get, onRender } = mount();
    onRender.mockClear();
    act(() => pointer(canvas(), 'pointerdown', at(50, 50)));
    expect(get().activeTarget).toBe('direct');
    expect(onRender).toHaveBeenCalled();
    onRender.mockClear();
    for (let step = 1; step <= 120; step++) {
      act(() => native(canvas(), step));
      paint();
    }
    act(() => pointer(canvas(), 'pointerup', at(50, 50)));
    expect(onRender).not.toHaveBeenCalled();
    expect(frames.pending()).toBe(0);
  });

  it('moves the thumb, the fill, the number and the dot', () => {
    mount();
    click('Key');
    paint();
    const intensity = rangeOf('Intensity');
    act(() => range(intensity, 60));
    paint();
    expect(intensity.style.getPropertyValue('--p')).toBe('25%');
    expect(intensity.closest('label')!.textContent).toBe('Intensity0.50');

    act(() => pointer(wheel(), 'pointerdown', at(50, 5)));
    act(() => pointer(wheel(), 'pointermove', at(95, 50)));
    paint();
    const dot = button('Key').querySelector('span')!;
    expect(dot.style.backgroundColor).toBe(currentSwatch().style.backgroundColor);
    act(() => pointer(wheel(), 'pointerup', at(95, 50)));
  });
});

describe('frames', () => {
  it('asks for one per change, and for none once it is painted or while nothing happens', () => {
    const { get } = mount();
    expect(frames.raf).not.toHaveBeenCalled();
    const changes: (() => void)[] = [
      () => get().receiveCspColor(RED), () => get().openTab('luma'),
      () => get().setStageSize(220), () => get().openTab('presets'),
      () => get().openTab('mixer'), () => get().selectTarget('rim'), () => get().toggleBlur(),
      () => get().choosePreset(3), () => get().showModel('planar'),
    ];
    for (const [i, change] of changes.entries()) {
      act(change);
      expect(frames.pending()).toBe(1);
      paint();
      expect(frames.pending()).toBe(0);
      expect(frames.raf).toHaveBeenCalledTimes(i + 1);
    }
    act(() => get().toggleSavingPreset());
    act(() => get().notify('Hello'));
    expect(screen.getByText('Hello').className).toBe('toast show');
  });
});

describe('the previous color', () => {
  const START = { r: 128, g: 82, b: 205 };

  it('is the one before a press, although the press already edits', () => {
    const { get } = mount();
    act(() => pointer(slider('Hue'), 'pointerdown', at(10, 0)));
    paint();
    expect(get().currentColor).not.toEqual(START);
    expect(previousSwatch().style.backgroundColor).toBe(css(START));
    // Focus arrives after the edit, and must not count as a new gesture.
    act(() => slider('Hue').focus());
    act(() => pointer(slider('Hue'), 'pointermove', at(40, 0)));
    act(() => pointer(slider('Hue'), 'pointerup', at(60, 0)));
    expect(get().previousColor).toEqual(START);
    expect(previousSwatch().style.backgroundColor).toBe(css(START));
  });

  it('stays while keys keep editing, and starts over with the next focus', () => {
    const { get } = mount();
    act(() => slider('Hue').focus());
    for (const key of ['ArrowRight', 'ArrowRight', 'Home']) act(() => press(slider('Hue'), key));
    expect(get().previousColor).toEqual(START);
    const before = get().currentColor;
    act(() => slider('Lightness').focus());
    expect(get().previousColor).toEqual(START);
    act(() => press(slider('Lightness'), 'End'));
    expect(get().previousColor).toEqual(before);
  });

  it('starts over with a focus that follows a finished or a cancelled press', () => {
    for (const end of ['pointerup', 'pointercancel']) {
      const { get, unmount } = mount();
      act(() => pointer(slider('Hue'), 'pointerdown', at(10, 0)));
      act(() => pointer(slider('Hue'), end, at(30, 0)));
      const before = get().currentColor;
      act(() => slider('Saturation').focus());
      act(() => press(slider('Saturation'), 'Home'));
      expect(get().previousColor, end).toEqual(before);
      unmount();
    }
  });

  it('covers the model, also where the viewport stops the event', () => {
    const { get } = mount();
    act(() => drag(canvas()));
    expect(get().previousColor).toEqual(START);
    act(() => get().applyColorToActiveTarget(RED, { commit: false }));
    // Pressing a light handle starts a gesture although it stops `pointerdown`.
    act(() => pointer(screen.getByTitle('Drag to move the key light'), 'pointerdown'));
    act(() => get().applyColorToActiveTarget(START, { commit: true }));
    expect(get().previousColor).toEqual(RED);
  });

  it('comes back with one click, and so does the newer one', () => {
    const { get } = mount();
    act(() => drag(slider('Hue')));
    const edited = get().currentColor;
    act(() => previousSwatch().click());
    expect(get().currentColor).toEqual(START);
    act(() => previousSwatch().click());
    expect(get().currentColor).toEqual(edited);
  });
});

describe('tabs', () => {
  it('show their pane at once and fill it in the next frame', () => {
    const { get } = mount();
    act(() => get().receiveCspColor(RED));
    paint();
    expect(isShown(palette())).toBe(false);
    click('Luma Palette');
    expect([isShown(palette()), isShown(wheel())]).toEqual([true, false]);
    expect(isPressed('Luma Palette')).toBe(true);
    expect(frames.pending()).toBe(1);
    paint();
    const cursor = palette().querySelector<HTMLElement>('.palette-cursor')!;
    expect(cursor.style.backgroundColor).toBe(css(RED));

    click('Mixer');
    paint();
    expect(isShown(palette())).toBe(false);
    expect(screen.getAllByRole('button', { name: 'Use this mix' })).toHaveLength(64);
  });

  it('offer the shapes of the open picker', () => {
    const { get, bridge } = mount();
    const group = (name: string) => screen.getByRole('group', { name, hidden: true });
    expect([isShown(group('Wheel shape')), isShown(group('Palette shape'))]).toEqual([true, false]);
    click('Square');
    expect(isPressed('Square')).toBe(true);
    click('Luma Palette');
    expect([isShown(group('Wheel shape')), isShown(group('Palette shape'))]).toEqual([false, true]);
    act(() => within(group('Palette shape')).getByText('Full').click());
    expect(get()).toMatchObject({ wheelShape: 'square', lumaMode: 'full' });
    expect(bridge.broadcastPickerPrefs).toHaveBeenCalledTimes(3);
  });

  it('resize their picker with the stage', () => {
    const { get } = mount();
    const wheelCanvas = wheel() as HTMLCanvasElement;
    expect(wheelCanvas.style.width).toBe('200px');
    act(() => get().setStageSize(220));
    paint();
    expect(wheelCanvas.style.width).toBe('176px');
    click('Luma Palette');
    paint();
    expect(palette().querySelector('canvas')!.width).toBe(220);
  });
});

it('moves the Full palette scale along luma while strong color is on', () => {
  const { get } = mount();
  act(() => get().receiveCspColor(RED));
  click('Luma Palette');
  click('Full');
  act(frames.tick);
  const place = () => 100 - Number.parseFloat((slider('Value, from black to white').lastElementChild as HTMLElement).style.top);
  const value = get().lockedOklabL * 100;
  expect(place()).not.toBeCloseTo(value, 0);
  act(() => get().applyAppSettings({ ...DEFAULT_SETTINGS, defaultPickerMode: 'luma', lumaMode: 'full', chromaticLumaSlider: false }));
  act(frames.tick);
  expect(place()).toBeCloseTo(value, 3);
  expect(slider('Value, from black to white').textContent).toBe(String(Math.round(value)));
});

describe('the slider strip', () => {
  it('shows Gloss and SSS, or the settings of the selected light', () => {
    mount();
    const visible = () =>
      ['Gloss', 'Gloss of Mat 1', 'SSS', 'SSS of Mat 1', 'Intensity', 'Spread'].filter((label) =>
        screen.queryAllByText(label).some((el) => el.closest('label') !== null && isShown(el))
      );
    expect(visible()).toEqual(['Gloss', 'SSS']);
    click('SSS');
    expect(visible()).toEqual(['Gloss', 'SSS']);
    click('Rim');
    expect(visible()).toEqual(['Intensity', 'Spread']);
    act(() => drag(canvas()));
    expect(visible()).toEqual(['Gloss of Mat 1', 'SSS of Mat 1']);
  });

  it('moves ten steps with Shift and leaves plain arrows to the browser', () => {
    const { get } = mount();
    const gloss = rangeOf('Gloss');
    const key = (el: HTMLInputElement, init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      act(() => void el.dispatchEvent(event));
      return event.defaultPrevented;
    };
    expect(key(gloss, { key: 'ArrowRight', shiftKey: true })).toBe(true);
    expect(get().materials[0].gloss).toBeCloseTo(0.52);
    expect(key(gloss, { key: 'ArrowDown', shiftKey: true })).toBe(true);
    expect(get().materials[0].gloss).toBeCloseTo(0.42);
    expect(key(gloss, { key: 'ArrowRight' })).toBe(false);
    expect(key(gloss, { key: 'Tab', shiftKey: true })).toBe(false);
    for (let i = 0; i < 9; i++) key(gloss, { key: 'ArrowUp', shiftKey: true });
    expect(get().materials[0].gloss).toBe(1);

    const sss = rangeOf('SSS');
    expect(key(sss, { key: 'ArrowRight', shiftKey: true })).toBe(true);
    expect(get().materials[0].sssStrength).toBeCloseTo(0.1);
    expect(key(sss, { key: 'ArrowDown', shiftKey: true })).toBe(true);
    expect(get().materials[0].sssStrength).toBeCloseTo(0);
    expect(key(sss, { key: 'ArrowRight' })).toBe(false);
  });
});

describe('target tabs', () => {
  it('shows all 7 tabs in order and keeps the SSS dot true-color at zero strength', () => {
    const { get } = mount();
    const nav = screen.getByRole('navigation', { name: 'What to edit' });
    const labels = [...nav.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).toEqual(['Base', 'Highlight', 'SSS', 'Key', 'Sky', 'Bounce', 'Rim']);

    const sssBtn = button('SSS');
    const dot = sssBtn.querySelector('span')!;
    expect(get().materials[0].sssStrength).toBe(0);
    expect(dot.style.backgroundColor).toBe(css(get().materials[0].sssColor));

    click('SSS');
    expect(get().activeTarget).toBe('sss');
    expect(isPressed('SSS')).toBe(true);
  });
});

describe('controls', () => {
  it('take the current color for Base with the right button, and only there', () => {
    const { get } = mount();
    act(() => get().receiveCspColor(RED));
    const rightClick = (el: Element) => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      act(() => void el.dispatchEvent(event));
      return event.defaultPrevented;
    };
    expect(rightClick(button('Key'))).toBe(false);
    expect(get().materials[0].baseColor).not.toEqual(RED);
    expect(rightClick(button('Base').querySelector('span')!)).toBe(true);
    expect(get().materials[0].baseColor).toEqual(RED);
    expect(screen.getByText('Base set to the current color')).toBeTruthy();
  });

  it('cancel saving a preset with Escape', () => {
    const { get } = mount();
    click('Presets');
    click('Save');
    expect(isShown(screen.getByText('Choose a slot'))).toBe(true);
    expect(isShown(screen.getByText('Both'))).toBe(false);
    act(() => press(document.body, 'a'));
    expect(get().savingPreset).toBe(true);
    act(() => press(document.body, 'Escape'));
    expect(get().savingPreset).toBe(false);
    expect(button('Save').title).toBe('Save the current look to a slot');
  });

  it('import the chosen file and accept the same one again', () => {
    const { container } = mount();
    const load = vi.spyOn(Viewport3D.prototype, 'loadCustomFile').mockResolvedValue();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const open = vi.spyOn(input, 'click').mockImplementation(() => {});
    click('Import');
    expect(open).toHaveBeenCalledTimes(1);
    const file = new File(['x'], 'a.obj');
    const reset = vi.fn();
    Object.defineProperty(input, 'files', { value: [file] });
    Object.defineProperty(input, 'value', { set: reset, get: () => 'a.obj' });
    act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(load).toHaveBeenCalledExactlyOnceWith(file);
    expect(reset).toHaveBeenCalledExactlyOnceWith('');
  });

  it('offer the angle pad only where it helps, and say which model is on screen', () => {
    const { get } = mount();
    const angle = () => isShown(screen.getByText('Angle'));
    expect([angle(), isPressed('Sphere')]).toEqual([false, true]);
    click('Head');
    expect([angle(), isPressed('Head')]).toEqual([true, true]);
    click('Angle');
    paint();
    expect(isShown(document.querySelector('.angle-pad')!)).toBe(true);
    click('Sphere');
    act(() => get().customModelLoaded('a.obj'));
    expect([angle(), isPressed('Sphere'), isPressed('Import')]).toEqual([true, false, true]);
  });

  it('take window focus for a hex field only while it is edited, and keep what is typed', () => {
    const { get, bridge } = mount();
    const field = hexField();
    act(() => field.focus());
    expect(bridge.setWindowFocusable.mock.calls).toEqual([[true]]);
    field.value = '#c8141e';
    act(() => get().receiveCspColor({ r: 1, g: 2, b: 3 }));
    paint();
    expect(field.value).toBe('#c8141e');
    act(() => press(field, 'Enter'));
    expect(bridge.setWindowFocusable.mock.calls).toEqual([[true], [false]]);
    expect(get().currentColor).toEqual(RED);
    expect(bridge.pushColor).toHaveBeenCalledTimes(1);
  });

  it('toggles Value and Posterize view modes and shows step buttons only in Posterize', () => {
    const { get } = mount();
    const stepsGroup = () => screen.getByRole('group', { name: 'Posterize steps', hidden: true });
    expect([isPressed('Value'), isPressed('Posterize'), isShown(stepsGroup())]).toEqual([
      false, false, false,
    ]);

    click('Value');
    expect([isPressed('Value'), isPressed('Posterize'), isShown(stepsGroup())]).toEqual([
      true, false, false,
    ]);
    expect(get().viewMode).toBe('value');

    click('Posterize');
    expect([isPressed('Value'), isPressed('Posterize'), isShown(stepsGroup())]).toEqual([
      false, true, true,
    ]);
    expect(get().viewMode).toBe('posterize');
    expect(isPressed('4')).toBe(true);

    click('3');
    expect(get().posterizeSteps).toBe(3);
    expect([isPressed('3'), isPressed('4'), isPressed('5')]).toEqual([true, false, false]);

    click('5');
    expect(get().posterizeSteps).toBe(5);
    expect(isPressed('5')).toBe(true);

    click('Posterize');
    expect([isPressed('Value'), isPressed('Posterize'), isShown(stepsGroup())]).toEqual([
      false, false, false,
    ]);
    expect(get().viewMode).toBe('color');
  });
});

describe('light ramp', () => {
  it('renders 5 swatches between Stage and TargetTabs with label + hex metadata', () => {
    const { container } = mount();
    const rampGroup = screen.getByRole('group', { name: 'Light ramp' });
    const nav = screen.getByRole('navigation', { name: 'What to edit' });
    const stageEl = container.querySelector('.viewport-canvas')!.closest('section, div')!;
    expect(stageEl.compareDocumentPosition(rampGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rampGroup.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const swatches = within(rampGroup).getAllByRole('button');
    expect(swatches).toHaveLength(5);
    const expectedLabels = ['Highlight', 'Lit', 'Terminator', 'Core Shadow', 'Bounce'];
    swatches.forEach((btn, i) => {
      const label = expectedLabels[i];
      expect(btn.textContent).toBe('');
      expect(btn.title).toMatch(new RegExp(`^${label} — #[0-9A-F]{6}$`));
      expect(btn.getAttribute('aria-label')).toMatch(new RegExp(`^${label} #[0-9A-F]{6}$`));
      expect(btn.style.backgroundColor).toMatch(/^rgb\(/);
      expect(btn.getAttribute('aria-pressed')).toBe('false');
    });
  });

  it('picks the swatch color on click, marks it pressed, and syncs to CSP', () => {
    const { get, bridge } = mount();
    const rampGroup = screen.getByRole('group', { name: 'Light ramp' });
    const swatches = within(rampGroup).getAllByRole('button');

    act(() => swatches[2].click());
    expect(swatches[2].getAttribute('aria-pressed')).toBe('true');
    expect(swatches[0].getAttribute('aria-pressed')).toBe('false');
    expect(get().activeTarget).toBe('direct');
    expect(get().activeRampIndex).toBe(2);
    expect(bridge.pushColor).toHaveBeenCalledTimes(1);
    expect(swatches[2].style.backgroundColor).toBe(css(get().currentColor));

    click('Base');
    expect(swatches[2].getAttribute('aria-pressed')).toBe('false');
  });

  it('moves focus between swatches with ArrowLeft and ArrowRight', () => {
    mount();
    const rampGroup = screen.getByRole('group', { name: 'Light ramp' });
    const swatches = within(rampGroup).getAllByRole('button');

    act(() => swatches[0].focus());
    expect(document.activeElement).toBe(swatches[0]);

    act(() => press(swatches[0], 'ArrowRight'));
    expect(document.activeElement).toBe(swatches[1]);

    act(() => press(swatches[1], 'ArrowLeft'));
    expect(document.activeElement).toBe(swatches[0]);

    act(() => press(swatches[0], 'ArrowLeft'));
    expect(document.activeElement).toBe(swatches[4]);

    act(() => press(swatches[4], 'ArrowRight'));
    expect(document.activeElement).toBe(swatches[0]);
  });
});
