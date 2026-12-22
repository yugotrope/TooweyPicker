import { describe, expect, it } from 'vitest';
import { type AppSettings, DEFAULT_SETTINGS } from '../cspBridge';
import { SettingsStore } from '../settingsStore';

function setup() {
  const saves: { resolve: (s: AppSettings) => void; reject: (e: Error) => void }[] = [];
  const views: AppSettings[] = [];
  const errors: unknown[] = [];
  const store = new SettingsStore(DEFAULT_SETTINGS, {
    save: () => new Promise((resolve, reject) => saves.push({ resolve, reject })),
    onChange: (s) => views.push(s),
    onSaveError: (e) => errors.push(e),
  });
  return { store, saves, views, errors };
}

describe('SettingsStore', () => {
  it('shows an edit at once and rolls it back when saving fails', async () => {
    const { store, saves, views, errors } = setup();
    const done = store.persist({ theme: 'light' });
    expect(views.at(-1)?.theme).toBe('light');
    saves[0].reject(new Error('disk full'));
    await done;
    expect(errors).toHaveLength(1);
    expect(views.at(-1)).toEqual(DEFAULT_SETTINGS);
  });

  it('rolls back only the failed edit', async () => {
    const { store, saves } = setup();
    const a = store.persist({ theme: 'light' });
    const b = store.persist({ popupSize: 'large' });
    saves[0].reject(new Error('locked'));
    await a;
    saves[1].resolve({ ...DEFAULT_SETTINGS, popupSize: 'large' });
    await b;
    expect(store.current).toEqual({ ...DEFAULT_SETTINGS, popupSize: 'large' });
  });

  it('keeps a pending edit visible and accepts changes from other windows', async () => {
    const { store, saves } = setup();
    const done = store.persist({ theme: 'light' });
    store.receive({ ...DEFAULT_SETTINGS, liveSync: false });
    expect(store.current).toMatchObject({ theme: 'light', liveSync: false });
    // The reply was produced before the liveSync change and must not undo it.
    saves[0].resolve({ ...DEFAULT_SETTINGS, theme: 'light' });
    await done;
    expect(store.current).toMatchObject({ theme: 'light', liveSync: false });
  });
});
