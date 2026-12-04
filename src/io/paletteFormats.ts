import { alpha, blue, green, packRgba, red, type Rgba } from '../core/color';
import { MAX_PALETTE_COLORS } from '../core/palette';
import { FileError } from './errors';
import { exportScaledPng } from './exportPng';
import { decodePng, PNG_SIGNATURE } from './png';

/**
 * Palette files. All parsers treat their input as hostile: size-capped, every offset checked,
 * failures are FileErrors. Run them in the IO worker.
 */
export const PALETTE_FORMATS = ['gpl', 'pal', 'hex', 'png', 'ase'] as const;
export type PaletteFormat = (typeof PALETTE_FORMATS)[number];

/** Palette files over this size are refused. */
export const MAX_PALETTE_FILE_BYTES = 1024 * 1024;

export interface ParsedPalette {
  format: PaletteFormat;
  /** Name stored in the file, if any (plain text; the caller cleans it). */
  name: string | null;
  colors: Rgba[];
  /** True if the file had more than 256 colors and was cut. */
  truncated: boolean;
}

const opaque = (r: number, g: number, b: number) => packRgba(r, g, b, 255);
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

function finish(format: PaletteFormat, name: string | null, colors: Rgba[]): ParsedPalette {
  if (colors.length === 0) throw new FileError('corrupt', 'no colors');
  return {
    format,
    name,
    colors: colors.slice(0, MAX_PALETTE_COLORS),
    truncated: colors.length > MAX_PALETTE_COLORS,
  };
}

/** Lines of a text file (any line ending), BOM removed. */
const lines = (text: string) => text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);

/** Every 0–255 integer token at the start of a line, then the rest. */
function rgbLine(line: string): { nums: number[]; rest: string } | null {
  const m = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(\d{1,3}))?(?:\s+(.*))?$/.exec(line);
  if (!m) return null;
  const nums = [m[1], m[2], m[3], m[4]].filter((v) => v !== undefined).map(Number);
  if (nums.some((n) => n > 255)) return null;
  return { nums, rest: m[5] ?? '' };
}

/** GIMP palette (.gpl). "Channels: RGBA" files (4 numbers per line) keep alpha. */
export function parseGpl(text: string): ParsedPalette {
  const ls = lines(text);
  if (!/^GIMP Palette\s*$/.test(ls[0] ?? '')) throw new FileError('unsupported-format', 'gpl');
  let name: string | null = null;
  let rgba = false;
  const colors: Rgba[] = [];
  for (const line of ls.slice(1)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const nm = /^Name:\s*(.*)$/.exec(t);
    if (nm) {
      name = nm[1]!.trim();
      continue;
    }
    if (/^Columns:/i.test(t)) continue;
    if (/^Channels:\s*RGBA\s*$/i.test(t)) {
      rgba = true;
      continue;
    }
    const v = rgbLine(line);
    if (!v) throw new FileError('corrupt', 'gpl line');
    const [r, g, b, a] = v.nums;
    colors.push(packRgba(r!, g!, b!, rgba && a !== undefined ? a : 255));
    if (colors.length > MAX_PALETTE_COLORS * 64) break;
  }
  return finish('gpl', name, colors);
}

/** JASC / Paint Shop Pro palette (.pal): "JASC-PAL", "0100", count, then "r g b" lines. */
export function parseJascPal(text: string): ParsedPalette {
  const ls = lines(text).map((l) => l.trim());
  if (ls[0] !== 'JASC-PAL') throw new FileError('unsupported-format', 'pal');
  const count = Number(ls[2]);
  if (!Number.isInteger(count) || count < 1 || count > 65536)
    throw new FileError('corrupt', 'pal count');
  const colors: Rgba[] = [];
  for (let i = 3; i < ls.length && colors.length < count; i++) {
    if (!ls[i]) continue;
    const v = rgbLine(ls[i]!);
    if (!v) throw new FileError('corrupt', 'pal line');
    const [r, g, b, a] = v.nums;
    colors.push(packRgba(r!, g!, b!, a ?? 255));
  }
  if (colors.length < Math.min(count, 1)) throw new FileError('corrupt', 'pal short');
  return finish('pal', null, colors);
}

/**
 * Lospec .hex / pasted text: one color per line (or separated by spaces/commas), "rrggbb" or
 * "rrggbbaa", "#" optional. Lines starting with ";" or "//" are comments.
 */
export function parseHexText(text: string): ParsedPalette {
  const colors: Rgba[] = [];
  for (const line of lines(text)) {
    const t = line.trim();
    if (!t || t.startsWith(';') || t.startsWith('//')) continue;
    for (const tok of t.split(/[\s,]+/)) {
      if (!tok) continue;
      const m = /^#?([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(tok);
      if (!m) throw new FileError('corrupt', 'hex token');
      const h = m[1]!;
      const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
      colors.push(packRgba(n(0), n(2), n(4), m[2] ? parseInt(m[2], 16) : 255));
      if (colors.length > MAX_PALETTE_COLORS * 64) break;
    }
  }
  return finish('hex', null, colors);
}

