import type { Rect } from './rect';

/**
 * Geometric transforms of floating pixels (Phase 6): move, scale, rotate, skew, flip,
 * perspective, mesh warp and bend. Pure, no DOM. Implemented from published descriptions only:
 *
 * - Every deformation is inverse mapped: each destination pixel centre is mapped back into the
 *   source and takes the nearest source pixel (nearest-neighbour, never blended), so every
 *   output color exists in the source and pixels stay exact.
 * - RotSprite (Xenowhirl, 2007): upscale the source 8x with Scale2x three times, rotate that
 *   with nearest sampling, then scale back down by 8 taking the centre sample. Sampling the 8x
 *   image at the inverse-mapped destination centre does all three steps at once.
 * - Scale2x / EPX (A. Mazzoleni, scale2x.it; E. Johnston's EPX): the published 4-rule expansion.
 * - Perspective: the projective map (homography) between the source rectangle and four corners,
 *   solved as the standard 8x8 linear system (Heckbert, "Fundamentals of Texture Mapping", 1989).
 * - Mesh warp: a grid of bilinear patches; each pixel is mapped back by inverting the bilinear
 *   patch (closed-form quadratic, as described by I. Quilez, "inverse bilinear interpolation").
 *
 * Results are "maps": for each destination pixel, the index of the source pixel it shows
 * (y * srcW + x), or -1. Applying a map to any image of the source size (RGBA pixels, palette
 * indices) copies values exactly.
 */

export interface Pt {
  x: number;
  y: number;
}

/** 2-D affine matrix: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/**
 * Affine transform of a w x h source placed at its selection bounds: scale (negative = flip),
 * rotation and skew about the source centre, then a translation. Angles in degrees.
 */
export interface AffineParams {
  kind: 'affine';
  /** Centre of the result in sprite px. */
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  angle: number;
  skewX: number;
  skewY: number;
}

/** Corners of the result (top-left, top-right, bottom-right, bottom-left), sprite px. */
export interface PerspectiveParams {
  kind: 'perspective';
  corners: [Pt, Pt, Pt, Pt];
}

/** Mesh of cols x rows control points (row-major) that the source grid maps onto, sprite px. */
export interface MeshParams {
  kind: 'mesh';
  cols: number;
  rows: number;
  pts: Pt[];
}

export type TransformParams = AffineParams | PerspectiveParams | MeshParams;

export const MAX_SKEW = 80;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Matrix mapping source-local coords (0..w, 0..h) to sprite coords. */
export function affineMatrix(p: AffineParams, w: number, h: number): Affine {
  // Order: centre the source, scale, skew, rotate, translate to (cx, cy).
  const kx = Math.tan(rad(Math.max(-MAX_SKEW, Math.min(MAX_SKEW, p.skewX))));
  const ky = Math.tan(rad(Math.max(-MAX_SKEW, Math.min(MAX_SKEW, p.skewY))));
  // Skew matrix [1 kx; ky 1] after scale [sx 0; 0 sy]: [sx kx*sy; ky*sx sy].
  const m00 = p.sx;
  const m01 = kx * p.sy;
  const m10 = ky * p.sx;
  const m11 = p.sy;
  const cos = Math.cos(rad(p.angle));
  const sin = Math.sin(rad(p.angle));
  const a = cos * m00 - sin * m10;
  const c = cos * m01 - sin * m11;
  const b = sin * m00 + cos * m10;
  const d = sin * m01 + cos * m11;
  const ox = -w / 2;
  const oy = -h / 2;
  return { a, b, c, d, e: a * ox + c * oy + p.cx, f: b * ox + d * oy + p.cy };
}

export function invertAffine(m: Affine): Affine | null {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) };
}

export const applyAffine = (m: Affine, x: number, y: number): Pt => ({
  x: m.a * x + m.c * y + m.e,
  y: m.b * x + m.d * y + m.f,
});

/** Identity placement of a source at `r`. */
export const identityParams = (r: Rect): AffineParams => ({
  kind: 'affine',
  cx: r.x + r.w / 2,
  cy: r.y + r.h / 2,
  sx: 1,
  sy: 1,
  angle: 0,
  skewX: 0,
  skewY: 0,
});

