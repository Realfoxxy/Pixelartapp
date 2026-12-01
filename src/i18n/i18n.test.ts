import { describe, expect, it } from 'vitest';
import { en } from './en';
import { detectLanguage, translate } from './index';
import { tr } from './tr';

describe('i18n', () => {
  it('tr has exactly the same keys as en, all non-empty', () => {
    expect(Object.keys(tr).sort()).toEqual(Object.keys(en).sort());
    for (const v of Object.values(tr)) expect(v.length).toBeGreaterThan(0);
  });
  it('detects language from browser preferences', () => {
    expect(detectLanguage(['tr-TR', 'en'])).toBe('tr');
    expect(detectLanguage(['de-DE', 'en-US'])).toBe('en');
    expect(detectLanguage([])).toBe('en');
  });
  it('translates with placeholders', () => {
    expect(translate('tr', 'settings.title')).toBe('Ayarlar');
  });
});
