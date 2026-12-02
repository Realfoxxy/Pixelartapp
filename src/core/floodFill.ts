import { emptyRect, type Rect } from './rect';

export interface FillOptions {
  /** true: only the connected area; false: every matching pixel of the canvas (global). */
  contiguous: boolean;
  /** 0–255: max difference per channel (R, G, B, A) from the start color. */
  tolerance: number;
  /** 4: edges only; 8: also diagonal neighbours. */
  connectivity: 4 | 8;
}

/** Two colors match if every channel differs by <= tol; all fully transparent pixels match. */
export function colorsMatch(a: number, b: number, tol: number): boolean {
  if (a === b) return true;
  const aa = a >>> 24;
  const ba = b >>> 24;
  if (aa === 0 && ba === 0) return true;
  if (tol === 0) return false;
  return (
    Math.abs((a & 0xff) - (b & 0xff)) <= tol &&
    Math.abs(((a >>> 8) & 0xff) - ((b >>> 8) & 0xff)) <= tol &&
    Math.abs(((a >>> 16) & 0xff) - ((b >>> 16) & 0xff)) <= tol &&
    Math.abs(aa - ba) <= tol
  );
}

/**
 * The fill region of a bucket click at (x, y): pixels of `src` (width x height) matching the
 * start color, inside the selection `sel` (null = whole canvas). Contiguous mode uses a scanline
 * span fill (no recursion; stack grows on the heap). Writes 1 into `out` (width*height, must be
 * zeroed) for region pixels and returns their bounds, or null if (x, y) is outside the canvas or
 * the selection: the fill never crosses the selection border.
 */
export function fillRegion(
  src: Uint32Array,
  width: number,
  height: number,
  x: number,
  y: number,
  opts: FillOptions,
  sel: Uint8Array | null,
  out: Uint8Array,
): Rect | null {
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  if (sel && sel[y * width + x] === 0) return null;
  const target = src[y * width + x]!;
  const tol = Math.max(0, Math.min(255, Math.round(opts.tolerance)));
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const can = (i: number) =>
    out[i] === 0 && (sel === null || sel[i] !== 0) && colorsMatch(src[i]!, target, tol);

  if (!opts.contiguous) {
    for (let py = 0; py < height; py++) {
      for (let px = 0, i = py * width; px < width; px++, i++) {
        if (!can(i)) continue;
        out[i] = 1;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        maxY = py;
      }
    }
  } else {
    let stack = new Int32Array(256);
    let sp = 0;
    const push = (px: number, py: number) => {
      if (sp + 2 > stack.length) {
        const s = new Int32Array(stack.length * 2);
        s.set(stack);
        stack = s;
      }
      stack[sp++] = px;
      stack[sp++] = py;
    };
    const diag = opts.connectivity === 8 ? 1 : 0;
    push(x, y);
    while (sp > 0) {
      const py = stack[--sp]!;
      const px = stack[--sp]!;
      const row = py * width;
      if (!can(row + px)) continue;
      let l = px;
      while (l > 0 && can(row + l - 1)) l--;
      let r = px;
      while (r < width - 1 && can(row + r + 1)) r++;
      out.fill(1, row + l, row + r + 1);
      if (l < minX) minX = l;
      if (r > maxX) maxX = r;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      const sx0 = Math.max(0, l - diag);
      const sx1 = Math.min(width - 1, r + diag);
      for (let ny = py - 1; ny <= py + 1; ny += 2) {
        if (ny < 0 || ny >= height) continue;
        const nrow = ny * width;
        let inRun = false;
        for (let nx = sx0; nx <= sx1; nx++) {
          if (can(nrow + nx)) {
            if (!inRun) push(nx, ny);
            inRun = true;
          } else {
            inRun = false;
          }
        }
      }
    }
  }
  if (maxX < 0) return emptyRect();
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}
