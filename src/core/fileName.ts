const MAX_BASE_LENGTH = 100;
// Path separators, characters Windows forbids, and C0/C1 control characters.
// eslint-disable-next-line no-control-regex
const ILLEGAL = /[/\\<>:"|?*\u0000-\u001f\u007f-\u009f]/g;
// Bidi overrides and zero-width characters (used to fake extensions, e.g. "gnp.exe").
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/**
 * Makes a safe file or folder name: no path separators, no "..", no control or invisible
 * characters, no Windows-reserved names, no leading/trailing dots or spaces, length-capped.
 * Returns `fallback` if nothing usable is left.
 */
export function sanitizeFileName(name: string, fallback = 'sprite'): string {
  let s = name.normalize('NFC').replace(INVISIBLE, '').replace(ILLEGAL, '_');
  s = s.replace(/\.{2,}/g, '.'); // never ".."
  s = s.replace(/\s+/g, ' ');
  s = s.replace(/^[\s.]+|[\s.]+$/g, '');
  const chars = Array.from(s);
  if (chars.length > MAX_BASE_LENGTH)
    s = chars
      .slice(0, MAX_BASE_LENGTH)
      .join('')
      .replace(/[\s.]+$/, '');
  const stem = s.split('.')[0] ?? '';
  if (RESERVED.test(stem.trim())) s = `_${s}`;
  return s.length > 0 ? s : fallback;
}

/** Sanitized base name + extension; drops the extension from the base if the user typed it. */
export function fileNameWithExtension(name: string, ext: string, fallback = 'sprite'): string {
  const dotExt = `.${ext.toLowerCase()}`;
  let base = name.trim();
  if (base.toLowerCase().endsWith(dotExt)) base = base.slice(0, -dotExt.length);
  return `${sanitizeFileName(base, fallback)}${dotExt}`;
}

/** File name without its last extension (for naming a tab after an opened file). */
export function stripExtension(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}