/** The four corners (TL, TR, BR, BL) of the transformed source rectangle. */
export function outlineOf(p: TransformParams, w: number, h: number): Pt[] {
  if (p.kind === 'perspective') return p.corners.map((c) => ({ ...c }));
  if (p.kind === 'mesh') {
    const at = (i: number, j: number) => p.pts[j * p.cols + i]!;
    const out: Pt[] = [];
    for (let i = 0; i < p.cols; i++) out.push(at(i, 0));
    for (let j = 1; j < p.rows; j++) out.push(at(p.cols - 1, j));
    for (let i = p.cols - 2; i >= 0; i--) out.push(at(i, p.rows - 1));
    for (let j = p.rows - 2; j > 0; j--) out.push(at(0, j));
    return out;
  }
  const m = affineMatrix(p, w, h);
  return [applyAffine(m, 0, 0), applyAffine(m, w, 0), applyAffine(m, w, h), applyAffine(m, 0, h)];
}

/** Destination rect covering the transformed source (whole pixels), unclipped. */
export function destRect(p: TransformParams, w: number, h: number): Rect {
  const pts = outlineOf(p, w, h);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of pts) {
    x0 = Math.min(x0, q.x);
    y0 = Math.min(y0, q.y);
    x1 = Math.max(x1, q.x);
    y1 = Math.max(y1, q.y);
  }
  const fx = Math.floor(x0 + 1e-6);
  const fy = Math.floor(y0 + 1e-6);
  return { x: fx, y: fy, w: Math.ceil(x1 - 1e-6) - fx, h: Math.ceil(y1 - 1e-6) - fy };
}

// ---------------------------------------------------------------------------------------------
// Scale2x on source positions (for RotSprite): equality compares the source colors.

const OUTSIDE = -1;

/**
 * One Scale2x pass over a map of source positions (w x h -> 2w x 2h). `colorOf` gives the
 * compared value of a position (positions outside the mask compare as their own value).
 * Edge neighbours are clamped to the pixel itself (as in the reference implementation).
 */
export function scale2xPositions(
  src: Int32Array,
  w: number,
  h: number,
  colorOf: (pos: number) => number,
): Int32Array {
  const out = new Int32Array(w * 2 * h * 2);
  const ow = w * 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const P = src[y * w + x]!;
      const A = y > 0 ? src[(y - 1) * w + x]! : P;
      const B = x < w - 1 ? src[y * w + x + 1]! : P;
      const C = x > 0 ? src[y * w + x - 1]! : P;
      const D = y < h - 1 ? src[(y + 1) * w + x]! : P;
      const cA = colorOf(A);
      const cB = colorOf(B);
      const cC = colorOf(C);
      const cD = colorOf(D);
      let e0 = P;
      let e1 = P;
      let e2 = P;
      let e3 = P;
      // Scale2x: B = up (A), H = down (D), D = left (C), F = right (B) in the reference names.
      if (cA !== cD && cC !== cB) {
        if (cC === cA) e0 = C;
        if (cA === cB) e1 = B;
        if (cC === cD) e2 = C;
        if (cD === cB) e3 = B;
      }
      const o = y * 2 * ow + x * 2;
      out[o] = e0;
      out[o + 1] = e1;
      out[o + ow] = e2;
      out[o + ow + 1] = e3;
    }
  }
  return out;
}

/** Max source area RotSprite handles (its 8x upscale needs 64x the memory). */
export const ROTSPRITE_MAX_AREA = 512 * 512;

/**
 * The 8x Scale2x upscale of a masked source as positions: (8w x 8h), each entry the source
 * position it shows (or -1 outside the mask).
 */
export function rotspriteUpscale(
  pixels: Uint32Array,
  mask: Uint8Array,
  w: number,
  h: number,
): Int32Array {
  let cur: Int32Array = new Int32Array(w * h);
  for (let i = 0; i < cur.length; i++) cur[i] = mask[i] ? i : OUTSIDE;
  // Outside-mask positions compare as a value no real color equals (colors are uint32).
  const colorOf = (pos: number) => (pos < 0 ? -1 : pixels[pos]!);
  let cw = w;
  let ch = h;
  for (let k = 0; k < 3; k++) {
    cur = scale2xPositions(cur, cw, ch, colorOf);
    cw *= 2;
    ch *= 2;
  }
  return cur;
}

// ---------------------------------------------------------------------------------------------
// Inverse maps.

/** Result of mapping: dest rect (sprite px) and per-pixel source positions (-1 = none). */
export interface TransformMap {
  rect: Rect;
  pos: Int32Array;
}

