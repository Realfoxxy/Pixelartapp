/**
 * Bresenham's line algorithm (integer-only, all octants). Calls `plot` for every pixel from
 * (x0, y0) to (x1, y1) inclusive, in order, with no gaps. Allocates nothing.
 */
export function bresenhamLine(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  plot: (x: number, y: number) => void,
): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    plot(x, y);
    if (x === x1 && y === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** Snap directions for lines: every 15°, plus the pixel-art ratios 2:1 and 1:2 (exact steps). */
const SNAP_DIRS: { x: number; y: number; exact: boolean }[] = (() => {
  const dirs: { x: number; y: number; exact: boolean }[] = [];
  for (let deg = 0; deg < 360; deg += 15) {
    const a = (deg * Math.PI) / 180;
    const x = Math.round(Math.cos(a) * 1e9) / 1e9;
    const y = Math.round(Math.sin(a) * 1e9) / 1e9;
    // 0°, 45°, 90°, ... are exact integer directions too (1:0, 1:1).
    const exact = deg % 45 === 0;
    dirs.push(exact ? { x: Math.sign(x), y: Math.sign(y), exact } : { x, y, exact });
  }
  for (const sx of [1, -1]) {
    for (const sy of [1, -1]) {
      dirs.push({ x: 2 * sx, y: sy, exact: true }, { x: sx, y: 2 * sy, exact: true });
    }
  }
  return dirs;
})();

/**
 * Angle snap for a line from (x0, y0) towards (x1, y1): the end point moves to the nearest
 * direction in 15° steps or the pixel-art ratios 1:1, 2:1 and 1:2. A 2:1 / 1:2 line spans a whole
 * number of steps (k*2 x k pixels), so it has perfectly even 2-pixel steps. Allocates nothing.
 */
export function snapLineEnd(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  out: { x: number; y: number },
): void {
  const vx = x1 - x0;
  const vy = y1 - y0;
  out.x = x1;
  out.y = y1;
  if (vx === 0 && vy === 0) return;
  const vlen = Math.hypot(vx, vy);
  let best = SNAP_DIRS[0]!;
  let bestCos = -2;
  for (const d of SNAP_DIRS) {
    const c = (vx * d.x + vy * d.y) / (vlen * Math.hypot(d.x, d.y));
    if (c > bestCos + 1e-12) {
      bestCos = c;
      best = d;
    }
  }
  if (best.exact) {
    const k = Math.round((vx * best.x + vy * best.y) / (best.x * best.x + best.y * best.y));
    // A 2:1 line of k steps covers 2k x k pixels: its end is one pixel short of k * (2, 1).
    const ratio = Math.abs(best.x) === 2 || Math.abs(best.y) === 2;
    const kk = ratio ? Math.max(1, k) : k;
    out.x = x0 + kk * best.x - (ratio ? Math.sign(best.x) : 0);
    out.y = y0 + kk * best.y - (ratio ? Math.sign(best.y) : 0);
  } else {
    const t = vx * best.x + vy * best.y;
    out.x = x0 + Math.round(t * best.x);
    out.y = y0 + Math.round(t * best.y);
  }
}