/** PNG palette: every distinct pixel color in reading order (1 px per color). */
export async function parsePngPalette(bytes: Uint8Array): Promise<ParsedPalette> {
  const img = await decodePng(bytes);
  if (img.width * img.height > 65536) throw new FileError('too-large-dimensions', 'palette png');
  const seen = new Set<number>();
  const colors: Rgba[] = [];
  for (const c of img.pixels) {
    const v = alpha(c) === 0 ? 0 : c;
    if (seen.has(v)) continue;
    seen.add(v);
    colors.push(v);
  }
  return finish('png', null, colors);
}

/** CIE L*a*b* (D50, as Adobe stores it) to sRGB. */
function labD50ToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = 0.96422 * inv(fx),
    Y = inv(fy),
    Z = 0.82521 * inv(fz);
  // XYZ D50 -> linear sRGB (Bradford-adapted matrix).
  const rl = 3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z;
  const gl = -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z;
  const bl = 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z;
  const g = (v: number) =>
    byte(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  return [g(rl), g(gl), g(bl)];
}

/** Adobe Swatch Exchange (.ase): big-endian blocks of RGB / CMYK / LAB / Gray colors. */
export function parseAse(bytes: Uint8Array): ParsedPalette {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const need = (at: number, n: number) => {
    if (at < 0 || at + n > bytes.length) throw new FileError('corrupt', 'ase out of range');
  };
  need(0, 12);
  if (dv.getUint32(0) !== 0x41534546) throw new FileError('unsupported-format', 'ase'); // "ASEF"
  if (dv.getUint16(4) !== 1) throw new FileError('unsupported-format', 'ase version');
  const blocks = dv.getUint32(8);
  if (blocks > 100000) throw new FileError('corrupt', 'ase blocks');
  let p = 12;
  let name: string | null = null;
  const colors: Rgba[] = [];
  const readName = (at: number, end: number): { s: string; next: number } => {
    need(at, 2);
    const len = dv.getUint16(at);
    const next = at + 2 + len * 2;
    if (next > end) throw new FileError('corrupt', 'ase name');
    let s = '';
    for (let i = 0; i < len; i++) {
      const ch = dv.getUint16(at + 2 + i * 2);
      if (ch !== 0) s += String.fromCharCode(ch);
    }
    return { s, next };
  };
  for (let k = 0; k < blocks; k++) {
    need(p, 6);
    const type = dv.getUint16(p);
    const len = dv.getUint32(p + 2);
    const start = p + 6;
    const end = start + len;
    need(start, len);
    if (type === 0xc001 && len >= 2) {
      const n = readName(start, end).s.trim();
      if (n && name === null) name = n;
    } else if (type === 0x0001) {
      let q = readName(start, end).next;
      need(q, 4);
      if (q + 4 > end) throw new FileError('corrupt', 'ase model');
      const model = String.fromCharCode(...bytes.subarray(q, q + 4));
      q += 4;
      const f = (i: number) => {
        if (q + i * 4 + 4 > end) throw new FileError('corrupt', 'ase values');
        const v = dv.getFloat32(q + i * 4);
        return Number.isFinite(v) ? v : 0;
      };
      if (model === 'RGB ')
        colors.push(opaque(byte(f(0) * 255), byte(f(1) * 255), byte(f(2) * 255)));
      else if (model === 'CMYK') {
        const k4 = 1 - f(3);
        colors.push(
          opaque(
            byte(255 * (1 - f(0)) * k4),
            byte(255 * (1 - f(1)) * k4),
            byte(255 * (1 - f(2)) * k4),
          ),
        );
      } else if (model === 'LAB ') {
        const [r, g, b] = labD50ToRgb(f(0) * 100, f(1), f(2));
        colors.push(opaque(r, g, b));
      } else if (model === 'Gray') {
        const v = byte(f(0) * 255);
        colors.push(opaque(v, v, v));
      } else throw new FileError('corrupt', 'ase color model');
    }
    p = end;
    if (colors.length > MAX_PALETTE_COLORS * 64) break;
  }
  return finish('ase', name, colors);
}

const startsWith = (b: Uint8Array, sig: ArrayLike<number>) =>
  Array.from(sig).every((v, i) => b[i] === v);

