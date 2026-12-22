import { type Mock, expect, vi } from 'vitest';

/** happy-dom has no canvas. Every context method works and does nothing. */
export function stubCanvas2d(): void {
  const imageData = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  });
  const known: Record<string, unknown> = {
    createImageData: imageData,
    getImageData: (_x: number, _y: number, w: number, h: number) => imageData(w, h),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const context = new Proxy(known, { get: (target, key: string) => target[key] ?? (() => {}) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
}

export function pointer(el: Element, type: string, init: PointerEventInit = {}): void {
  el.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, ...init })
  );
}

export function press(el: Element, key: string): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** A full drag; without layout every element has an empty box, so the positions do not matter. */
export function drag(el: Element): void {
  pointer(el, 'pointerdown');
  pointer(el, 'pointermove', { clientX: 5, clientY: 5 });
  pointer(el, 'pointerup', { clientX: 5, clientY: 5 });
}

/** Runs `create` and checks that every listener it adds anywhere hangs on an abort signal. */
export function expectOnlySignalListeners<T>(create: () => T): T {
  // happy-dom's elements do not inherit from the global `EventTarget`.
  let owner: object = document.body;
  while (!Object.hasOwn(owner, 'addEventListener')) owner = Object.getPrototypeOf(owner);
  const listen = vi.spyOn(owner as EventTarget, 'addEventListener');
  const created = create();
  const added = listen.mock.calls.filter(([type]) => type !== 'abort');
  listen.mockRestore();
  expect(added.length).toBeGreaterThan(0);
  for (const [type, , options] of added) expect(options, type).toHaveProperty('signal');
  return created;
}

interface TeardownCase {
  create: (host: HTMLElement) => { dispose: () => void };
  /** The elements `act` sends events to, looked up while the widget is mounted. */
  targets: (host: HTMLElement) => Element[];
  act: (targets: Element[]) => void;
  /** Every callback of the widget. */
  called: Mock;
}

/** Create, dispose and create again on hosts with and without attributes of their own. */
export function expectRemovable({ create, targets, act, called }: TeardownCase): void {
  for (const attrs of ['', 'class="relative mine" role="group" title="Host"']) {
    document.body.innerHTML = `<div ${attrs}></div>`;
    const host = document.body.firstElementChild as HTMLElement;
    const before = host.outerHTML;

    const first = expectOnlySignalListeners(() => create(host));
    const mounted = host.outerHTML;
    expect(mounted).not.toBe(before);

    const old = targets(host);
    act(old);
    const calls = called.mock.calls.length;
    expect(calls).toBeGreaterThan(0);

    first.dispose();
    expect(host.outerHTML).toBe(before);
    act(old);
    expect(called).toHaveBeenCalledTimes(calls);

    called.mockClear();
    const second = create(host);
    first.dispose();
    expect(host.outerHTML).toBe(mounted);
    act(targets(host));
    expect(called).toHaveBeenCalledTimes(calls);

    second.dispose();
    expect(host.outerHTML).toBe(before);
    called.mockClear();
  }
}
