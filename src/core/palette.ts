import {
  alpha,
  blue,
  green,
  hsvToRgb,
  packRgba,
  red,
  rgbToHsl,
  rgbToHsv,
  type Rgba,
} from './color';
import { labOf, labToRgba } from './oklab';
import { newId } from './id';

/** Where a palette came from (shown in the UI; plain text, never HTML). */
export interface PaletteMeta {
  author?: string;
  licence?: string;
  source?: string;
}

/** A named list of colors. Up to 256 entries; duplicates are allowed. */
export interface Palette {
  readonly id: string;
  name: string;
  colors: Rgba[];
  meta: PaletteMeta;
}

export const MAX_PALETTE_COLORS = 256;
export const MAX_PALETTES = 64;
export const MAX_PALETTE_NAME = 100;
export const MAX_META_TEXT = 200;

/** DawnBringer 32: the default palette of new sprites and of projects from before 0.4.0. */
export const DB32: readonly Rgba[] = hexList(
  '000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a fbf236 99e550 6abe30 37946e ' +
    '4b692f 524b24 323c39 3f3f74 306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87 ' +
    '696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30',
);
export const DB32_META: PaletteMeta = {
  author: 'DawnBringer',
  licence: 'Published by the author for free use (PixelJoint forum)',
};

/** Space-separated "rrggbb" list to opaque colors. */
export function hexList(s: string): Rgba[] {
  return s
    .trim()
    .split(/\s+/)
    .map((h) =>
      packRgba(
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16),
        255,
      ),
    );
}

const cleanText = (s: string, max: number): string =>
  // eslint-disable-next-line no-control-regex
  Array.from(s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim())
    .slice(0, max)
    .join('');

/** Palette name as stored: control characters removed, trimmed, length-capped. */
export const cleanPaletteName = (s: string, fallback = 'Palette'): string =>
  cleanText(s, MAX_PALETTE_NAME) || fallback;

export function cleanMeta(m: PaletteMeta | undefined): PaletteMeta {
  const out: PaletteMeta = {};
  if (!m) return out;
  for (const k of ['author', 'licence', 'source'] as const) {
    const v = m[k];
    if (typeof v === 'string' && v.trim()) out[k] = cleanText(v, MAX_META_TEXT);
  }
  return out;
}

/** New palette (colors truncated to 256). */
export function createPalette(name: string, colors: readonly Rgba[], meta?: PaletteMeta): Palette {
  return {
    id: newId('pal'),
    name: cleanPaletteName(name),
    colors: colors.slice(0, MAX_PALETTE_COLORS).map((c) => c >>> 0),
    meta: cleanMeta(meta),
  };
}

export const defaultPalette = (): Palette => createPalette('Default', DB32, DB32_META);

export const clonePalette = (p: Palette): Palette => ({
  id: p.id,
  name: p.name,
  colors: p.colors.slice(),
  meta: { ...p.meta },
});

/** First fully transparent entry, or -1. Transparent pixels of an Indexed sprite use it. */
export function transparentIndex(colors: readonly Rgba[]): number {
  for (let i = 0; i < colors.length; i++) if (alpha(colors[i]!) === 0) return i;
  return -1;
}

/** Weighted RGBA distance (green counts most, like the eye). */
function dist(c: Rgba, p: Rgba): number {
  const dr = red(c) - red(p);
  const dg = green(c) - green(p);
  const db = blue(c) - blue(p);
  const da = alpha(c) - alpha(p);
  return 2 * dr * dr + 4 * dg * dg + 3 * db * db + 3 * da * da;
}

/**
 * Finds the palette entry closest to a color. Exact matches win (first one); a fully
 * transparent color maps to the first transparent entry when there is one. Results are cached.
 */
export class NearestColor {
  private readonly cache = new Map<number, number>();
  private readonly transparent: number;

  constructor(readonly colors: readonly Rgba[]) {
    this.transparent = transparentIndex(colors);
  }

  /** Index of the nearest entry (-1 only for an empty palette). */
  index(c: Rgba): number {
    c = c >>> 0;
    const hit = this.cache.get(c);
    if (hit !== undefined) return hit;
    let best = -1;
    if (alpha(c) === 0 && this.transparent >= 0) best = this.transparent;
    else {
      let bestD = Infinity;
      const cols = this.colors;
      for (let i = 0; i < cols.length; i++) {
        const d = cols[i] === c ? -1 : dist(c, cols[i]!);
        if (d < bestD) {
          bestD = d;
          best = i;
          if (d < 0) break;
        }
      }
    }
    if (this.cache.size > 65536) this.cache.clear();
    this.cache.set(c, best);
    return best;
  }

  /** The nearest palette color (the color itself for an empty palette). */
  color(c: Rgba): Rgba {
    const i = this.index(c);
    return i < 0 ? c >>> 0 : this.colors[i]!;
  }
}

// ---- Palette edits. Each returns the new color list plus `origin`: for each new entry, the old
// index it came from (-1 = new). Indexed sprites use it to keep every pixel's color.

export interface PaletteEdit {
  colors: Rgba[];
  origin: number[];
}

const identity = (colors: readonly Rgba[]): PaletteEdit => ({
  colors: colors.slice(),
  origin: colors.map((_, i) => i),
});

