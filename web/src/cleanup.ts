/**
 * Everything a window must release when it goes away. Listeners start asynchronously, so one that
 * is ready only after that is released at once.
 */
export function createCleanup() {
  const releases: (() => void)[] = [];
  let done = false;
  return {
    add(release: () => void): void {
      if (done) release();
      else releases.push(release);
    },
    run(): void {
      done = true;
      while (releases.length > 0) releases.pop()?.();
    },
  };
}
