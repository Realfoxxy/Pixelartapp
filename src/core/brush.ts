export type BrushShape = 'square' | 'circle';

export const MIN_BRUSH_SIZE = 1;
export const MAX_BRUSH_SIZE = 64;

export interface Brush {
  /** Nominal size (1–64), as shown in the UI. */
  readonly size: number;
  readonly shape: BrushShape;
  /** Width and height of the mask in pixels (usually = size; circle size 2 is a 3x3 plus). */
  readonly span: number;
  /** span*span, row-major, 1 = painted. */
  readonly mask: Uint8Array;
  /** Pixels from the mask's top-left corner to its hot spot (the pixel under the pointer). */
  readonly offset: number;
}

/** One brush-size step (buttons, [ ] keys, Ctrl+wheel): rounds and clamps to 1–64. */
export function stepBrushSize(size: number, delta: number): number {
  return clampBrushSize(size + delta);
}

export function clampBrushSize(size: number): number {
  const n = Number.isFinite(size) ? Math.round(size) : MIN_BRUSH_SIZE;
  return Math.min(MAX_BRUSH_SIZE, Math.max(MIN_BRUSH_SIZE, n));
}

const cache = new Map<string, Brush>();

/**
 * Brush mask for a size (clamped to 1–64) and shape. Cached, so cheap to call per stroke.
 * Circle growth: 1 = one pixel, 2 = 3x3 plus (corners off), 3 = full 3x3, 4+ = the pixel
 * centres inside a circle of radius size/2 - 0.25. Square size n = full n x n.
 */
export function getBrush(size: number, shape: BrushShape): Brush {
  const n = clampBrushSize(size);
  const key = `${shape}${n}`;
  let brush = cache.get(key);
  if (brush) return brush;
  const span = shape === 'circle' && n === 2 ? 3 : n;
  const mask = new Uint8Array(span * span);
  if (shape === 'square' || n === 1 || n === 3) {
    mask.fill(1);
  } else if (n === 2) {
    mask.set([0, 1, 0, 1, 1, 1, 0, 1, 0]);
  } else {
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
  brush = { size: n, shape, span, mask, offset: Math.floor(span / 2) };
  cache.set(key, brush);
  return brush;
}
