import { alpha, blue, green, packRgba, red, type Rgba } from './color';
import { NearestColor } from './palette';

/** How colors are mapped onto a palette. */
export const DITHER_METHODS = ['none', 'bayer2', 'bayer4', 'bayer8', 'floyd'] as const;
export type DitherMethod = (typeof DITHER_METHODS)[number];

/** Bayer matrix of size n (2, 4, 8), values 0 .. n*n-1 (standard recursive construction). */
export function bayerMatrix(n: 2 | 4 | 8): Uint8Array {
  let m = new Uint8Array([0, 2, 3, 1]);
  let size = 2;
  while (size < n) {
    const next = new Uint8Array(size * 2 * size * 2);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = 4 * m[y * size + x]!;
        const s2 = size * 2;
        next[y * s2 + x] = v;
        next[y * s2 + x + size] = v + 2;
        next[(y + size) * s2 + x] = v + 3;
        next[(y + size) * s2 + x + size] = v + 1;
      }
    }
    m = next;
    size *= 2;
  }
  return m;
}

const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** Typical spacing of the palette's colors: how far ordered dithering may push a color. */
function ditherSpread(colors: readonly Rgba[]): number {
  if (colors.length < 2) return 0;
  const d: number[] = [];
  for (let i = 0; i < colors.length; i++) {
    let best = Infinity;
    for (let j = 0; j < colors.length; j++) {
      if (i === j) continue;
      const dr = red(colors[i]!) - red(colors[j]!);
      const dg = green(colors[i]!) - green(colors[j]!);
      const db = blue(colors[i]!) - blue(colors[j]!);
      const v = Math.sqrt(dr * dr + dg * dg + db * db);
      if (v > 0 && v < best) best = v;
    }
    if (best < Infinity) d.push(best);
  }
  if (d.length === 0) return 0;
  d.sort((a, b) => a - b);
  return Math.min(96, Math.max(16, d[d.length >> 1]!));
}

export interface RemapResult {
  /** New RGBA pixels (unselected pixels copied unchanged). */
  pixels: Uint32Array;
  /** Palette index of every pixel (selected or not: nearest color). */
  indices: Uint8Array;
}

/**
 * Maps every pixel to the nearest palette color, optionally dithered. Pixels where `mask` is 0
 * are copied unchanged (their index is still computed). Fully transparent pixels map to the
 * palette's transparent entry (or nearest) and are never dithered or spread error.
 * Pure: `src` is not modified. Palette must not be empty.
 */
export function remapPixels(
  src: Uint32Array,
  width: number,
  height: number,
  colors: readonly Rgba[],
  method: DitherMethod,
  mask: Uint8Array | null = null,
): RemapResult {
  const n = width * height;
  const near = new NearestColor(colors);
  const pixels = new Uint32Array(n);
  const indices = new Uint8Array(n);
  const inSel = (i: number) => mask === null || mask[i] !== 0;

  if (method === 'floyd') {
    // Error buffers for this row and the next (RGB), serpentine scan.
    let cur = new Float32Array((width + 2) * 3);
    let nxt = new Float32Array((width + 2) * 3);
    for (let y = 0; y < height; y++) {
      const ltr = (y & 1) === 0;
      nxt.fill(0);
      for (let k = 0; k < width; k++) {
        const x = ltr ? k : width - 1 - k;
        const i = y * width + x;
        const c = src[i]!;
        const e = (x + 1) * 3;
        if (!inSel(i) || alpha(c) === 0) {
          const idx = near.index(c);
          indices[i] = Math.max(0, idx);
          pixels[i] = inSel(i) ? colors[Math.max(0, idx)]! : c;
          continue;
        }
        const r = clamp8(red(c) + cur[e]!);
        const g = clamp8(green(c) + cur[e + 1]!);
        const b = clamp8(blue(c) + cur[e + 2]!);
        const idx = Math.max(0, near.index(packRgba(r, g, b, alpha(c))));
        const p = colors[idx]!;
        indices[i] = idx;
        pixels[i] = p;
        const er = r - red(p);
        const eg = g - green(p);
        const eb = b - blue(p);
        const dir = ltr ? 3 : -3;
        const add = (buf: Float32Array, at: number, f: number) => {
          buf[at] = buf[at]! + er * f;
          buf[at + 1] = buf[at + 1]! + eg * f;
          buf[at + 2] = buf[at + 2]! + eb * f;
        };
        add(cur, e + dir, 7 / 16);
        add(nxt, e - dir, 3 / 16);
        add(nxt, e, 5 / 16);
        add(nxt, e + dir, 1 / 16);
      }
      const t = cur;
      cur = nxt;
      nxt = t;
    }
    return { pixels, indices };
  }

  const size = method === 'bayer2' ? 2 : method === 'bayer4' ? 4 : method === 'bayer8' ? 8 : 0;
  const matrix = size ? bayerMatrix(size as 2 | 4 | 8) : null;
  const spread = matrix ? ditherSpread(colors) : 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const c = src[i]!;
      let q = c;
      if (matrix && spread > 0 && alpha(c) !== 0 && inSel(i)) {
        const t = ((matrix[(y % size) * size + (x % size)]! + 0.5) / (size * size) - 0.5) * spread;
        q = packRgba(clamp8(red(c) + t), clamp8(green(c) + t), clamp8(blue(c) + t), alpha(c));
      }
      const idx = Math.max(0, near.index(q));
      indices[i] = idx;
      pixels[i] = inSel(i) ? colors[idx]! : c;
    }
  }
  return { pixels, indices };
}