export interface MapSource {
  w: number;
  h: number;
  mask: Uint8Array;
  /** RotSprite only: the source colors (Scale2x compares them). */
  pixels?: Uint32Array;
  /** RotSprite only: precomputed rotspriteUpscale (cached by callers across previews). */
  up8?: Int32Array;
}

/** Inverse affine with nearest sampling, or RotSprite (src.up8 present). */
function mapAffine(p: AffineParams, src: MapSource, rect: Rect, pos: Int32Array): void {
  const inv = invertAffine(affineMatrix(p, src.w, src.h));
  if (!inv) return;
  const { w, h, mask, up8 } = src;
  const uw = w * 8;
  for (let y = 0; y < rect.h; y++) {
    const py = rect.y + y + 0.5;
    for (let x = 0; x < rect.w; x++) {
      const px = rect.x + x + 0.5;
      const u = inv.a * px + inv.c * py + inv.e;
      const v = inv.b * px + inv.d * py + inv.f;
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      let s: number;
      if (up8) {
        s = up8[Math.floor(v * 8) * uw + Math.floor(u * 8)]!;
      } else {
        const i = Math.floor(v) * w + Math.floor(u);
        s = mask[i] ? i : OUTSIDE;
      }
      pos[y * rect.w + x] = s;
    }
  }
}

/**
 * Homography mapping the 4 points `from` onto `to` (3x3, row-major, h33 = 1), solved by
 * Gaussian elimination with partial pivoting. null if degenerate.
 */
export function homography(from: readonly Pt[], to: readonly Pt[]): number[] | null {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]!;
    const { x: X, y: Y } = to[i]!;
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X]);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]);
  }
  for (let c = 0; c < 8; c++) {
    let best = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[best]![c]!)) best = r;
    if (Math.abs(A[best]![c]!) < 1e-10) return null;
    [A[c], A[best]] = [A[best]!, A[c]!];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = A[r]![c]! / A[c]![c]!;
      if (k === 0) continue;
      for (let k2 = c; k2 < 9; k2++) A[r]![k2]! -= k * A[c]![k2]!;
    }
  }
  const h = A.map((row, i) => row[8]! / row[i]!);
  return [...h, 1];
}

