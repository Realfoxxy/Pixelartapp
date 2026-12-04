/**
 * Keyboard shortcut descriptions and matching (pure, no DOM).
 *
 * Matching rules:
 * - `code` matches the physical key (KeyboardEvent.code), e.g. BracketLeft: works the same on a
 *   Turkish Q keyboard, where that key types "ğ".
 * - `key` matches the typed character (KeyboardEvent.key). A single letter also matches its
 *   physical key (KeyB for "b") when the typed character is not an ASCII letter (Turkish "ı",
 *   Cyrillic layouts, macOS Option+letter), so letter shortcuts work on every layout.
 * - `mod` = Ctrl, or Cmd on macOS.
 */
export interface Shortcut {
  code?: string;
  key?: string;
  mod?: boolean;
  /** true / false (default) or 'any' (e.g. "+" needs Shift on some layouts, not on others). */
  shift?: boolean | 'any';
  alt?: boolean;
}

/** The parts of a KeyboardEvent the matcher reads. */
export interface KeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const MODIFIER_KEYS = new Set(['Alt', 'Control', 'Shift', 'Meta', 'AltGraph']);

const isAsciiLetter = (k: string) => /^[a-z]$/i.test(k);

/** Typed character, lower-cased; Turkish dotless/dotted i count as "i". */
export function normalizeKey(key: string): string {
  if (key === 'ı' || key === 'İ') return 'i';
  return key.length === 1 ? key.toLowerCase() : key;
}

export function matchesShortcut(e: KeyLike, sc: Shortcut): boolean {
  const mod = e.ctrlKey || e.metaKey;
  if (mod !== (sc.mod ?? false)) return false;
  // A modifier key itself (e.g. hold Alt) is matched by key alone.
  if (sc.key && MODIFIER_KEYS.has(sc.key)) return e.key === sc.key;
  if (e.altKey !== (sc.alt ?? false)) return false;
  const shift = sc.shift ?? false;
  if (shift !== 'any' && e.shiftKey !== shift) return false;
  if (sc.code) return e.code === sc.code;
  if (!sc.key) return false;
  const want = normalizeKey(sc.key);
  const got = normalizeKey(e.key);
  if (got === want) return true;
  return isAsciiLetter(want) && !isAsciiLetter(got) && e.code === `Key${want.toUpperCase()}`;
}

/** Display names of physical keys (layout-neutral where possible). */
const CODE_LABELS: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  Digit0: '0',
  Digit1: '1',
  Numpad0: 'Num 0',
  Numpad1: 'Num 1',
  Space: 'Space',
  Tab: 'Tab',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Escape: 'Esc',
  Enter: 'Enter',
};

function keyLabel(sc: Shortcut): string {
  if (sc.code) {
    if (CODE_LABELS[sc.code]) return CODE_LABELS[sc.code]!;
    if (/^Key[A-Z]$/.test(sc.code)) return sc.code.slice(3);
    return sc.code;
  }
  const k = sc.key ?? '';
  if (k === 'Escape') return 'Esc';
  return k.length === 1 ? k.toUpperCase() : k;
}

/** Human-readable shortcut, e.g. "Ctrl+Shift+E" (or "⌘⇧E" on macOS). */
export function formatShortcut(sc: Shortcut, mac: boolean): string {
  const parts: string[] = [];
  const modKey = sc.key && MODIFIER_KEYS.has(sc.key);
  if (sc.mod) parts.push(mac ? '⌘' : 'Ctrl');
  if (sc.alt && !modKey) parts.push(mac ? '⌥' : 'Alt');
  if (sc.shift === true) parts.push(mac ? '⇧' : 'Shift');
  let label = keyLabel(sc);
  if (mac && sc.key === 'Alt') label = '⌥';
  parts.push(label);
  return parts.join(mac ? '' : '+');
}

/**
 * A mouse-wheel gesture over the canvas (handled by the canvas view, not the keyboard handler;
 * listed in tooltips and the shortcuts dialog). A trackpad pinch arrives as mod + wheel.
 */
export interface WheelGesture {
  dir: 'up' | 'down';
  mod?: boolean;
  alt?: boolean;
}

/** e.g. "Alt+Wheel up" (or "⌥Wheel up" on macOS); `dirLabel` is the translated direction. */
export function formatWheel(w: WheelGesture, mac: boolean, dirLabel: string): string {
  const parts: string[] = [];
  if (w.mod) parts.push(mac ? '⌘' : 'Ctrl');
  if (w.alt) parts.push(mac ? '⌥' : 'Alt');
  parts.push(dirLabel);
  return parts.join(mac ? '' : '+');
}

/** US-layout physical key + Shift for the characters used in shortcuts (conflict checks only). */
const US_CHARS: Record<string, { code: string; shift: boolean }> = {
  '=': { code: 'Equal', shift: false },
  '+': { code: 'Equal', shift: true },
  '-': { code: 'Minus', shift: false },
  _: { code: 'Minus', shift: true },
  '?': { code: 'Slash', shift: true },
  '/': { code: 'Slash', shift: false },
  "'": { code: 'Quote', shift: false },
  '"': { code: 'Quote', shift: true },
};

/**
 * Canonical "mod+alt+shift+Code" strings a shortcut fires on (US layout, Shift 'any' expanded).
 * Two shortcuts conflict when their sets overlap.
 */
export function canonicalCombos(sc: Shortcut): string[] {
  let code = sc.code ?? '';
  let shifts: boolean[] = sc.shift === 'any' ? [false, true] : [sc.shift ?? false];
  const k = sc.key;
  if (!sc.code && k) {
    if (MODIFIER_KEYS.has(k)) code = k;
    else if (isAsciiLetter(k)) code = `Key${k.toUpperCase()}`;
    else if (US_CHARS[k]) {
      code = US_CHARS[k].code;
      if (sc.shift === 'any') shifts = [US_CHARS[k].shift];
    } else code = k;
  }
  return shifts.map(
    (sh) => `${sc.mod ? 'mod+' : ''}${sc.alt ? 'alt+' : ''}${sh ? 'shift+' : ''}${code}`,
  );
}

/** Combos the browser keeps for itself (cannot be overridden reliably): never used. */
export const RESERVED_COMBOS: readonly string[] = [
  'mod+KeyN',
  'mod+KeyT',
  'mod+KeyW',
  'mod+Tab',
  'mod+shift+Tab',
  'mod+shift+KeyN',
  'mod+shift+KeyT',
  'mod+shift+KeyW',
];
