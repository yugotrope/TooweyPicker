interface LiveSource<T, U> {
  label: string;
  subscribe: (cb: (value: T) => void) => Promise<U>;
  fetch: () => Promise<T>;
  apply: (value: T) => void;
}

/**
 * Subscribes before fetching the initial value so no change in between is missed, and drops the
 * fetched value if an event has already delivered a newer one. Failures are logged, not thrown.
 */
export async function subscribeThenFetch<T, U>({
  label,
  subscribe,
  fetch,
  apply,
}: LiveSource<T, U>): Promise<U | null> {
  let eventReceived = false;
  let unlisten: U | null = null;
  try {
    unlisten = await subscribe((value) => {
      eventReceived = true;
      apply(value);
    });
  } catch (err) {
    console.warn(`Could not subscribe to ${label}:`, err);
  }
  try {
    const initial = await fetch();
    if (!eventReceived) apply(initial);
  } catch (err) {
    console.warn(`Could not load ${label}:`, err);
  }
  return unlisten;
}
