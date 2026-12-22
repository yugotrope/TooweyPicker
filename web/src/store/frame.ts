type FrameCallback = () => void;

export interface FrameScheduler {
  /** Runs `cb` in the next frame. Repeated requests before then run it once. */
  request: (cb: FrameCallback) => void;
  cancel: (cb: FrameCallback) => void;
  /** Runs everything pending now instead of in the next frame. */
  flush: () => void;
}

/** One animation frame for all callbacks, and none while nothing is pending. */
export function createFrameScheduler(
  raf: (cb: () => void) => number,
  caf: (handle: number) => void
): FrameScheduler {
  const pending = new Set<FrameCallback>();
  let handle: number | null = null;

  const schedule = () => {
    if (handle === null) handle = raf(run);
  };
  const unschedule = () => {
    if (handle !== null) caf(handle);
    handle = null;
  };
  const run = () => {
    handle = null;
    try {
      // A snapshot, so a callback that requests itself waits for the next frame.
      for (const cb of [...pending]) {
        if (pending.delete(cb)) cb();
      }
    } finally {
      // Something is left only if it was requested meanwhile, or if a callback threw.
      if (pending.size > 0) schedule();
      else unschedule();
    }
  };

  return {
    request(cb) {
      pending.add(cb);
      schedule();
    },
    cancel(cb) {
      if (pending.delete(cb) && pending.size === 0) unschedule();
    },
    flush() {
      unschedule();
      run();
    },
  };
}

/** The window's shared scheduler. */
export const frame = createFrameScheduler(
  (cb) => window.requestAnimationFrame(cb),
  (handle) => window.cancelAnimationFrame(handle)
);
