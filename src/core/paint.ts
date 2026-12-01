import type { Brush } from './brush';
import type { Rgba } from './color';
import type { PixelImage } from './image';
import { unionInto, type Rect } from './rect';

/**
 * Stamps `brush` centred on (cx, cy), writing `color` exactly (replace, straight alpha).
 * Pixels where `mask` is 0 are never touched (selection clipping; mask has the image's size,
 * null = whole image). The touched area is unioned into `dirty`. Allocates nothing.
 */
export function stampBrush(
  image: PixelImage,
  cx: number,
  cy: number,
  brush: Brush,
  color: Rgba,
  mask: Uint8Array | null,
  dirty: Rect,
): void {
  const { width, height, pixels } = image;
  const n = brush.size;
  const left = cx - brush.offset;
  const top = cy - brush.offset;
  const x0 = Math.max(0, left);
  const y0 = Math.max(0, top);
  const x1 = Math.min(width, left + n);
  const y1 = Math.min(height, top + n);
  if (x0 >= x1 || y0 >= y1) return;
  const bm = brush.mask;
  for (let y = y0; y < y1; y++) {
    const row = y * width;
    const brow = (y - top) * n - left;
    for (let x = x0; x < x1; x++) {
      if (bm[brow + x] === 0) continue;
      const i = row + x;
      if (mask !== null && mask[i] === 0) continue;
      pixels[i] = color;
    }
  }
  unionInto(dirty, x0, y0, x1 - x0, y1 - y0);
}
