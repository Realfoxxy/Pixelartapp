import {
  affineMatrix,
  applyAffine,
  bendMesh,
  homography,
  identityParams,
  invertAffine,
  isConvexQuad,
  MAX_SKEW,
  outlineOf,
  regularMesh,
  type AffineParams,
  type MeshParams,
  type Pt,
  type TransformParams,
} from '../core/transform';
import type { Floating } from './floating';

/**
 * Interactive transform of floating pixels: modes, handles and drags. Pure state logic on a
 * Floating (no DOM); the Transform tool turns pointer events into these calls.
 */
export const TRANSFORM_MODES = ['scale', 'skew', 'perspective', 'warp', 'bend'] as const;
export type TransformMode = (typeof TRANSFORM_MODES)[number];

/** Per-floating UI state of the transform. */
export interface TransformState {
  mode: TransformMode;
  /** Last affine placement (scale / rotate / skew); other modes start from it. */
  affine: AffineParams;
  /** Bend amount, -100..100 (% of a half circle). */
  bend: number;
  grid: 3 | 4;
}

const states = new WeakMap<Floating, TransformState>();

export function transformState(fl: Floating): TransformState {
  let s = states.get(fl);
  if (!s) {
    const p = fl.params;
    s = {
      mode: 'scale',
      affine: p.kind === 'affine' ? p : identityParams(fl.bounds),
      bend: 0,
      grid: 3,
    };
    states.set(fl, s);
  }
  return s;
}

/** Forward projective map of source-local point (u, v) onto the perspective corners. */
function perspectivePoint(corners: readonly Pt[], w: number, h: number, u: number, v: number): Pt {
  const H = homography(
    [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ],
    corners,
  );
  if (!H) return { x: corners[0]!.x, y: corners[0]!.y };
  const z = H[6]! * u + H[7]! * v + H[8]!;
  return { x: (H[0]! * u + H[1]! * v + H[2]!) / z, y: (H[3]! * u + H[4]! * v + H[5]!) / z };
}

/** Warp mesh matching the current placement (affine or perspective) on a g x g grid. */
function meshFrom(fl: Floating, g: number): MeshParams {
  const p = fl.params;
  const { w, h } = fl;
  const pts: Pt[] = [];
  for (let j = 0; j < g; j++) {
    for (let i = 0; i < g; i++) {
      const u = (w * i) / (g - 1);
      const v = (h * j) / (g - 1);
      if (p.kind === 'perspective') pts.push(perspectivePoint(p.corners, w, h, u, v));
      else {
        const a = p.kind === 'affine' ? p : transformState(fl).affine;
        pts.push(applyAffine(affineMatrix(a, w, h), u, v));
      }
    }
  }
  return { kind: 'mesh', cols: g, rows: g, pts };
}

/** Axis-aligned rect of the affine placement ignoring rotation/skew (the bend's base). */
function bendBase(a: AffineParams, w: number, h: number) {
  const bw = Math.abs(a.sx) * w;
  const bh = Math.abs(a.sy) * h;
  return { x: a.cx - bw / 2, y: a.cy - bh / 2, w: bw, h: bh };
}

/** Switches the transform mode, keeping the current shape where the new mode can show it. */
export function setTransformMode(fl: Floating, mode: TransformMode): void {
  const s = transformState(fl);
  if (s.mode === mode) return;
  const p = fl.params;
  if (p.kind === 'affine') s.affine = p;
  if (mode === 'scale' || mode === 'skew') fl.setParams(s.affine);
  else if (mode === 'perspective') {
    const src = p.kind === 'mesh' ? s.affine : p;
    const c = outlineOf(src, fl.w, fl.h);
    fl.setParams({ kind: 'perspective', corners: [c[0]!, c[1]!, c[2]!, c[3]!] });
  } else if (mode === 'warp') fl.setParams(meshFrom(fl, s.grid));
  else fl.setParams(bendMesh(bendBase(s.affine, fl.w, fl.h), s.bend));
  s.mode = mode;
}