/** Detects the format from the bytes (not the file name) and parses. */
export async function parsePaletteFile(bytes: Uint8Array): Promise<ParsedPalette> {
  if (bytes.length > MAX_PALETTE_FILE_BYTES) throw new FileError('too-large-file', 'palette');
  if (bytes.length === 0) throw new FileError('corrupt', 'empty');
  if (startsWith(bytes, PNG_SIGNATURE)) return parsePngPalette(bytes);
  if (startsWith(bytes, [0x41, 0x53, 0x45, 0x46])) return parseAse(bytes);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // GPL names may be Latin-1 in old files.
    text = new TextDecoder('latin1').decode(bytes);
  }
  const first = text.replace(/^\uFEFF/, '').trimStart();
  if (first.startsWith('GIMP Palette')) return parseGpl(text);
  if (first.startsWith('JASC-PAL')) return parseJascPal(text);
  return parseHexText(text);
}

// ---- Export

/** One line of plain text for a file (no line breaks or control characters). */
// eslint-disable-next-line no-control-regex
const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim();
const hex2 = (n: number) => n.toString(16).padStart(2, '0');
const rgbHex = (c: Rgba) => hex2(red(c)) + hex2(green(c)) + hex2(blue(c));

export function encodeGpl(name: string, colors: readonly Rgba[]): string {
  const hasAlpha = colors.some((c) => alpha(c) !== 255);
  const head = ['GIMP Palette', `Name: ${oneLine(name)}`, 'Columns: 8'];
  if (hasAlpha) head.push('Channels: RGBA');
  head.push('#');
  const rows = colors.map((c) => {
    const nums = [red(c), green(c), blue(c), ...(hasAlpha ? [alpha(c)] : [])];
    return `${nums.map((n) => String(n).padStart(3, ' ')).join(' ')}\t#${rgbHex(c)}`;
  });
  return [...head, ...rows].join('\n') + '\n';
}

export function encodeJascPal(colors: readonly Rgba[]): string {
  const rows = colors.map((c) => `${red(c)} ${green(c)} ${blue(c)}`);
  return ['JASC-PAL', '0100', String(colors.length), ...rows].join('\r\n') + '\r\n';
}

export function encodeHex(colors: readonly Rgba[]): string {
  return colors.map((c) => rgbHex(c) + (alpha(c) === 255 ? '' : hex2(alpha(c)))).join('\n') + '\n';
}

export function encodeAse(name: string, colors: readonly Rgba[]): Uint8Array {
  const utf16 = (s: string) => {
    const units = [...s.slice(0, 200)].map((ch) => ch.charCodeAt(0) & 0xffff);
    return [...units, 0];
  };
  const blocks: Uint8Array[] = [];
  const block = (type: number, body: number[] | Uint8Array) => {
    const b = new Uint8Array(6 + body.length);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, type);
    dv.setUint32(2, body.length);
    b.set(body, 6);
    blocks.push(b);
  };
  const nameBytes = (s: string) => {
    const u = utf16(s);
    const b = new Uint8Array(2 + u.length * 2);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, u.length);
    u.forEach((v, i) => dv.setUint16(2 + i * 2, v));
    return b;
  };
  const gname = nameBytes(oneLine(name) || 'Palette');
  block(0xc001, gname);
  for (const c of colors) {
    const nm = nameBytes(`#${rgbHex(c)}`);
    const body = new Uint8Array(nm.length + 4 + 12 + 2);
    body.set(nm, 0);
    body.set([0x52, 0x47, 0x42, 0x20], nm.length); // "RGB "
    const dv = new DataView(body.buffer);
    dv.setFloat32(nm.length + 4, red(c) / 255);
    dv.setFloat32(nm.length + 8, green(c) / 255);
    dv.setFloat32(nm.length + 12, blue(c) / 255);
    dv.setUint16(nm.length + 16, 2); // normal (not global/spot)
    block(0x0001, body);
  }
  block(0xc002, []);
  const total = 12 + blocks.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x41534546);
  dv.setUint16(4, 1);
  dv.setUint16(6, 0);
  dv.setUint32(8, blocks.length);
  let p = 12;
  for (const b of blocks) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

/** One row, one pixel per color (exact RGBA, our own PNG encoder). */
export function encodePngPalette(colors: readonly Rgba[]): Promise<Uint8Array> {
  const pixels = new Uint32Array(Math.max(1, colors.length));
  pixels.set(colors);
  return exportScaledPng({ width: pixels.length, height: 1, pixels }, 1);
}

export const PALETTE_MIME: Record<PaletteFormat, string> = {
  gpl: 'text/plain',
  pal: 'text/plain',
  hex: 'text/plain',
  png: 'image/png',
  ase: 'application/octet-stream',
};

/** Encodes a palette in any supported format. */
export async function encodePalette(
  format: PaletteFormat,
  name: string,
  colors: readonly Rgba[],
): Promise<Uint8Array> {
  const text = (s: string) => new TextEncoder().encode(s);
  switch (format) {
    case 'gpl':
      return text(encodeGpl(name, colors));
    case 'pal':
      return text(encodeJascPal(colors));
    case 'hex':
      return text(encodeHex(colors));
    case 'png':
      return encodePngPalette(colors);
    case 'ase':
      return encodeAse(name, colors);
  }
}
