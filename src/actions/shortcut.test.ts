import { describe, expect, it } from 'vitest';
import { canonicalCombos, formatShortcut, matchesShortcut, type KeyLike } from './shortcut';

const ev = (key: string, code: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('shortcut matching', () => {
  it('matches letters by character, and by physical key on non-Latin output', () => {
    expect(matchesShortcut(ev('b', 'KeyB'), { key: 'b' })).toBe(true);
    expect(matchesShortcut(ev('B', 'KeyB', { shiftKey: true }), { key: 'b' })).toBe(false);
    // Turkish Q: the I key types dotless ı; macOS Option+N types a dead key.
    expect(matchesShortcut(ev('ı', 'KeyI'), { key: 'i' })).toBe(true);
    expect(matchesShortcut(ev('˜', 'KeyN', { altKey: true }), { key: 'n', alt: true })).toBe(true);
    expect(matchesShortcut(ev('и', 'KeyB'), { key: 'b' })).toBe(true);
    // A different Latin letter on that key (AZERTY) follows the character, not the position.
    expect(matchesShortcut(ev('a', 'KeyQ'), { key: 'q' })).toBe(false);
  });

  it('treats Cmd like Ctrl and requires exact modifiers', () => {
    expect(matchesShortcut(ev('s', 'KeyS', { metaKey: true }), { key: 's', mod: true })).toBe(true);
    expect(matchesShortcut(ev('s', 'KeyS', { ctrlKey: true }), { key: 's', mod: true })).toBe(true);
    expect(matchesShortcut(ev('s', 'KeyS'), { key: 's', mod: true })).toBe(false);
    expect(
      matchesShortcut(ev('z', 'KeyZ', { ctrlKey: true, shiftKey: true }), { key: 'z', mod: true }),
    ).toBe(false);
  });

  it('matches [ and ] by physical key (Turkish Q types ğ and ü there)', () => {
    expect(matchesShortcut(ev('ğ', 'BracketLeft'), { code: 'BracketLeft' })).toBe(true);
    expect(
      matchesShortcut(ev('{', 'BracketLeft', { shiftKey: true }), { code: 'BracketLeft' }),
    ).toBe(false);
    expect(
      matchesShortcut(ev('Ğ', 'BracketLeft', { shiftKey: true }), {
        code: 'BracketLeft',
        shift: true,
      }),
    ).toBe(true);
  });

  it('matches + and - by the typed character on any layout', () => {
    const plus = { key: '+', shift: 'any' } as const;
    expect(matchesShortcut(ev('+', 'Equal', { shiftKey: true }), plus)).toBe(true); // US
    expect(matchesShortcut(ev('+', 'Digit4', { shiftKey: true }), plus)).toBe(true); // TR
    expect(matchesShortcut(ev('-', 'Equal'), { key: '-' })).toBe(true); // TR "-" key
    expect(matchesShortcut(ev('*', 'Minus'), { key: '-' })).toBe(false);
  });

  it('matches a held modifier key alone', () => {
    expect(matchesShortcut(ev('Alt', 'AltLeft', { altKey: true }), { key: 'Alt' })).toBe(true);
  });

  it('formats for Windows/Linux and macOS', () => {
    expect(formatShortcut({ key: 'e', mod: true, shift: true }, false)).toBe('Ctrl+Shift+E');
    expect(formatShortcut({ key: 'e', mod: true, shift: true }, true)).toBe('⌘⇧E');
    expect(formatShortcut({ code: 'BracketLeft', shift: true }, false)).toBe('Shift+[');
    expect(formatShortcut({ key: 'Alt' }, false)).toBe('Alt');
    expect(formatShortcut({ key: '?', shift: 'any' }, false)).toBe('?');
  });

  it('canonical combos expand Shift "any" and map characters to US keys', () => {
    expect(canonicalCombos({ key: 'b' })).toEqual(['KeyB']);
    expect(canonicalCombos({ key: '+', shift: 'any' })).toEqual(['shift+Equal']);
    expect(canonicalCombos({ code: 'Equal', shift: 'any' })).toEqual(['Equal', 'shift+Equal']);
    expect(canonicalCombos({ key: 'w', alt: true })).toEqual(['alt+KeyW']);
  });
});
