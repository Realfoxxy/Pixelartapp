/** Where the settings file lives. UI and state code use this interface, never the storage API. */
export interface SettingsStorage {
  load(): string | null;
  save(text: string): void;
}

const KEY = 'pixelpad.settings';

/**
 * localStorage: synchronous, so settings apply before the first render (no flash of defaults).
 * Unavailable or full storage (private mode, blocked site data) silently keeps defaults.
 */
export const localSettingsStorage: SettingsStorage = {
  load() {
    try {
      return globalThis.localStorage?.getItem(KEY) ?? null;
    } catch {
      return null;
    }
  },
  save(text) {
    try {
      globalThis.localStorage?.setItem(KEY, text);
    } catch {
      // Storage blocked or full: the setting still applies for this session.
    }
  },
};