/** True if the quad (in order) is convex and not self-intersecting. */
export function isConvexQuad(q: readonly Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const c = q[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function mapPerspective(p: PerspectiveParams, src: MapSource, rect: Rect, pos: Int32Array): void {
  const { w, h, mask } = src;
  if (!isConvexQuad(p.corners)) return;
  const H = homography(p.corners, [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ]);
  if (!H) return;
  for (let y = 0; y < rect.h; y++) {
    const py = rect.y + y + 0.5;
    for (let x = 0; x < rect.w; x++) {
      const px = rect.x + x + 0.5;
      const z = H[6]! * px + H[7]! * py + H[8]!;
      if (Math.abs(z) < 1e-12) continue;
      const u = (H[0]! * px + H[1]! * py + H[2]!) / z;
      const v = (H[3]! * px + H[4]! * py + H[5]!) / z;
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const i = Math.floor(v) * w + Math.floor(u);
      if (mask[i]) pos[y * rect.w + x] = i;
    }
  }
}

const cross2 = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

/**
 * Inverse of the bilinear patch p(s, t) = a + (b - a) s + (d - a) t + (a - b + c - d) s t
 * (corners a = (0,0), b = (1,0), c = (1,1), d = (0,1)) at point (px, py). Writes (s, t) into
 * `out` and returns true when the point lies in the patch.
 */
export function invBilinear(px: number, py: number, a: Pt, b: Pt, c: Pt, d: Pt, out: Pt): boolean {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const fx = d.x - a.x;
  const fy = d.y - a.y;
  const gx = a.x - b.x + c.x - d.x;
  const gy = a.y - b.y + c.y - d.y;
  const hx = px - a.x;
  const hy = py - a.y;
  const k2 = cross2(gx, gy, fx, fy);
  const k1 = cross2(ex, ey, fx, fy) + cross2(hx, hy, gx, gy);
  const k0 = cross2(hx, hy, ex, ey);
  const solveS = (t: number) => {
    const dx = ex + gx * t;
    const dy = ey + gy * t;
    // Use the better-conditioned axis.
    return Math.abs(dx) > Math.abs(dy) ? (hx - fx * t) / dx : (hy - fy * t) / dy;
  };
  const EPS = 1e-9;
  const ok = (s: number, t: number) =>
    s >= -EPS && s <= 1 + EPS && t >= -EPS && t <= 1 + EPS && Number.isFinite(s);
  if (Math.abs(k2) < 1e-12) {
    if (Math.abs(k1) < 1e-12) return false;
    const t = -k0 / k1;
    const s = solveS(t);
    if (!ok(s, t)) return false;
    out.x = s;
    out.y = t;
    return true;
  }
  let disc = k1 * k1 - 4 * k0 * k2;
  if (disc < 0) return false;
  disc = Math.sqrt(disc);
  for (const t of [(-k1 - disc) / (2 * k2), (-k1 + disc) / (2 * k2)]) {
    const s = solveS(t);
    if (ok(s, t)) {
      out.x = s;
      out.y = t;
      return true;
    }
  }
  return false;
}

function mapMesh(p: MeshParams, src: MapSource, rect: Rect, pos: Int32Array): void {
  const { w, h, mask } = src;
  const { cols, rows, pts } = p;
  const cw = w / (cols - 1);
  const ch = h / (rows - 1);
  const st: Pt = { x: 0, y: 0 };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = pts[j * cols + i]!;
      const b = pts[j * cols + i + 1]!;
      const c = pts[(j + 1) * cols + i + 1]!;
      const d = pts[(j + 1) * cols + i]!;
      const x0 = Math.max(rect.x, Math.floor(Math.min(a.x, b.x, c.x, d.x)));
      const x1 = Math.min(rect.x + rect.w, Math.ceil(Math.max(a.x, b.x, c.x, d.x)));
      const y0 = Math.max(rect.y, Math.floor(Math.min(a.y, b.y, c.y, d.y)));
      const y1 = Math.min(rect.y + rect.h, Math.ceil(Math.max(a.y, b.y, c.y, d.y)));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const o = (y - rect.y) * rect.w + (x - rect.x);
          if (pos[o] !== OUTSIDE) continue; // first patch wins
          if (!invBilinear(x + 0.5, y + 0.5, a, b, c, d, st)) continue;
          const u = (i + st.x) * cw;
          const v = (j + st.y) * ch;
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const s = Math.floor(v) * w + Math.floor(u);
          if (mask[s]) pos[o] = s;
        }
      }
    }
  }
}

/**
 * Maps the masked source through `p` into its destination rect (unclipped). RotSprite is used
 * for affine transforms when src.up8 is given.
 */
export function transformMap(p: TransformParams, src: MapSource): TransformMap {
  const rect = destRect(p, src.w, src.h);
  const pos = new Int32Array(Math.max(0, rect.w) * Math.max(0, rect.h)).fill(OUTSIDE);
  if (rect.w <= 0 || rect.h <= 0) return { rect, pos };
  if (p.kind === 'affine') mapAffine(p, src, rect, pos);
  else if (p.kind === 'perspective') mapPerspective(p, src, rect, pos);
  else mapMesh(p, src, rect, pos);
  return { rect, pos };
}

/** True for transforms that only translate (and flip / scale by whole numbers). */
export function needsRotsprite(p: TransformParams): boolean {
  if (p.kind !== 'affine') return false;
  const a = ((p.angle % 90) + 90) % 90;
  return a !== 0 || p.skewX !== 0 || p.skewY !== 0;
}

// ---------------------------------------------------------------------------------------------
// Mesh helpers.

/** Regular cols x rows mesh over the rectangle r (no deformation). */
export function regularMesh(r: Rect, cols: number, rows: number): MeshParams {
  const pts: Pt[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      pts.push({ x: r.x + (r.w * i) / (cols - 1), y: r.y + (r.h * j) / (rows - 1) });
    }
  }
  return { kind: 'mesh', cols, rows, pts };
}

export const BEND_COLUMNS = 17;

/**
 * Bend / arc: the source's horizontal centre line becomes a circular arc of the same length,
 * bending `amount` percent of a half circle (-100..100; positive bends the ends down).
 * Vertical lines stay perpendicular to the arc. Returned as a mesh.
 */
