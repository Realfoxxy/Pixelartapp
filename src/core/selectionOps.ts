import { colorsMatch, fillRegion, type FillOptions } from './floodFill';
import { bresenhamLine } from './line';
import { fillPolygon } from './polygon';
import type { Rect } from './rect';
import { noSelection, selectAll, selectionFromMask, type Selection } from './selection';
import { fillEllipse } from './shapes';

/**
 * Selection mask operations (Phase 6). Pure functions on sprite-sized 0/1 masks; no DOM.
 * Every function returns a new mask/selection and never changes its inputs.
 */

/** How a new shape combines with the current selection (toolbar toggles, no modifier keys). */
export const SELECT_MODES = ['replace', 'add', 'subtract', 'intersect'] as const;
export type SelectMode = (typeof SELECT_MODES)[number];

/**
 * Combines `shape` (sprite-sized 0/1 mask, owned by the result) with the current selection.
 * "No selection" counts as nothing selected here: Add = the shape, Subtract / Intersect = empty.
 */
export function combineSelection(
  prev: Selection,
  shape: Uint8Array,
  width: number,
  height: number,
  mode: SelectMode,
): Selection {
  if (shape.length !== width * height) throw new RangeError('mask size does not match sprite');
  const p = prev.mask;
  if (mode === 'replace') return selectionFromMask(shape, width, height);
  if (!p) return mode === 'add' ? selectionFromMask(shape, width, height) : noSelection();
  const n = width * height;
  if (mode === 'add') for (let i = 0; i < n; i++) shape[i] = shape[i]! | p[i]! ? 1 : 0;
  else if (mode === 'subtract') for (let i = 0; i < n; i++) shape[i] = p[i]! && !shape[i] ? 1 : 0;
  else for (let i = 0; i < n; i++) shape[i] = p[i]! && shape[i]! ? 1 : 0;
  return selectionFromMask(shape, width, height);
}

/** `out` cleared for reuse (live previews allocate nothing), or a new mask. */
function target(width: number, height: number, out?: Uint8Array): Uint8Array {
  if (!out || out.length !== width * height) return new Uint8Array(width * height);
  return out.fill(0);
}

/** Rectangle mask, clipped to the canvas. */
export function rectMask(width: number, height: number, r: Rect, out?: Uint8Array): Uint8Array {
  const mask = target(width, height, out);
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(width, r.x + r.w);
  const y1 = Math.min(height, r.y + r.h);
  for (let y = y0; y < y1; y++) if (x1 > x0) mask.fill(1, y * width + x0, y * width + x1);
  return mask;
}

function setSpan(mask: Uint8Array, width: number, height: number, y: number, a: number, b: number) {
  if (y < 0 || y >= height) return;
  const x0 = Math.max(0, a);
  const x1 = Math.min(width - 1, b);
  if (x1 >= x0) mask.fill(1, y * width + x0, y * width + x1 + 1);
}

/** Filled ellipse inscribed in `r` (the Ellipse tool's pixels), clipped to the canvas. */
export function ellipseMask(
  width: number,
  height: number,
  r: Rect,
  out?: Uint8Array,
): Uint8Array {
  const mask = target(width, height, out);
  if (r.w <= 0 || r.h <= 0) return mask;
  const minX = new Int32Array(r.h);
  const maxX = new Int32Array(r.h);
  fillEllipse(r, minX, maxX, (y, a, b) => setSpan(mask, width, height, y, a, b));
  return mask;
}

/**
 * Closed polygon through pixel centres (lasso and polygon selection): its inside (even-odd)
 * plus its outline, so thin and 1-px-wide shapes are still selected. Clipped to the canvas.
 */
export function polygonMask(
  width: number,
  height: number,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  n: number,
  out?: Uint8Array,
): Uint8Array {
  const mask = target(width, height, out);
  if (n <= 0) return mask;
  const plot = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height) mask[y * width + x] = 1;
  };
  if (n >= 3) {
    fillPolygon(xs, ys, n, height, new Float64Array(n), (y, a, b) =>
      setSpan(mask, width, height, y, Math.ceil(a), Math.floor(b)),
    );
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    bresenhamLine(xs[i]!, ys[i]!, xs[j]!, ys[j]!, plot);
  }
  return mask;
}

