import type { Rect } from './rect';

/**
 * Rectangle of a shape drag from (x0, y0) to (x1, y1), both inclusive.
 * fromCenter: (x0, y0) is the centre (the size is then always odd).
 * square: width = height (the larger of the two drag extents).
 */
export function dragRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  fromCenter: boolean,
  square: boolean,
  out: Rect,
): Rect {
  let dx = x1 - x0;
  let dy = y1 - y0;
  if (square) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx < 0 ? -s : s;
    dy = dy < 0 ? -s : s;
  }
  if (fromCenter) {
    const hx = Math.abs(dx);
    const hy = Math.abs(dy);
    out.x = x0 - hx;
    out.y = y0 - hy;
    out.w = 2 * hx + 1;
    out.h = 2 * hy + 1;
  } else {
    out.x = Math.min(x0, x0 + dx);
    out.y = Math.min(y0, y0 + dy);
    out.w = Math.abs(dx) + 1;
    out.h = Math.abs(dy) + 1;
  }
  return out;
}

/** Outline of a rectangle; every pixel once. */
export function plotRect(r: Rect, plot: (x: number, y: number) => void): void {
  if (r.w <= 0 || r.h <= 0) return;
  const x1 = r.x + r.w - 1;
  const y1 = r.y + r.h - 1;
  for (let x = r.x; x <= x1; x++) plot(x, r.y);
  if (y1 !== r.y) for (let x = r.x; x <= x1; x++) plot(x, y1);
  for (let y = r.y + 1; y < y1; y++) {
    plot(r.x, y);
    if (x1 !== r.x) plot(x1, y);
  }
}

/**
 * Pixel-art ellipse inscribed in the inclusive box (x0, y0)–(x1, y1): A. Zingl's integer
 * rasterizer ("A Rasterizing Algorithm for Drawing Curves", 2012), which handles even and odd
 * sizes exactly and gives clean, symmetric outlines. May plot a pixel more than once.
 */
export function plotEllipse(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  plot: (x: number, y: number) => void,
): void {
  let a = Math.abs(x1 - x0);
  const b = Math.abs(y1 - y0);
  if (a <= 1 || b <= 1) {
    // 1 or 2 px thin: the ellipse is the whole box.
    plotRect({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: a + 1, h: b + 1 }, plot);
    return;
  }
  let b1 = b & 1;
  let dx = 4 * (1 - a) * b * b;
  let dy = 4 * (b1 + 1) * a * a;
  let err = dx + dy + b1 * a * a;
  if (x0 > x1) {
    x0 = x1;
    x1 += a;
  }
  if (y0 > y1) y0 = y1;
  y0 += (b + 1) >> 1;
  y1 = y0 - b1;
  a *= 8 * a;
  b1 = 8 * b * b;
  do {
    plot(x1, y0);
    plot(x0, y0);
    plot(x0, y1);
    plot(x1, y1);
    const e2 = 2 * err;
    if (e2 <= dy) {
      y0++;
      y1--;
      dy += a;
      err += dy;
    }
    if (e2 >= dx || 2 * err > dy) {
      x0++;
      x1--;
      dx += b1;
      err += dx;
    }
  } while (x0 <= x1);
  while (y0 - y1 < b) {
    // Flat ellipses (width 1 or 2) stop early: finish the tips.
    plot(x0 - 1, y0);
    plot(x1 + 1, y0++);
    plot(x0 - 1, y1);
    plot(x1 + 1, y1--);
  }
}

/**
 * Filled ellipse in the inclusive box: calls span(y, xa, xb) once per row with the outline's
 * leftmost and rightmost pixel. `minX`/`maxX` are scratch arrays of at least the box height.
 */
export function fillEllipse(
  r: Rect,
  minX: Int32Array,
  maxX: Int32Array,
  span: (y: number, xa: number, xb: number) => void,
): void {
  if (r.w <= 0 || r.h <= 0) return;
  minX.fill(0x7fffffff, 0, r.h);
  maxX.fill(-0x80000000, 0, r.h);
  plotEllipse(r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, (x, y) => {
    const i = y - r.y;
    if (i < 0 || i >= r.h) return;
    if (x < minX[i]!) minX[i] = x;
    if (x > maxX[i]!) maxX[i] = x;
  });
  for (let i = 0; i < r.h; i++) if (minX[i]! <= maxX[i]!) span(r.y + i, minX[i]!, maxX[i]!);
}
