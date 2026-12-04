import { alpha, blue, green, packRgba, red, rgbToHsl, type Rgba } from './color';
import { deltaE, labOf, labToRgba } from './oklab';
import { MAX_PALETTE_COLORS } from './palette';

/** Palette extraction from a reference image (runs in a worker for real images). */
export const EXTRACT_METHODS = ['exact', 'medianCut', 'kmeans'] as const;
export type ExtractMethod = (typeof EXTRACT_METHODS)[number];
export const EXTRACT_SORTS = ['none', 'hue', 'ramps'] as const;
export type ExtractSort = (typeof EXTRACT_SORTS)[number];

export const MIN_EXTRACT = 2;
export const MAX_EXTRACT = 64;
export const DEFAULT_EXTRACT = 16;
/** Images are downsized to about this many pixels before extraction. */
export const EXTRACT_SAMPLE_PIXELS = 256 * 256;

export interface ExtractOptions {
  method: ExtractMethod;
  /** Wanted colors (2–64); Exact returns every unique color instead (max 256). */
  count: number;
  ignoreTransparent: boolean;
  /** Merge colors closer than this ΔE (OKLab × 100); 0 = off. */
  mergeDeltaE: number;
  sort: ExtractSort;
}

export interface ColorCount {
  colors: Rgba[];
  counts: number[];
}

/**
 * Nearest-neighbour downsize to at most `maxPixels` (keeps exact colors: pixel art stays exact).
 * Returns the input itself when it is small enough.
 */
export function downsample(
  pixels: Uint32Array,
  width: number,
  height: number,
  maxPixels = EXTRACT_SAMPLE_PIXELS,
): { pixels: Uint32Array; width: number; height: number } {
  if (width * height <= maxPixels) return { pixels, width, height };
  const f = Math.sqrt((width * height) / maxPixels);
  const w = Math.max(1, Math.floor(width / f));
  const h = Math.max(1, Math.floor(height / f));
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * (height / h)));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, Math.floor((x + 0.5) * (width / w)));
      out[y * w + x] = pixels[sy * width + sx]!;
    }
  }
  return { pixels: out, width: w, height: h };
}

/**
 * Unique colors with their pixel counts, most frequent first (ties: first seen first). Fully
 * transparent pixels count as one color, 0, unless ignored.
 */
export function countColors(pixels: Uint32Array, ignoreTransparent: boolean): ColorCount {
  const map = new Map<number, number>();
  for (let i = 0; i < pixels.length; i++) {
    let c = pixels[i]!;
    if (alpha(c) === 0) {
      if (ignoreTransparent) continue;
      c = 0;
    }
    map.set(c, (map.get(c) ?? 0) + 1);
  }
  const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
  return { colors: entries.map((e) => e[0]), counts: entries.map((e) => e[1]) };
}

/** Every unique color (most frequent first), at most 256. */
export function exactColors(cc: ColorCount): Rgba[] {
  return cc.colors.slice(0, MAX_PALETTE_COLORS);
}

const avgColor = (cc: ColorCount, ids: readonly number[]): Rgba => {
  let r = 0,
    g = 0,
    b = 0,
    a = 0,
    n = 0;
  for (const i of ids) {
    const c = cc.colors[i]!;
    const w = cc.counts[i]!;
    r += red(c) * w;
    g += green(c) * w;
    b += blue(c) * w;
    a += alpha(c) * w;
    n += w;
  }
  return packRgba(Math.round(r / n), Math.round(g / n), Math.round(b / n), Math.round(a / n));
};

/**
 * Median cut (Heckbert 1982): splits the box with the widest channel range at its weighted
 * median until there are `n` boxes; each box becomes its weighted average color. Returns
 * exactly `n` colors when there are at least `n` unique colors (else all of them).
 */