/** Magic wand: the bucket-fill region of (x, y) in `src` as a mask (null outside the canvas). */
export function magicWandMask(
  src: Uint32Array,
  width: number,
  height: number,
  x: number,
  y: number,
  opts: FillOptions,
): Uint8Array | null {
  const out = new Uint8Array(width * height);
  return fillRegion(src, width, height, x, y, opts, null, out) ? out : null;
}

/**
 * Select by color: every pixel of any image in `images` (all width x height) that matches
 * `color` within `tolerance` (0 = that exact color; all fully transparent pixels match each
 * other). Several images (frames) give the union.
 */
export function colorMask(
  images: readonly Uint32Array[],
  width: number,
  height: number,
  color: number,
  tolerance: number,
): Uint8Array {
  const n = width * height;
  const mask = new Uint8Array(n);
  const tol = Math.max(0, Math.min(255, Math.round(tolerance)));
  for (const px of images) {
    for (let i = 0; i < n; i++) if (!mask[i] && colorsMatch(px[i]!, color, tol)) mask[i] = 1;
  }
  return mask;
}

/** Pixels with any alpha (Select layer content). */
export function contentMask(pixels: Uint32Array): Uint8Array {
  const mask = new Uint8Array(pixels.length);
  for (let i = 0; i < pixels.length; i++) if (pixels[i]! >>> 24 !== 0) mask[i] = 1;
  return mask;
}

/** Invert: selected <-> unselected. No selection (= nothing chosen) inverts to everything. */
export function invertSelection(sel: Selection, width: number, height: number): Selection {
  if (!sel.mask) return selectAll(width, height);
  const m = new Uint8Array(width * height);
  for (let i = 0; i < m.length; i++) m[i] = sel.mask[i] ? 0 : 1;
  return selectionFromMask(m, width, height);
}

/** Shape of the grow / shrink step: square (Chebyshev distance) or circle (Euclidean). */
export type ModifyShape = 'square' | 'circle';
export const MAX_MODIFY_PX = 256;

/**
 * 1-D pass for square dilation: out[i] = 1 if a set pixel of `src` lies within `n` along the
 * line (stride `step`, `len` pixels, starting at `start`).
 */
function dilateLine(
  src: Uint8Array,
  out: Uint8Array,
  start: number,
  step: number,
  len: number,
  n: number,
): void {
  let last = -Infinity;
  for (let k = 0; k < len; k++) {
    if (src[start + k * step]) last = k;
    out[start + k * step] = k - last <= n ? 1 : 0;
  }
  last = Infinity;
  for (let k = len - 1; k >= 0; k--) {
    if (src[start + k * step]) last = k;
    if (last - k <= n) out[start + k * step] = 1;
  }
}

function dilateSquare(m: Uint8Array, width: number, height: number, n: number): Uint8Array {
  const rows = new Uint8Array(m.length);
  for (let y = 0; y < height; y++) dilateLine(m, rows, y * width, 1, width, n);
  const out = new Uint8Array(m.length);
  for (let x = 0; x < width; x++) dilateLine(rows, out, x, width, height, n);
  return out;
}

const INF = 1e20;

/**
 * Squared Euclidean distance transform of a 1-D function (Felzenszwalb & Huttenlocher,
 * "Distance Transforms of Sampled Functions", 2004): lower envelope of parabolas.
 */
function edt1d(f: Float64Array, len: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < len; q++) {
    let s: number;
    for (;;) {
      const p = v[k]!;
      s = (f[q]! + q * q - (f[p]! + p * p)) / (2 * q - 2 * p);
      if (s <= z[k]! && k > 0) k--;
      else break;
    }
    if (s <= z[k]!) {
      // k === 0 and the new parabola dominates everywhere.
      v[0] = q;
      z[0] = -INF;
      z[1] = INF;
      continue;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < len; q++) {
    while (z[k + 1]! < q) k++;
    const p = v[k]!;
    d[q] = (q - p) * (q - p) + f[p]!;
  }
}

/** Squared distance from every pixel to the nearest pixel where `target(i)` holds. */
function squaredDistance(
  width: number,
  height: number,
  target: (i: number) => boolean,
): Float64Array {
  const len = Math.max(width, height);
  const f = new Float64Array(len);
  const d = new Float64Array(len);
  const v = new Int32Array(len);
  const z = new Float64Array(len + 1);
  const g = new Float64Array(width * height);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = target(y * width + x) ? 0 : INF;
    edt1d(f, height, d, v, z);
    for (let y = 0; y < height; y++) g[y * width + x] = d[y]!;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = g[y * width + x]!;
    edt1d(f, width, d, v, z);
    for (let x = 0; x < width; x++) g[y * width + x] = d[x]!;
  }
  return g;
}

