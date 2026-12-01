import { describe, expect, it } from 'vitest';
import { isValidSpriteSize, parseDimension } from './limits';

describe('size limits', () => {
  it('parses typed dimensions within 1–4096', () => {
    expect(parseDimension('64')).toBe(64);
    expect(parseDimension(' 4096 ')).toBe(4096);
    for (const bad of ['0', '4097', '-1', '1.5', '1e3', '', 'abc', '99999']) {
      expect(parseDimension(bad)).toBeNull();
    }
  });
  it('validates sprite sizes', () => {
    expect(isValidSpriteSize(1, 4096)).toBe(true);
    expect(isValidSpriteSize(4096, 4097)).toBe(false);
  });
});