export function medianCut(cc: ColorCount, n: number): Rgba[] {
  if (cc.colors.length <= n) return cc.colors.slice();
  const chans = [red, green, blue, alpha];
  const range = (ids: number[]) => {
    let best = -1;
    let ch = 0;
    for (let k = 0; k < 4; k++) {
      let lo = 255,
        hi = 0;
      for (const i of ids) {
        const v = chans[k]!(cc.colors[i]!);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > best) {
        best = hi - lo;
        ch = k;
      }
    }
    return { size: best, ch };
  };
  const boxes: number[][] = [cc.colors.map((_, i) => i)];
  while (boxes.length < n) {
    // Box to split: largest range weighted by pixel count; must hold 2+ colors.
    let bi = -1;
    let score = -1;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]!;
      if (b.length < 2) continue;
      let w = 0;
      for (const id of b) w += cc.counts[id]!;
      const s = (range(b).size + 1) * Math.sqrt(w);
      if (s > score) {
        score = s;
        bi = i;
      }
    }
    if (bi < 0) break;
    const box = boxes[bi]!;
    const { ch } = range(box);
    box.sort((a, b) => chans[ch]!(cc.colors[a]!) - chans[ch]!(cc.colors[b]!));
    let total = 0;
    for (const id of box) total += cc.counts[id]!;
    let acc = 0;
    let cut = 1;
    for (let k = 0; k < box.length - 1; k++) {
      acc += cc.counts[box[k]!]!;
      cut = k + 1;
      if (acc >= total / 2) break;
    }
    boxes.splice(bi, 1, box.slice(0, cut), box.slice(cut));
  }
  return boxes.map((b) => avgColor(cc, b));
}

/** Small deterministic PRNG (mulberry32), so extraction gives the same result every time. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * K-means in OKLab (k-means++ seeding, weighted by pixel count, fixed seed). Returns exactly
 * `n` colors when there are at least `n` unique colors (else all of them).
 */
export function kmeansOklab(cc: ColorCount, n: number, iterations = 24, seed = 1): Rgba[] {
  const m = cc.colors.length;
  if (m <= n) return cc.colors.slice();
  const L = new Float64Array(m),
    A = new Float64Array(m),
    B = new Float64Array(m),
    W = new Float64Array(m),
    AL = new Float64Array(m);
  cc.colors.forEach((c, i) => {
    const lab = labOf(c);
    L[i] = lab.L;
    A[i] = lab.a;
    B[i] = lab.b;
    W[i] = cc.counts[i]!;
    AL[i] = alpha(c);
  });
  const rnd = seededRandom(seed);
  const cL: number[] = [],
    cA: number[] = [],
    cB: number[] = [];
  const d2 = new Float64Array(m).fill(Infinity);
  const addCenter = (i: number) => {
    cL.push(L[i]!);
    cA.push(A[i]!);
    cB.push(B[i]!);
    const k = cL.length - 1;
    for (let j = 0; j < m; j++) {
      const d = (L[j]! - cL[k]!) ** 2 + (A[j]! - cA[k]!) ** 2 + (B[j]! - cB[k]!) ** 2;
      if (d < d2[j]!) d2[j] = d;
    }
  };
  addCenter(0); // most frequent color
  const used = new Set<number>([0]);
  while (cL.length < n) {
    let total = 0;
    for (let j = 0; j < m; j++) if (!used.has(j)) total += d2[j]! * W[j]!;
    let pick = -1;
    if (total > 0) {
      let r = rnd() * total;
      for (let j = 0; j < m; j++) {
        if (used.has(j)) continue;
        r -= d2[j]! * W[j]!;
        if (r <= 0) {
          pick = j;
          break;
        }
      }
    }
    if (pick < 0) for (let j = 0; j < m && pick < 0; j++) if (!used.has(j)) pick = j;
    used.add(pick);
    addCenter(pick);
  }
  const assign = new Int32Array(m);
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let j = 0; j < m; j++) {
      let best = 0,
        bd = Infinity;
      for (let k = 0; k < n; k++) {
        const d = (L[j]! - cL[k]!) ** 2 + (A[j]! - cA[k]!) ** 2 + (B[j]! - cB[k]!) ** 2;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      if (assign[j] !== best || it === 0) moved = true;
      assign[j] = best;
      d2[j] = bd;
    }
    const sL = new Float64Array(n),
      sA = new Float64Array(n),
      sB = new Float64Array(n),
      sW = new Float64Array(n);
    for (let j = 0; j < m; j++) {
      const k = assign[j]!;
      sL[k] = sL[k]! + L[j]! * W[j]!;
      sA[k] = sA[k]! + A[j]! * W[j]!;
      sB[k] = sB[k]! + B[j]! * W[j]!;
      sW[k] = sW[k]! + W[j]!;
    }
    for (let k = 0; k < n; k++) {
      if (sW[k]! > 0) {
        cL[k] = sL[k]! / sW[k]!;
        cA[k] = sA[k]! / sW[k]!;
        cB[k] = sB[k]! / sW[k]!;
      } else {
        // Empty cluster: restart it on the worst-fitting color.
        let far = 0;
        for (let j = 1; j < m; j++) if (d2[j]! * W[j]! > d2[far]! * W[far]!) far = j;
        cL[k] = L[far]!;
        cA[k] = A[far]!;
        cB[k] = B[far]!;
        d2[far] = 0;
        moved = true;
      }
    }
    if (!moved) break;
  }
  const sAl = new Float64Array(n),
    sW = new Float64Array(n);
  for (let j = 0; j < m; j++) {
    sAl[assign[j]!] = sAl[assign[j]!]! + AL[j]! * W[j]!;
    sW[assign[j]!] = sW[assign[j]!]! + W[j]!;
  }
  const out: Rgba[] = [];
  for (let k = 0; k < n; k++) {
    out.push(
      labToRgba(
        { L: cL[k]!, a: cA[k]!, b: cB[k]! },
        sW[k]! > 0 ? Math.round(sAl[k]! / sW[k]!) : 255,
      ),
    );
  }
  return out;
}

