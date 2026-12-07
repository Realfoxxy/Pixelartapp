import { alpha, TRANSPARENT, type Rgba } from './color';
import { compositeRegion, viewPixel } from './composite';
import type { Sprite } from './sprite';

/**
 * Eyedropper: the exact straight-alpha color shown at (x, y) in `frame` (visible layers
 * composited, no premultiplication; reference layers only with `includeReference`). A fully
 * transparent pixel picks TRANSPARENT (0,0,0,0). Returns null outside the canvas.
 */
export function pickColor(
  sprite: Sprite,
  frame: number,
  x: number,
  y: number,
  includeReference = false,
): Rgba | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 0 || y < 0 || x >= sprite.width || y >= sprite.height) return null;
  const c = includeReference
    ? viewPixel(sprite, frame, x, y)
    : compositeRegion(sprite, frame, { x, y, w: 1, h: 1 }).pixels[0]!;
  return alpha(c) === 0 ? TRANSPARENT : c;
}
