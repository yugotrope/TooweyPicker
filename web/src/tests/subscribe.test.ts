import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeThenFetch } from '../subscribe';

describe('subscribeThenFetch', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('subscribes before fetching and applies the fetched value', async () => {
    const log: string[] = [];
    const unlisten = await subscribeThenFetch({
      label: 'test',
      subscribe: async () => {
        log.push('subscribe');
        return 'unlisten';
      },
      fetch: async () => {
        log.push('fetch');
        return 'initial';
      },
      apply: (v: string) => log.push(v),
    });
    expect(log).toEqual(['subscribe', 'fetch', 'initial']);
    expect(unlisten).toBe('unlisten');
  });

  it('ignores a fetched value that arrives after an event', async () => {
    const applied: string[] = [];
    let emit: (v: string) => void = () => {};
    await subscribeThenFetch({
      label: 'test',
      subscribe: async (cb: (v: string) => void) => {
        emit = cb;
      },
      fetch: async () => {
        emit('event');
        return 'stale';
      },
      apply: (v) => applied.push(v),
    });
    expect(applied).toEqual(['event']);
  });

  it('survives either side failing', async () => {
    const applied: string[] = [];
    const fail = () => Promise.reject(new Error('ipc'));
    await expect(
      subscribeThenFetch({
        label: 'test',
        subscribe: fail,
        fetch: async () => 'initial',
        apply: (v: string) => applied.push(v),
      })
    ).resolves.toBeNull();
    await expect(
      subscribeThenFetch({
        label: 'test',
        subscribe: async () => 'unlisten',
        fetch: fail,
        apply: (v: string) => applied.push(v),
      })
    ).resolves.toBe('unlisten');
    expect(applied).toEqual(['initial']);
  });
});