export function setWarpGrid(fl: Floating, g: 3 | 4): void {
  const s = transformState(fl);
  if (s.grid === g) return;
  s.grid = g;
  if (s.mode === 'warp') {
    // Rebuild from the undeformed placement (a different grid cannot keep the old points).
    fl.setParams(s.affine);
    fl.setParams(meshFrom(fl, g));
  }
}

export function setBend(fl: Floating, amount: number): void {
  const s = transformState(fl);
  s.bend = Math.max(-100, Math.min(100, Math.round(amount)));
  if (s.mode === 'bend') fl.setParams(bendMesh(bendBase(s.affine, fl.w, fl.h), s.bend));
}

/** Changes the affine placement (scale / skew modes): angle, skew, scale, flips. */
export function patchAffine(fl: Floating, patch: Partial<Omit<AffineParams, 'kind'>>): void {
  const s = transformState(fl);
  const base = fl.params.kind === 'affine' ? fl.params : s.affine;
  const next: AffineParams = { ...base, ...patch };
  next.skewX = Math.max(-MAX_SKEW, Math.min(MAX_SKEW, next.skewX));
  next.skewY = Math.max(-MAX_SKEW, Math.min(MAX_SKEW, next.skewY));
  s.affine = next;
  if (fl.params.kind === 'affine') fl.setParams(next);
}

/** Mirrors the result horizontally or vertically (every mode). */
export function flipFloating(fl: Floating, axis: 'h' | 'v'): void {
  const p = fl.params;
  if (p.kind === 'affine') {
    patchAffine(fl, axis === 'h' ? { sx: -p.sx } : { sy: -p.sy });
    return;
  }
  if (p.kind === 'perspective') {
    const [a, b, c, d] = p.corners;
    fl.setParams({
      kind: 'perspective',
      corners: axis === 'h' ? [b, a, d, c] : [d, c, b, a],
    });
    return;
  }
  const pts: Pt[] = [];
  for (let j = 0; j < p.rows; j++) {
    for (let i = 0; i < p.cols; i++) {
      const si = axis === 'h' ? p.cols - 1 - i : i;
      const sj = axis === 'v' ? p.rows - 1 - j : j;
      pts.push(p.pts[sj * p.cols + si]!);
    }
  }
  fl.setParams({ ...p, pts });
}

// ---------------------------------------------------------------------------------------------
// Handles.

export type HandleKind = 'corner' | 'edge' | 'rotate' | 'point';

export interface Handle {
  kind: HandleKind;
  /** corner: 0..3 (TL, TR, BR, BL); edge: 0..3 (top, right, bottom, left); point: mesh index. */
  index: number;
  x: number;
  y: number;
}

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Handles of the current mode (sprite px, at pixel corners). `rotateOffset` in sprite px. */
export function handlesOf(fl: Floating, rotateOffset: number): Handle[] {
  const s = transformState(fl);
  const p = fl.params;
  const out: Handle[] = [];
  if (p.kind === 'mesh') {
    if (s.mode === 'warp') p.pts.forEach((q, i) => out.push({ kind: 'point', index: i, ...q }));
    return out;
  }
  const c = outlineOf(p, fl.w, fl.h);
  if (s.mode === 'perspective' || s.mode === 'scale') {
    c.forEach((q, i) => out.push({ kind: 'corner', index: i, x: q.x, y: q.y }));
  }
  if (s.mode === 'scale' || s.mode === 'skew') {
    for (let i = 0; i < 4; i++)
      out.push({ kind: 'edge', index: i, ...mid(c[i]!, c[(i + 1) % 4]!) });
  }
  if (s.mode === 'scale') {
    // Above the top edge, along its outward normal.
    const t = mid(c[0]!, c[1]!);
    const ctr = mid(c[0]!, c[2]!);
    let nx = t.x - ctr.x;
    let ny = t.y - ctr.y;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    out.push({ kind: 'rotate', index: 0, x: t.x + nx * rotateOffset, y: t.y + ny * rotateOffset });
  }
  return out;
}

