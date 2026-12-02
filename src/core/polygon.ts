/**
 * Scanline fill of a closed polygon with vertices at pixel centres (even-odd rule). Calls
 * span(y, xa, xb) for each inside run, clipped to rows [0, height). `cross` is scratch space
 * for at least n numbers. The outline itself is not guaranteed to be covered: draw it too.
 */
export function fillPolygon(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  n: number,
  height: number,
  cross: Float64Array,
  span: (y: number, xa: number, xb: number) => void,
): void {
  if (n < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minY = Math.min(minY, ys[i]!);
    maxY = Math.max(maxY, ys[i]!);
  }
  const y0 = Math.max(0, minY);
  const y1 = Math.min(height - 1, maxY);
  for (let y = y0; y <= y1; y++) {
    let k = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = ys[i]!;
      const yj = ys[j]!;
      // Half-open rule: an edge counts for rows in [min, max), so vertices are not doubled.
      if (yi <= y === yj <= y) continue;
      const xi = xs[i]!;
      cross[k++] = xi + ((y - yi) * (xs[j]! - xi)) / (yj - yi);
    }
    // Insertion sort: k is tiny for typical shapes.
    for (let a = 1; a < k; a++) {
      const v = cross[a]!;
      let b = a - 1;
      while (b >= 0 && cross[b]! > v) {
        cross[b + 1] = cross[b]!;
        b--;
      }
      cross[b + 1] = v;
    }
    for (let a = 0; a + 1 < k; a += 2) {
      const xa = Math.ceil(cross[a]!);
      const xb = Math.floor(cross[a + 1]!);
      if (xa <= xb) span(y, xa, xb);
    }
  }
}