/** Drops colors closer than `threshold` ΔE to an earlier (more important) color. */
export function mergeNear(colors: readonly Rgba[], threshold: number): Rgba[] {
  if (threshold <= 0) return colors.slice();
  const kept: Rgba[] = [];
  for (const c of colors) {
    if (kept.some((k) => alpha(k) === alpha(c) && deltaE(k, c) < threshold)) continue;
    if (kept.some((k) => alpha(k) === 0 && alpha(c) === 0)) continue;
    kept.push(c);
  }
  return kept;
}

const hueOf = (c: Rgba) => rgbToHsl(red(c), green(c), blue(c));

/**
 * 'hue': greys first (dark to light), then by hue. 'ramps': colors grouped into hue families
 * (12 sectors; greys one family), each family dark to light, families in hue order.
 * Transparent entries go first.
 */
export function sortExtracted(colors: readonly Rgba[], sort: ExtractSort): Rgba[] {
  if (sort === 'none') return colors.slice();
  const key = (c: Rgba): [number, number, number] => {
    const L = labOf(c).L;
    if (alpha(c) === 0) return [-2, 0, 0];
    const hsl = hueOf(c);
    const grey = hsl.s < 0.12 || hsl.l < 0.06 || hsl.l > 0.96;
    if (sort === 'hue') return [grey ? -1 : hsl.h, L, 0];
    const family = grey ? -1 : Math.floor(((hsl.h + 15) % 360) / 30);
    return [family, L, hsl.h];
  };
  const keyed = colors.map((c, i) => ({ c, k: key(c), i }));
  keyed.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2] || a.i - b.i);
  return keyed.map((e) => e.c);
}

export interface ExtractResult {
  colors: Rgba[];
  /** Unique colors in the (downsized) image, counted up to 257. */
  uniqueCount: number;
}

/** The whole pipeline: count, extract, merge, sort. `pixels` should already be downsized. */
export function extractPalette(pixels: Uint32Array, opts: ExtractOptions): ExtractResult {
  const cc = countColors(pixels, opts.ignoreTransparent);
  const n = Math.max(MIN_EXTRACT, Math.min(MAX_EXTRACT, Math.round(opts.count)));
  // Transparent is kept as its own entry, never averaged into colors.
  const tIdx = cc.colors.indexOf(0);
  const hasT = tIdx >= 0 && !opts.ignoreTransparent;
  const solid: ColorCount = {
    colors: cc.colors.filter((c) => c !== 0 || opts.ignoreTransparent),
    counts: cc.counts.filter((_, i) => cc.colors[i] !== 0 || opts.ignoreTransparent),
  };
  let colors: Rgba[];
  if (opts.method === 'exact') colors = exactColors(cc);
  else {
    const k = Math.max(1, n - (hasT ? 1 : 0));
    const found = opts.method === 'medianCut' ? medianCut(solid, k) : kmeansOklab(solid, k);
    colors = hasT ? [0, ...found] : found;
  }
  colors = sortExtracted(mergeNear(colors, opts.mergeDeltaE), opts.sort);
  return { colors, uniqueCount: Math.min(cc.colors.length, MAX_PALETTE_COLORS + 1) };
}
