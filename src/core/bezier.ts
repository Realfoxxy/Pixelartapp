import type { PathBuffer } from './path';

/**
 * Cubic Bezier from p0 to p3 with control points p1, p2, appended to `out` as an 8-connected
 * pixel path (samples rounded to pixels, joined with Bresenham lines). Allocates nothing.
 */
export function cubicBezierPath(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  out: PathBuffer,
): void {
  const len =
    Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
  // At least one sample per pixel of control-polygon length: consecutive samples are at most
  // about one pixel apart, so the joining lines stay short and follow the curve.
  const steps = Math.max(1, Math.ceil(len * 2));
  out.lineTo(x0, y0);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    out.lineTo(
      Math.round(a * x0 + b * x1 + c * x2 + d * x3),
      Math.round(a * y0 + b * y1 + c * y2 + d * y3),
    );
  }
}
