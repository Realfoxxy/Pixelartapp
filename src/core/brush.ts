export type BrushShape = 'square' | 'circle';

export const MIN_BRUSH_SIZE = 1;
export const MAX_BRUSH_SIZE = 64;

export interface Brush {
  readonly size: number;
  readonly shape: BrushShape;
  /** size*size, 1 = painted. */
  readonly mask: Uint8Array;
  /** Pixels from the brush's top-left corner to its hot spot. */
  readonly offset: number;
}

const cache = new Map<string, Brush>();

/** Brush mask for a size (clamped to 1–64) and shape. Cached, so cheap to call per stroke. */
export function getBrush(size: number, shape: BrushShape): Brush {
  const n = Math.min(MAX_BRUSH_SIZE, Math.max(MIN_BRUSH_SIZE, Math.round(size)));
  const key = `${shape}${n}`;
  let brush = cache.get(key);
  if (brush) return brush;
  const mask = new Uint8Array(n * n);
  if (shape === 'square' || n <= 2) {
    mask.fill(1);
  } else {
    // Pixel centres inside a circle of radius n/2 - 0.25 (gives the classic 3px "plus").
    const c = n / 2;
    const r = c - 0.25;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x + 0.5 - c;
        const dy = y + 0.5 - c;
        if (dx * dx + dy * dy <= r * r) mask[y * n + x] = 1;
      }
    }
  }
  brush = { size: n, shape, mask, offset: Math.floor(n / 2) };
  cache.set(key, brush);
  return brush;
}
