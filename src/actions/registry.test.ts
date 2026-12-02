import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { tr } from '../i18n/tr';
import { ACTIONS } from './registry';
import { canonicalCombos, RESERVED_COMBOS } from './shortcut';

describe('action registry', () => {
  it('has unique ids, a handler and tr/en labels for every action', () => {
    const ids = ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ACTIONS) {
      expect(typeof a.run, a.id).toBe('function');
      expect(en[a.label], a.id).toBeTruthy();
      expect(tr[a.label], a.id).toBeTruthy();
    }
  });

  it('has no duplicate shortcuts', () => {
    const seen = new Map<string, string>();
    for (const a of ACTIONS) {
      for (const sc of a.shortcuts) {
        for (const combo of canonicalCombos(sc)) {
          expect(seen.get(combo), `${combo}: ${a.id}`).toBeUndefined();
          seen.set(combo, a.id);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(30);
  });

  it('never uses combos the browser reserves', () => {
    for (const a of ACTIONS) {
      for (const sc of a.shortcuts) {
        for (const combo of canonicalCombos(sc)) expect(RESERVED_COMBOS, a.id).not.toContain(combo);
      }
    }
  });
});