/** Point-in-polygon (even-odd) for the transformed outline. */
export function insideOutline(fl: Floating, x: number, y: number): boolean {
  const poly = outlineOf(fl.params, fl.w, fl.h);
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------------------------
// Drags.

export interface TransformDrag {
  move(x: number, y: number): void;
}

const CORNERS: Pt[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
/** Edge handle -> [source point (unit), axis it scales]. */
const EDGES: [Pt, 'x' | 'y'][] = [
  [{ x: 0.5, y: 0 }, 'y'],
  [{ x: 1, y: 0.5 }, 'x'],
  [{ x: 0.5, y: 1 }, 'y'],
  [{ x: 0, y: 0.5 }, 'x'],
];

function translate(p: TransformParams, dx: number, dy: number): TransformParams {
  if (p.kind === 'affine') return { ...p, cx: p.cx + dx, cy: p.cy + dy };
  if (p.kind === 'perspective') {
    const c = p.corners.map((q) => ({ x: q.x + dx, y: q.y + dy }));
    return { kind: 'perspective', corners: [c[0]!, c[1]!, c[2]!, c[3]!] };
  }
  return { ...p, pts: p.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })) };
}

/** Moves the whole floating content by whole pixels (Move tool, nudge buttons). */
export function translateFloating(fl: Floating, dx: number, dy: number): void {
  fl.setParams(translate(fl.params, dx, dy));
  const s = transformState(fl);
  s.affine = { ...s.affine, cx: s.affine.cx + dx, cy: s.affine.cy + dy };
}

/** Whole-pixel size: keeps |s * n| an integer (at least 1 px), sign kept. */
function snapScale(s: number, n: number): number {
  const px = Math.max(1, Math.round(Math.abs(s * n)));
  return ((s < 0 ? -1 : 1) * px) / n;
}

/**
 * Starts a drag at (x, y) (sprite px): on a handle within `grab` px, else inside the outline
 * (move), else outside in Scale mode (rotate around the centre). Returns null if nothing.
 */