export function bendMesh(r: Rect, amount: number): MeshParams {
  const cols = BEND_COLUMNS;
  const theta = (Math.max(-100, Math.min(100, amount)) / 100) * Math.PI;
  const mesh = regularMesh(r, cols, 2);
  if (Math.abs(theta) < 1e-6 || r.w <= 0) return mesh;
  const R = r.w / theta; // signed radius: arc length = r.w
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const pts: Pt[] = [];
  for (let j = 0; j < 2; j++) {
    const v = j === 0 ? -r.h / 2 : r.h / 2; // offset from the centre line
    for (let i = 0; i < cols; i++) {
      const u = (r.w * i) / (cols - 1) - r.w / 2;
      const phi = u / R;
      const rr = R - v;
      // Circle centre at (cx, cy + R): the centre line point u = 0 stays at (cx, cy).
      pts.push({ x: cx + rr * Math.sin(phi), y: cy + R - rr * Math.cos(phi) });
    }
  }
  return { kind: 'mesh', cols, rows: 2, pts };
}

// ---------------------------------------------------------------------------------------------
// Cleanup.

const N8 = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/** Per color: does the source have isolated pixels / L-corner pixels of that color? */
function artifactColors(px: Uint32Array, w: number, h: number) {
  const iso = new Set<number>();
  const corner = new Set<number>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = px[y * w + x]!;
      if (c >>> 24 === 0) continue;
      const k = classify(px, w, h, x, y);
      if (k === 'isolated') iso.add(c);
      else if (k === 'corner') corner.add(c);
    }
  }
  return { iso, corner };
}

const solid = (px: Uint32Array, w: number, h: number, x: number, y: number) =>
  x >= 0 && y >= 0 && x < w && y < h && px[y * w + x]! >>> 24 !== 0;

/**
 * 'isolated': no visible 8-neighbour. 'corner': exactly two visible 8-neighbours, one
 * horizontal and one vertical (the doubled pixel of an L-shaped step in a 1 px line).
 */
function classify(px: Uint32Array, w: number, h: number, x: number, y: number) {
  let n = 0;
  for (const [dx, dy] of N8) if (solid(px, w, h, x + dx, y + dy)) n++;
  if (n === 0) return 'isolated';
  if (n !== 2) return null;
  const hz = solid(px, w, h, x - 1, y) || solid(px, w, h, x + 1, y);
  const vt = solid(px, w, h, x, y - 1) || solid(px, w, h, x, y + 1);
  return hz && vt ? 'corner' : null;
}

/**
 * Optional cleanup after a deformation: removes stray single pixels and doubled pixels at the
 * corners of 1 px lines, but only of colors that had no such pixels in the source (so details
 * drawn on purpose, like a 1 px eye, are kept). Changes `out` (w x h) in place; positions in
 * `pos` are set to -1 for removed pixels. `src` is the source (masked) pixels.
 */
export function cleanupTransformed(
  out: Uint32Array,
  pos: Int32Array,
  w: number,
  h: number,
  src: Uint32Array,
  srcW: number,
  srcH: number,
): number {
  const { iso, corner } = artifactColors(src, srcW, srcH);
  let removed = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = out[i]!;
      if (c >>> 24 === 0) continue;
      const k = classify(out, w, h, x, y);
      if ((k === 'isolated' && !iso.has(c)) || (k === 'corner' && !corner.has(c))) {
        out[i] = 0;
        pos[i] = OUTSIDE;
        removed++;
      }
    }
  }
  return removed;
}

/** Copies source values through a map (RGBA pixels or palette indices); -1 gives `empty`. */
export function applyMap<T extends Uint32Array | Uint8Array>(
  map: TransformMap,
  src: T,
  out: T,
  empty = 0,
): T {
  const { pos } = map;
  for (let i = 0; i < pos.length; i++) {
    const s = pos[i]!;
    out[i] = s < 0 ? empty : src[s]!;
  }
  return out;
}

/** Exact flip / quarter-turn of a w x h buffer (canvas operations). Returns the new buffer. */
export function rotateFlip<T extends Uint32Array | Uint8Array>(
  src: T,
  w: number,
  h: number,
  op: 'flipH' | 'flipV' | 'cw' | 'ccw' | '180',
  make: (n: number) => T,
): T {
  const out = make(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = src[y * w + x]!;
      let o: number;
      if (op === 'flipH') o = y * w + (w - 1 - x);
      else if (op === 'flipV') o = (h - 1 - y) * w + x;
      else if (op === '180') o = (h - 1 - y) * w + (w - 1 - x);
      // Rotated buffers are h wide.
      else if (op === 'cw') o = x * h + (h - 1 - y);
      else o = (w - 1 - x) * h + y;
      out[o] = v;
    }
  }
  return out;
}