/** Moves the entries at `indices` so they start at `target` (an index in the old list). */
export function moveEntries(
  colors: readonly Rgba[],
  indices: readonly number[],
  target: number,
): PaletteEdit {
  const sel = new Set(indices.filter((i) => i >= 0 && i < colors.length));
  if (sel.size === 0) return identity(colors);
  const moved = [...sel].sort((a, b) => a - b);
  const rest: number[] = [];
  for (let i = 0; i < colors.length; i++) if (!sel.has(i)) rest.push(i);
  // Insert position in `rest`: the number of unmoved entries before target.
  let at = 0;
  for (let i = 0; i < Math.min(target, colors.length); i++) if (!sel.has(i)) at++;
  const origin = [...rest.slice(0, at), ...moved, ...rest.slice(at)];
  return { colors: origin.map((i) => colors[i]!), origin };
}

export function removeEntries(colors: readonly Rgba[], indices: readonly number[]): PaletteEdit {
  const sel = new Set(indices);
  const origin: number[] = [];
  for (let i = 0; i < colors.length; i++) if (!sel.has(i)) origin.push(i);
  return { colors: origin.map((i) => colors[i]!), origin };
}

/** Inserts new colors at `at` (clamped); the result is capped at 256 entries. */
export function insertEntries(
  colors: readonly Rgba[],
  at: number,
  added: readonly Rgba[],
): PaletteEdit {
  const pos = Math.max(0, Math.min(colors.length, at));
  const room = Math.max(0, MAX_PALETTE_COLORS - colors.length);
  const add = added.slice(0, room);
  const origin = [
    ...colors.slice(0, pos).map((_, i) => i),
    ...add.map(() => -1),
    ...colors.slice(pos).map((_, i) => pos + i),
  ];
  return { colors: [...colors.slice(0, pos), ...add, ...colors.slice(pos)], origin };
}

export type SortKey = 'hue' | 'saturation' | 'lightness';

/** Sort value of a color; greys sort before colors by hue. */
function sortValue(c: Rgba, key: SortKey): [number, number] {
  const hsl = rgbToHsl(red(c), green(c), blue(c));
  const L = labOf(c).L;
  if (key === 'lightness') return [L, hsl.h];
  if (key === 'saturation') return [hsl.s, L];
  return [hsl.s < 0.08 ? -1 : hsl.h, L];
}

/**
 * Sorts the entries at `indices` (all entries if fewer than 2 are given) among the positions
 * they occupy; other entries stay where they are. Stable.
 */
export function sortEntries(
  colors: readonly Rgba[],
  key: SortKey,
  indices: readonly number[] = [],
): PaletteEdit {
  const pos = (indices.length >= 2 ? [...new Set(indices)] : colors.map((_, i) => i))
    .filter((i) => i >= 0 && i < colors.length)
    .sort((a, b) => a - b);
  const vals = new Map(pos.map((i) => [i, sortValue(colors[i]!, key)]));
  const sorted = [...pos].sort((a, b) => {
    const va = vals.get(a)!;
    const vb = vals.get(b)!;
    return va[0] - vb[0] || va[1] - vb[1] || a - b;
  });
  const origin = colors.map((_, i) => i);
  pos.forEach((p, k) => (origin[p] = sorted[k]!));
  return { colors: origin.map((i) => colors[i]!), origin };
}

/**
 * Old index -> new index for every possible pixel index after an edit. Removed entries map to
 * the nearest remaining color; indices past the old palette's end map to the new transparent
 * entry (or 0).
 */
export function indexMapFor(oldColors: readonly Rgba[], edit: PaletteEdit): Uint8Array {
  const map = new Uint8Array(256);
  const filled = new Uint8Array(256);
  edit.origin.forEach((o, j) => {
    if (o >= 0 && o < 256 && !filled[o]) {
      map[o] = j;
      filled[o] = 1;
    }
  });
  const near = new NearestColor(edit.colors);
  const t = Math.max(0, transparentIndex(edit.colors));
  for (let i = 0; i < 256; i++) {
    if (filled[i]) continue;
    map[i] = i < oldColors.length ? Math.max(0, near.index(oldColors[i]!)) : t;
  }
  return map;
}

export type RampSpace = 'rgb' | 'hsv' | 'oklab';

/** `steps` colors from a to b (both included), interpolated in the given space. */
export function generateRamp(a: Rgba, b: Rgba, steps: number, space: RampSpace): Rgba[] {
  const n = Math.max(2, Math.min(MAX_PALETTE_COLORS, Math.round(steps)));
  const out: Rgba[] = [];
  const lerp = (x: number, y: number, t: number) => x + (y - x) * t;
  const ha = rgbToHsv(red(a), green(a), blue(a));
  const hb = rgbToHsv(red(b), green(b), blue(b));
  // Greys have no hue: borrow the other end's so the ramp does not swing through red.
  if (ha.s === 0) ha.h = hb.h;
  if (hb.s === 0) hb.h = ha.h;
  let dh = hb.h - ha.h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const la = labOf(a);
  const lb = labOf(b);
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    const al = Math.round(lerp(alpha(a), alpha(b), t));
    if (k === 0) out.push(a >>> 0);
    else if (k === n - 1) out.push(b >>> 0);
    else if (space === 'rgb') {
      out.push(
        packRgba(
          Math.round(lerp(red(a), red(b), t)),
          Math.round(lerp(green(a), green(b), t)),
          Math.round(lerp(blue(a), blue(b), t)),
          al,
        ),
      );
    } else if (space === 'hsv') {
      const [r, g, bl] = hsvToRgb({
        h: ha.h + dh * t,
        s: lerp(ha.s, hb.s, t),
        v: lerp(ha.v, hb.v, t),
      });
      out.push(packRgba(r, g, bl, al));
    } else {
      out.push(
        labToRgba({ L: lerp(la.L, lb.L, t), a: lerp(la.a, lb.a, t), b: lerp(la.b, lb.b, t) }, al),
      );
    }
  }
  return out;
}