export function beginTransformDrag(
  fl: Floating,
  x: number,
  y: number,
  grab: number,
  rotateOffset: number,
): TransformDrag | null {
  const s = transformState(fl);
  const start = fl.params;
  let best: Handle | null = null;
  let bestD = grab;
  for (const h of handlesOf(fl, rotateOffset)) {
    // The pointer is a pixel; its centre is compared with handles at pixel corners.
    const d = Math.hypot(h.x - (x + 0.5), h.y - (y + 0.5));
    if (d < bestD || (best === null && d === bestD)) {
      best = h;
      bestD = d;
    }
  }
  const w = fl.w;
  const h = fl.h;
  if (best && start.kind === 'affine') {
    const m0 = affineMatrix(start, w, h);
    const inv = invertAffine(m0);
    if (!inv) return null;
    const ctr = applyAffine(m0, w / 2, h / 2);
    if (best.kind === 'rotate') {
      const a0 = Math.atan2(y - ctr.y, x - ctr.x);
      return {
        move(px, py) {
          const a = Math.atan2(py - ctr.y, px - ctr.x);
          let deg = start.angle + ((a - a0) * 180) / Math.PI;
          deg = Math.round(deg);
          const near15 = Math.round(deg / 15) * 15;
          if (Math.abs(deg - near15) <= 2) deg = near15;
          patchAffine(fl, { angle: ((deg % 360) + 360) % 360 });
        },
      };
    }
    if (s.mode === 'skew' && best.kind === 'edge') {
      const idx = best.index;
      const l0 = applyAffine(inv, x, y);
      return {
        move(px, py) {
          const l = applyAffine(inv, px, py);
          if (idx === 0 || idx === 2) {
            const sign = idx === 2 ? 1 : -1;
            const d = (l.x - l0.x) * start.sx * sign;
            const deg = (Math.atan2(d, (h / 2) * Math.abs(start.sy)) * 180) / Math.PI;
            patchAffine(fl, { skewX: Math.round(start.skewX + deg) });
          } else {
            const sign = idx === 1 ? 1 : -1;
            const d = (l.y - l0.y) * start.sy * sign;
            const deg = (Math.atan2(d, (w / 2) * Math.abs(start.sx)) * 180) / Math.PI;
            patchAffine(fl, { skewY: Math.round(start.skewY + deg) });
          }
        },
      };
    }
    // Scale: corner (both axes) or edge (one axis); the opposite point stays put.
    const unit = best.kind === 'corner' ? CORNERS[best.index]! : EDGES[best.index]![0];
    const axes = best.kind === 'corner' ? 'xy' : EDGES[best.index]![1];
    const C = { x: unit.x * w, y: unit.y * h };
    const O = { x: (1 - unit.x) * w, y: (1 - unit.y) * h };
    const fixed = applyAffine(m0, O.x, O.y);
    return {
      move(px, py) {
        const l = applyAffine(inv, px + 0.5, py + 0.5);
        let sx = start.sx;
        let sy = start.sy;
        if (axes.includes('x') && C.x !== O.x)
          sx = snapScale((start.sx * (l.x - O.x)) / (C.x - O.x), w);
        if (axes.includes('y') && C.y !== O.y)
          sy = snapScale((start.sy * (l.y - O.y)) / (C.y - O.y), h);
        const probe: AffineParams = { ...start, sx, sy, cx: 0, cy: 0 };
        const at = applyAffine(affineMatrix(probe, w, h), O.x, O.y);
        patchAffine(fl, { sx, sy, cx: fixed.x - at.x, cy: fixed.y - at.y });
      },
    };
  }
  if (best && start.kind === 'perspective' && best.kind === 'corner') {
    const k = best.index;
    const c0 = start.corners[k]!;
    return {
      move(px, py) {
        const corners = start.corners.map((q) => ({ ...q })) as [Pt, Pt, Pt, Pt];
        corners[k] = { x: c0.x + px - x, y: c0.y + py - y };
        // A folded quad has no sensible picture: keep the last valid one.
        if (isConvexQuad(corners)) fl.setParams({ kind: 'perspective', corners });
      },
    };
  }
  if (best && start.kind === 'mesh' && best.kind === 'point') {
    const k = best.index;
    const p0 = start.pts[k]!;
    return {
      move(px, py) {
        const pts = start.pts.slice();
        pts[k] = { x: p0.x + px - x, y: p0.y + py - y };
        fl.setParams({ ...start, pts });
      },
    };
  }
  if (insideOutline(fl, x + 0.5, y + 0.5) || s.mode !== 'scale' || start.kind !== 'affine') {
    // Move (whole pixels).
    let lx = x;
    let ly = y;
    return {
      move(px, py) {
        if (px === lx && py === ly) return;
        translateFloating(fl, px - lx, py - ly);
        lx = px;
        ly = py;
      },
    };
  }
  // Outside the box in Scale mode: rotate around the centre.
  const m0 = affineMatrix(start, w, h);
  const ctr = applyAffine(m0, w / 2, h / 2);
  const a0 = Math.atan2(y - ctr.y, x - ctr.x);
  return {
    move(px, py) {
      const a = Math.atan2(py - ctr.y, px - ctr.x);
      const deg = Math.round(start.angle + ((a - a0) * 180) / Math.PI);
      patchAffine(fl, { angle: ((deg % 360) + 360) % 360 });
    },
  };
}

/** Undeformed regular warp mesh for tests and resets. */
export const undeformedMesh = (fl: Floating, g: 3 | 4): MeshParams => regularMesh(fl.bounds, g, g);
