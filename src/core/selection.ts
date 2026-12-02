import { emptyRect, isEmptyRect, type Rect } from './rect';

/**
 * The active selection of a document: a per-pixel mask (sprite-sized, 0 = outside, 1 = inside)
 * plus its bounding box. `mask === null` means "no selection" = the whole canvas.
 * Invariant: a non-null mask has a non-empty `bounds` and is 0 everywhere outside `bounds`.
 */
export interface Selection {
  readonly mask: Uint8Array | null;
  readonly bounds: Rect;
}

export const noSelection = (): Selection => ({ mask: null, bounds: emptyRect() });

/** Bounding box of the non-zero mask pixels (empty rect if none). */
export function maskBounds(mask: Uint8Array, width: number, height: number): Rect {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? emptyRect() : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Wraps a mask as a Selection; an all-zero mask becomes "no selection". Takes ownership of `mask`. */
export function selectionFromMask(mask: Uint8Array, width: number, height: number): Selection {
  if (mask.length !== width * height) throw new RangeError('mask size does not match sprite');
  const bounds = maskBounds(mask, width, height);
  return isEmptyRect(bounds) ? noSelection() : { mask, bounds };
}

/** Rectangular selection, clipped to the canvas. */
export function rectSelection(width: number, height: number, r: Rect): Selection {
  const mask = new Uint8Array(width * height);
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(width, r.x + r.w);
  const y1 = Math.min(height, r.y + r.h);
  for (let y = y0; y < y1; y++) mask.fill(1, y * width + x0, y * width + x1);
  return selectionFromMask(mask, width, height);
}

export const selectAll = (width: number, height: number): Selection =>
  rectSelection(width, height, { x: 0, y: 0, w: width, h: height });

/** True if (x, y) is inside the canvas and inside the selection (or there is no selection). */
export function isSelected(
  sel: Selection,
  width: number,
  height: number,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  return sel.mask === null || sel.mask[y * width + x] !== 0;
}

/** Copies the bytes inside `r` out of a width-wide byte buffer. */
export function readMaskRect(src: Uint8Array, width: number, r: Rect): Uint8Array {
  const out = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) {
    const start = (r.y + y) * width + r.x;
    out.set(src.subarray(start, start + r.w), y * r.w);
  }
  return out;
}

/** Writes `data` (r.w * r.h bytes) into a width-wide byte buffer at `r`. */
export function writeMaskRect(dst: Uint8Array, width: number, r: Rect, data: Uint8Array): void {
  for (let y = 0; y < r.h; y++) {
    dst.set(data.subarray(y * r.w, (y + 1) * r.w), (r.y + y) * width + r.x);
  }
}
