import { create } from 'zustand';
import { detectLanguage, translate, type Language, type StringKey } from '../i18n';

interface SettingsState {
  language: Language;
  setLanguage: (language: Language) => void;
}

export const useSettings = create<SettingsState>((set) => ({
  language: detectLanguage(typeof navigator === 'undefined' ? [] : navigator.languages),
  setLanguage: (language) => set({ language }),
}));

/** React hook returning a translate function for the current UI language. */
export function useT(): (key: StringKey, params?: Record<string, string | number>) => string {
  const language = useSettings((s) => s.language);
  return (key, params) => translate(language, key, params);
}
