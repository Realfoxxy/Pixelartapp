/** Integer rectangle in pixel coordinates. Empty when w or h <= 0. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const emptyRect = (): Rect => ({ x: 0, y: 0, w: 0, h: 0 });
export const isEmptyRect = (r: Rect): boolean => r.w <= 0 || r.h <= 0;

/** Grows `target` in place to include the rect (x, y, w, h). No allocation. */
export function unionInto(target: Rect, x: number, y: number, w: number, h: number): void {
  if (w <= 0 || h <= 0) return;
  if (isEmptyRect(target)) {
    target.x = x;
    target.y = y;
    target.w = w;
    target.h = h;
    return;
  }
  const x2 = Math.max(target.x + target.w, x + w);
  const y2 = Math.max(target.y + target.h, y + h);
  target.x = Math.min(target.x, x);
  target.y = Math.min(target.y, y);
  target.w = x2 - target.x;
  target.h = y2 - target.y;
}

/** Clips `r` in place to [0, width) x [0, height). */
export function clipInto(r: Rect, width: number, height: number): void {
  const x1 = Math.max(0, r.x);
  const y1 = Math.max(0, r.y);
  const x2 = Math.min(width, r.x + r.w);
  const y2 = Math.min(height, r.y + r.h);
  r.x = x1;
  r.y = y1;
  r.w = Math.max(0, x2 - x1);
  r.h = Math.max(0, y2 - y1);
}
