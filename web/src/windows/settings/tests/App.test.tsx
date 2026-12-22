// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AppSettings, DEFAULT_SETTINGS } from '../../../cspBridge';
import type { SettingsPage } from '../../../store/settingsWindowStore';
import { setupSettings } from '../../../store/tests/fakes';
import { stubCanvas2d } from '../../../tests/dom';
import { App } from '../App';

const HOTKEY_EVENTS = ['mousedown', 'mouseup', 'auxclick', 'contextmenu', 'keydown'];
const FOLLOW_UPS = ['auxclick', 'contextmenu', 'mouseup'];

/** The types of the window listeners that are attached now. React puts its own on the root. */
let listening: () => string[];
beforeEach(() => {
  stubCanvas2d();
  vi.useFakeTimers();
  const add = vi.spyOn(window, 'addEventListener');
  listening = () =>
    add.mock.calls
      .filter(([type, , options]) =>
        HOTKEY_EVENTS.includes(type) && !(options as AddEventListenerOptions).signal?.aborted
      )
      .map(([type]) => type)
      .sort();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount(page: SettingsPage = 'picker') {
  const settings = setupSettings();
  settings.get().openPage(page);
  const ui = (
    <StrictMode>
      <App store={settings.store} />
    </StrictMode>
  );
  return { ...settings, saves: () => settings.bridge.patchSettings.mock.calls.flat(), ...render(ui) };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const toggle = (name: string) => screen.getByRole('switch', { name });
const summon = () => button(/^Shortcut to open the picker/);
const base = () => button(/^Shortcut to set Base/);
const toast = () => screen.getByRole('alert', { hidden: true });
const click = (el: HTMLElement) => act(() => el.click());
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function mouse(el: Element, type: string, buttonIndex = 0): MouseEvent {
  const event = new MouseEvent(type, { button: buttonIndex, bubbles: true, cancelable: true });
  act(() => void el.dispatchEvent(event));
  return event;
}
function key(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    code, key: code, bubbles: true, cancelable: true, ...init,
  });
  act(() => void (document.activeElement ?? document.body).dispatchEvent(event));
  return event;
}
/** What the browser sends for one press of the left button. */
function press(el: HTMLElement): MouseEvent[] {
  return [mouse(el, 'mousedown'), mouse(el, 'mouseup'), mouse(el, 'click')];
}

describe('controls', () => {
  it.each<[SettingsPage, string, Partial<AppSettings>]>([
    ['window', 'Hide when Clip Studio Paint is not in front', { autoHideWithCsp: true }],
    ['window', 'Send colors while dragging', { liveSync: false }],
    ['picker', 'Dynamic Color Picker', { dynamicPopupEnabled: false }],
    ['picker', 'Keep color strong at the ends', { chromaticLumaSlider: false }],
    ['picker', 'Alt + click', { triggerAltClick: false }],
    ['picker', 'Right-click or pen button', { triggerRightClick: false }],
    ['picker', 'Eyedropper tool (I)', { triggerEyedropperTool: true }],
  ])('%s: the switch "%s" saves only its field', async (page, name, patch) => {
    const { saves } = mount(page);
    const [value] = Object.values(patch);
    expect(toggle(name).getAttribute('aria-checked')).toBe(String(!value));
    click(toggle(name));
    expect(toggle(name).getAttribute('aria-checked')).toBe(String(value));
    await wait(0);
    click(toggle(name));
    const [field] = Object.keys(patch);
    expect(saves()).toEqual([patch, { [field]: !value }]);
  });

  it.each<[SettingsPage, string, string, Partial<AppSettings>]>([
    ['window', 'Theme', 'Light', { theme: 'light' }],
    ['picker', 'Opens with', 'Luma Palette', { defaultPickerMode: 'luma' }],
    ['picker', 'Wheel shape', 'Square', { wheelShape: 'square' }],
    ['picker', 'Luma Palette', 'Full', { lumaMode: 'full' }],
    ['picker', 'Size', 'Large', { popupSize: 'large' }],
    ['picker', 'Where the picker opens, around the cursor', 'Bottom left', { launchPosition: 'bottomLeft' }],
  ])('%s: "%s" saves only its field', (page, group, name, patch) => {
    const { saves } = mount(page);
    const buttons = within(screen.getByRole('group', { name: group }));
    const pressed = () => buttons.getAllByRole('button', { pressed: true });
    expect(pressed()).toHaveLength(1);
    const choice = buttons.getByRole('button', { name });
    expect(pressed()).not.toContain(choice);
    click(choice);
    expect(pressed()).toEqual([choice]);
    expect(saves()).toEqual([patch]);
  });

  it('rolls back a failed save, says so, and keeps a later edit', async () => {
    const { bridge } = mount('window');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(toast().className).toBe('toast');
    bridge.patchSettings.mockRejectedValueOnce(new Error('disk full'));
    click(toggle('Send colors while dragging'));
    click(button('Light'));
    expect(toggle('Send colors while dragging').getAttribute('aria-checked')).toBe('false');
    await wait(0);
    expect(toggle('Send colors while dragging').getAttribute('aria-checked')).toBe('true');
    expect(button('Light').getAttribute('aria-pressed')).toBe('true');
    expect(toast().textContent).toBe('Could not save settings: Error: disk full');
    expect(toast().className).toBe('toast show');

    // The same error again starts the time over.
    await wait(3000);
    const announced = toast().firstChild;
    bridge.patchSettings.mockRejectedValueOnce(new Error('disk full'));
    click(button('Dark'));
    await wait(3000);
    expect(toast().className).toBe('toast show');
    expect(toast().firstChild).not.toBe(announced);
    await wait(1000);
    expect(toast().className).toBe('toast');
  });

  it('turns off the picker options but not the switch and the Base shortcut', () => {
    mount();
    click(toggle('Dynamic Color Picker'));
    const inert = document.querySelectorAll('[inert]');
    expect(inert).toHaveLength(1);
    expect(inert[0].contains(summon())).toBe(true);
    expect(inert[0].contains(base())).toBe(false);
    expect(inert[0].contains(toggle('Dynamic Color Picker'))).toBe(false);
    click(toggle('Dynamic Color Picker'));
    expect(document.querySelector('[inert]')).toBeNull();
  });
});

describe('pages', () => {
  it('shows one page, keeps typed text and scrolls to the top every time', () => {
    const { get, container } = mount();
    const main = screen.getByRole('main');
    const shown = () => screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent);
    expect(shown()).toEqual(['Dynamic Color Picker']);
    main.scrollTop = 200;
    click(button('Dynamic Color Picker'));
    expect(main.scrollTop).toBe(0);

    click(button('Connection'));
    expect(shown()).toEqual(['Connection']);
    expect(button('Connection').getAttribute('aria-pressed')).toBe('true');
    expect(button('Window').getAttribute('aria-pressed')).toBe('false');
    const url = screen.getByLabelText<HTMLInputElement>('Companion Mode address');
    url.value = 'https://companion.clip-studio.com/rc/en?s=half';
    act(() => get().receiveSettings({ ...DEFAULT_SETTINGS, theme: 'light' }));
    act(() => get().receiveCspStatus({ state: 'scanning' }));
    click(button('Window'));
    act(() => get().openPage('connection'));
    expect(screen.getByLabelText('Companion Mode address')).toBe(url);
    expect(url.value).toBe('https://companion.clip-studio.com/rc/en?s=half');
    expect(container.querySelectorAll('section')).toHaveLength(3);
  });

  it('shows the connection state and connects to the typed address', () => {
    const { get, bridge } = mount('connection');
    const dot = document.querySelector<HTMLElement>('.csp-dot')!;
    expect(screen.getByRole('status').textContent).toBe('');
    act(() => get().receiveCspStatus({ state: 'connected', host: '192.168.1.5', port: 5500 }));
    expect(dot.dataset.state).toBe('connected');
    expect(screen.getByRole('status').textContent).toBe('Connected');
    screen.getByText('192.168.1.5, port 5500');

    click(button('Connect'));
    expect(bridge.connectUrl).not.toHaveBeenCalled();
    screen.getByLabelText<HTMLInputElement>('Companion Mode address').value = ' https://x ';
    click(button('Connect'));
    expect(bridge.connectUrl.mock.calls).toEqual([['https://x']]);
  });
});

