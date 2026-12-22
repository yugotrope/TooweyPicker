import { type Mock, vi } from 'vitest';

interface Widget {
  dispose: () => void;
}
type WidgetClass = new (...args: never[]) => Widget;

/** Every widget made by a class that went through `tracked`, by class name. */
export const created = new Map<string, Widget[]>();

/** The module with one widget class replaced by itself, except that it lists what it creates. */
export function tracked<M extends object>(module: M, name: keyof M & string): M {
  const Original = module[name] as WidgetClass;
  class Tracked extends Original {
    constructor(...args: never[]) {
      super(...args);
      vi.spyOn(this as Widget, 'dispose');
      created.set(name, [...(created.get(name) ?? []), this]);
    }
  }
  return { ...module, [name]: Tracked };
}

/** How often each widget of a class was disposed, in the order they were created. */
export function disposals(name: string): number[] {
  return (created.get(name) ?? []).map((w) => (w.dispose as Mock).mock.calls.length);
}
