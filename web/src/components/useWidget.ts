import { type RefObject, useEffectEvent, useLayoutEffect, useRef } from 'react';

/**
 * Keeps a class widget on `host` for as long as the component is mounted. Call it before the
 * `useBindFrame` that paints the widget: effects run in order, and binding paints at once.
 */
export function useWidget<T extends { dispose: () => void }, H extends HTMLElement>(
  host: RefObject<H | null>,
  create: (host: H) => T
): RefObject<T | null> {
  const widget = useRef<T>(null);
  const onMount = useEffectEvent(create);
  useLayoutEffect(() => {
    const created = onMount(host.current!);
    widget.current = created;
    return () => {
      widget.current = null;
      created.dispose();
    };
  }, [host]);
  return widget;
}
