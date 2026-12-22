import type { AppSettings } from './cspBridge';

interface SettingsStoreCallbacks {
  save: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  onChange: (settings: AppSettings) => void;
  onSaveError: (err: unknown) => void;
}

/**
 * Last saved settings with unsaved edits layered on top, so the UI responds immediately and a
 * failed save rolls back only its own edit.
 */
export class SettingsStore {
  private pending: Partial<AppSettings>[] = [];

  constructor(
    private saved: AppSettings,
    private callbacks: SettingsStoreCallbacks
  ) {}

  get current(): AppSettings {
    return Object.assign({}, this.saved, ...this.pending);
  }

  receive(next: AppSettings): void {
    this.saved = next;
    this.callbacks.onChange(this.current);
  }

  async persist(patch: Partial<AppSettings>): Promise<void> {
    this.pending.push(patch);
    this.callbacks.onChange(this.current);
    try {
      const result = await this.callbacks.save(patch);
      // Only this patch's fields: a change event for another field may have arrived first.
      const keys = Object.keys(patch) as (keyof AppSettings)[];
      this.saved = Object.assign(
        {},
        this.saved,
        Object.fromEntries(keys.map((k) => [k, result[k]]))
      );
    } catch (err) {
      this.callbacks.onSaveError(err);
    } finally {
      this.pending = this.pending.filter((p) => p !== patch);
      this.callbacks.onChange(this.current);
    }
  }
}