function dilateCircle(m: Uint8Array, width: number, height: number, n: number): Uint8Array {
  const dist = squaredDistance(width, height, (i) => m[i] !== 0);
  const out = new Uint8Array(m.length);
  const r2 = n * n;
  for (let i = 0; i < out.length; i++) out[i] = dist[i]! <= r2 ? 1 : 0;
  return out;
}

function dilate(m: Uint8Array, w: number, h: number, n: number, shape: ModifyShape) {
  return shape === 'square' ? dilateSquare(m, w, h, n) : dilateCircle(m, w, h, n);
}

/**
 * Erosion by `n`; pixels outside the canvas count as unselected, so a selection touching the
 * edge shrinks away from it too. Done as dilation of the complement on a 1-px padded grid.
 */
function erode(m: Uint8Array, w: number, h: number, n: number, shape: ModifyShape): Uint8Array {
  const pw = w + 2;
  const ph = h + 2;
  const inv = new Uint8Array(pw * ph).fill(1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) inv[(y + 1) * pw + x + 1] = m[y * w + x] ? 0 : 1;
  }
  // The padding sits 1 px outside the canvas: an edge pixel is 1 px from it, like from an
  // unselected neighbour. A pixel survives if no unselected pixel lies within n.
  const grown = dilate(inv, pw, ph, n, shape);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++)
      out[y * w + x] = m[y * w + x] && !grown[(y + 1) * pw + x + 1] ? 1 : 0;
  }
  return out;
}

const clampN = (n: number) => Math.max(0, Math.min(MAX_MODIFY_PX, Math.round(n)));

/** Grow the selection by `n` px. */
export function expandSelection(
  sel: Selection,
  width: number,
  height: number,
  n: number,
  shape: ModifyShape = 'square',
): Selection {
  const k = clampN(n);
  if (!sel.mask || k === 0) return sel;
  return selectionFromMask(dilate(sel.mask, width, height, k, shape), width, height);
}

/** Shrink the selection by `n` px (the canvas edge counts as outside). */
export function contractSelection(
  sel: Selection,
  width: number,
  height: number,
  n: number,
  shape: ModifyShape = 'square',
): Selection {
  const k = clampN(n);
  if (!sel.mask || k === 0) return sel;
  return selectionFromMask(erode(sel.mask, width, height, k, shape), width, height);
}

/** Border: a ring `n` px wide just inside the old edge (never grows past the selection). */
export function borderSelection(
  sel: Selection,
  width: number,
  height: number,
  n: number,
  shape: ModifyShape = 'square',
): Selection {
  const k = clampN(n);
  if (!sel.mask || k === 0) return sel;
  const inner = erode(sel.mask, width, height, k, shape);
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = sel.mask[i] && !inner[i] ? 1 : 0;
  return selectionFromMask(out, width, height);
}

/**
 * Magic wand / select by color job (runs on this thread or in the paint worker). `images` are
 * the sampled images (one per frame for the all-frames scope); the first one is the active
 * frame, where the tapped color is read.
 */
export interface SelectMaskRequest {
  kind: 'wand' | 'color';
  images: Uint32Array[];
  width: number;
  height: number;
  x: number;
  y: number;
  opts: FillOptions;
}

/** The new shape of a wand / color selection, or null if (x, y) is outside the canvas. */
export function computeSelectMask(req: SelectMaskRequest): Uint8Array | null {
  const { images, width, height, x, y } = req;
  if (x < 0 || y < 0 || x >= width || y >= height || images.length === 0) return null;
  if (req.kind === 'color') {
    return colorMask(images, width, height, images[0]![y * width + x]!, req.opts.tolerance);
  }
  let out: Uint8Array | null = null;
  for (const px of images) {
    const m = magicWandMask(px, width, height, x, y, req.opts);
    if (!m) continue;
    if (!out) out = m;
    else for (let i = 0; i < m.length; i++) out[i] = out[i]! | m[i]!;
  }
  return out;
}
