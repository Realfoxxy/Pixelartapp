import { en, type StringKey } from './en';
import { tr } from './tr';

export type Language = 'en' | 'tr';
export type { StringKey };

const tables: Record<Language, Record<StringKey, string>> = { en, tr };

export const LANGUAGES: readonly Language[] = ['en', 'tr'];

export function detectLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0];
    if (base === 'tr' || base === 'en') return base;
  }
  return 'en';
}

/** Translate a key. `{name}` placeholders are replaced from `params` (plain text, never HTML). */
export function translate(
  lang: Language,
  key: StringKey,
  params?: Record<string, string | number>,
): string {
  let s = tables[lang][key];
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