describe('hotkey recording', () => {
  it('records keys for the button that was pressed', () => {
    const { saves } = mount();
    press(summon());
    expect(summon().textContent).toBe('Press keys');
    expect(summon().getAttribute('aria-pressed')).toBe('true');
    expect(summon().getAttribute('aria-label')).toBe('Shortcut to open the picker: Press keys');
    expect(base().getAttribute('aria-pressed')).toBe('false');

    // A modifier alone is not a hotkey yet, and no key does its usual job meanwhile.
    expect(key('AltLeft', { altKey: true }).defaultPrevented).toBe(true);
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(saves()).toEqual([]);
    expect(key('KeyK', { altKey: true, ctrlKey: true }).defaultPrevented).toBe(true);
    const recorded = { vk: 0x4b, alt: true, ctrl: true, shift: false, label: 'Ctrl+Alt+K' };
    expect(saves()).toEqual([{ summonHotkey: recorded }]);
    expect(summon().textContent).toBe('Ctrl+Alt+K');
    expect(summon().getAttribute('aria-pressed')).toBe('false');

    expect(key('KeyL').defaultPrevented).toBe(false);
    expect(saves()).toHaveLength(1);
  });

  it('starts from the keyboard, cancels with Escape and clears with Backspace or Delete', () => {
    const { saves } = mount();
    click(base());
    key('Escape');
    expect(base().textContent).toBe('Alt+B');
    expect(saves()).toEqual([]);
    for (const name of ['Backspace', 'Delete']) {
      click(base());
      key(name);
      expect(base().textContent).toBe('Off');
      expect(base().getAttribute('aria-label')).toBe('Shortcut to set Base: Off');
    }
    const off = { vk: 0, alt: false, ctrl: false, shift: false, label: 'Disabled' };
    expect(saves()).toEqual([{ baseColorHotkey: off }, { baseColorHotkey: off }]);
  });

  it('ignores the recorded key until it is released, or its repeats would press the button', () => {
    const { saves } = mount();
    click(summon());
    act(() => summon().focus());
    key('Space');
    expect(key('Space', { repeat: true }).defaultPrevented).toBe(true);
    expect(key('KeyA', { repeat: true }).defaultPrevented).toBe(false);
    act(() => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })));
    expect(key('Space').defaultPrevented).toBe(false);
    expect(key('Space', { repeat: true }).defaultPrevented).toBe(false);
    expect(listening()).toEqual([]);
    expect(saves()).toMatchObject([{ summonHotkey: { label: 'Space' } }]);
  });

  it('records a mouse button and holds back what follows the press', async () => {
    const { saves } = mount();
    press(summon());
    const switchBelow = toggle('Alt + click');
    const seen = vi.fn();
    for (const type of FOLLOW_UPS) switchBelow.addEventListener(type, seen);
    expect(mouse(switchBelow, 'mousedown', 2).defaultPrevented).toBe(true);
    const recorded = { vk: 0x02, alt: false, ctrl: false, shift: false, label: 'Right Click' };
    expect(saves()).toEqual([{ summonHotkey: recorded }]);
    for (const type of FOLLOW_UPS) expect(mouse(switchBelow, type, 2).defaultPrevented).toBe(true);
    // A left press on a recorder this soon belongs to the same gesture.
    press(summon());
    expect(summon().textContent).toBe('Right Click');

    await wait(249);
    expect(mouse(switchBelow, 'contextmenu', 2).defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    await wait(1);
    expect(mouse(switchBelow, 'contextmenu', 2).defaultPrevented).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    press(summon());
    expect(summon().textContent).toBe('Press keys');
  });

  it.each([
    ['the same shortcut', summon],
    ['the other shortcut', base],
  ])('a press on %s cancels without starting again', async (_name, target) => {
    const { saves } = mount();
    press(summon());
    const [down, up] = press(target());
    expect([down.defaultPrevented, up.defaultPrevented]).toEqual([true, true]);
    expect([summon().textContent, base().textContent]).toEqual(['Alt+C', 'Alt+B']);
    await wait(250);
    press(target());
    expect(target().textContent).toBe('Press keys');
    expect(saves()).toEqual([]);
  });

  it('holds back the release of a long press', async () => {
    const { saves } = mount();
    press(summon());
    mouse(summon(), 'mousedown');
    await wait(3000);
    expect(mouse(summon(), 'mouseup').defaultPrevented).toBe(true);
    mouse(summon(), 'click');
    expect(summon().textContent).toBe('Alt+C');
    await wait(250);

    press(summon());
    mouse(document.body, 'mousedown', 2);
    await wait(3000);
    for (const type of ['mouseup', 'auxclick', 'contextmenu']) {
      expect(mouse(document.body, type, 2).defaultPrevented, type).toBe(true);
    }
    expect(saves()).toHaveLength(1);
    await wait(250);
    expect(listening()).toEqual([]);
  });

  it('stops waiting for the release when the window loses focus', () => {
    mount();
    press(summon());
    mouse(document.body, 'mousedown', 2);
    act(() => void window.dispatchEvent(new Event('blur')));
    expect(listening()).toEqual([]);
  });

  it('a press elsewhere cancels and still works', () => {
    const { saves } = mount();
    press(summon());
    const [down] = press(toggle('Alt + click'));
    expect(down.defaultPrevented).toBe(false);
    expect(summon().textContent).toBe('Alt+C');
    expect(saves()).toEqual([{ triggerAltClick: false }]);
    press(base());
    press(button('Window'));
    press(button('Dynamic Color Picker'));
    expect(base().textContent).toBe('Alt+B');
  });

  it('goes on when another window opens a page, changes a setting or takes the focus', () => {
    const { get, saves } = mount();
    press(summon());
    act(() => get().openPage('connection'));
    act(() => get().receiveSettings({ ...DEFAULT_SETTINGS, theme: 'light' }));
    act(() => void window.dispatchEvent(new Event('blur')));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(get().recording).toBe('summonHotkey');
    key('F5');
    expect(saves()).toMatchObject([{ summonHotkey: { label: 'F5' } }]);
  });

  it('listens once, and only while it has to', async () => {
    const { unmount } = mount();
    expect(listening()).toEqual([]);
    click(summon());
    expect(listening()).toEqual([...HOTKEY_EVENTS].sort());
    key('Escape');
    expect(listening()).toEqual([]);

    click(summon());
    mouse(document.body, 'mousedown', 1);
    expect(listening()).toEqual(FOLLOW_UPS);
    mouse(document.body, 'mouseup', 1);
    await wait(250);
    expect(listening()).toEqual([]);

    click(summon());
    unmount();
    expect(listening()).toEqual([]);
  });

  it('releases the held-back events when the window goes away', () => {
    const { unmount } = mount();
    press(summon());
    mouse(document.body, 'mousedown', 1);
    expect(listening()).toEqual(FOLLOW_UPS);
    unmount();
    expect(listening()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
