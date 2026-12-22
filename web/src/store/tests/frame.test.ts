import { describe, expect, it, vi } from 'vitest';
import { createFrameScheduler } from '../frame';
import { fakeFrames } from './fakes';

describe('frame scheduler', () => {
  it('asks for one frame however many callbacks and requests there are', () => {
    const { raf, caf, pending, tick } = fakeFrames();
    const frame = createFrameScheduler(raf, caf);
    const a = vi.fn();
    const b = vi.fn();
    expect(raf).not.toHaveBeenCalled();
    frame.request(a);
    frame.request(b);
    frame.request(a);
    expect(raf).toHaveBeenCalledTimes(1);
    tick();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);
    expect(raf).toHaveBeenCalledTimes(1);
  });

  it('flushes now and leaves no frame behind', () => {
    const { raf, caf, pending, tick } = fakeFrames();
    const frame = createFrameScheduler(raf, caf);
    const a = vi.fn();
    frame.request(a);
    frame.flush();
    expect(a).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);
    tick();
    frame.flush();
    expect(a).toHaveBeenCalledTimes(1);
  });

  it('drops the frame once its last callback is canceled', () => {
    const { raf, caf, pending, tick } = fakeFrames();
    const frame = createFrameScheduler(raf, caf);
    const a = vi.fn();
    const b = vi.fn();
    frame.request(a);
    frame.request(b);
    frame.cancel(a);
    expect(pending()).toBe(1);
    frame.cancel(b);
    expect(pending()).toBe(0);
    tick();
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });

  it('runs a callback that requests itself in the next frame, not in the same one', () => {
    const { raf, caf, pending, tick } = fakeFrames();
    const frame = createFrameScheduler(raf, caf);
    const again = vi.fn(() => {
      if (again.mock.calls.length === 1) frame.request(again);
    });
    frame.request(again);
    tick();
    expect(again).toHaveBeenCalledTimes(1);
    tick();
    expect(again).toHaveBeenCalledTimes(2);
    expect(pending()).toBe(0);
  });

  it('still runs the other callbacks after one throws', () => {
    const { raf, caf, pending, tick } = fakeFrames();
    const frame = createFrameScheduler(raf, caf);
    const other = vi.fn();
    frame.request(() => {
      throw new Error('paint failed');
    });
    frame.request(other);
    expect(tick).toThrow('paint failed');
    tick();
    expect(other).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);
  });
});
