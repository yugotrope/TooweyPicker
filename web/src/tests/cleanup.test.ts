import { expect, it, vi } from 'vitest';
import { createCleanup } from '../cleanup';

it('releases everything once, and at once what arrives later', () => {
  const cleanup = createCleanup();
  const early = vi.fn();
  const late = vi.fn();
  cleanup.add(early);
  expect(early).not.toHaveBeenCalled();
  cleanup.run();
  cleanup.run();
  expect(early).toHaveBeenCalledTimes(1);
  cleanup.add(late);
  expect(late).toHaveBeenCalledTimes(1);
});
