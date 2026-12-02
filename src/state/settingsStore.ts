import { create } from 'zustand';
import { detectLanguage, translate, type Language, type StringKey } from '../i18n';
import { localSettingsStorage, type SettingsStorage } from '../storage/settingsStorage';
import {
  clampHoldDelay,
  parseSettings,
  serializeSettings,
  type PersistedSettings,
} from './settingsFormat';

interface SettingsState extends PersistedSettings {
  /** Effective UI language (stored choice, else the browser's). */
  uiLanguage: Language;
  setLanguage: (language: Language) => void;
  setGridVisible: (on: boolean) => void;
  toggleGrid: () => void;
  setHoldToStraighten: (on: boolean) => void;
  setHoldDelayMs: (ms: number) => void;
}

const browserLanguage = () =>
  detectLanguage(typeof navigator === 'undefined' ? [] : navigator.languages);

/** Creates a settings store backed by `storage` (exported for tests). */
export function createSettingsStore(storage: SettingsStorage) {
  const loaded = parseSettings(storage.load());
  const store = create<SettingsState>((set) => ({
    ...loaded.settings,
    uiLanguage: loaded.settings.language ?? browserLanguage(),
    setLanguage: (language) => set({ language, uiLanguage: language }),
    setGridVisible: (gridVisible) => set({ gridVisible }),
    toggleGrid: () => set((s) => ({ gridVisible: !s.gridVisible })),
    setHoldToStraighten: (holdToStraighten) => set({ holdToStraighten }),
    setHoldDelayMs: (ms) => set({ holdDelayMs: clampHoldDelay(ms) }),
  }));
  if (loaded.writable) {
    store.subscribe((s, prev) => {
      if (
        s.language !== prev.language ||
        s.gridVisible !== prev.gridVisible ||
        s.holdToStraighten !== prev.holdToStraighten ||
        s.holdDelayMs !== prev.holdDelayMs
      ) {
        storage.save(serializeSettings(s));
      }
    });
  }
  return store;
}

export const useSettings = createSettingsStore(localSettingsStorage);

/** React hook returning a translate function for the current UI language. */
export function useT(): (key: StringKey, params?: Record<string, string | number>) => string {
  const language = useSettings((s) => s.uiLanguage);
  return (key, params) => translate(language, key, params);
}
