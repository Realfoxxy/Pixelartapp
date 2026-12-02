import { createImage, type PixelImage } from './image';
import type { Rect } from './rect';
import { getCel, type Sprite } from './sprite';

/**
 * Composites the visible layers of one frame, bottom to top, with straight-alpha "normal"
 * (source-over) blending and layer opacity. A single fully opaque layer is copied exactly.
 * (Blend modes come with layers in Phase 4.)
 */
export function flattenFrame(sprite: Sprite, frame: number): PixelImage {
  return flattenRegion(sprite, frame, { x: 0, y: 0, w: sprite.width, h: sprite.height });
}

/** Same as flattenFrame for the sprite-space rect `r` only (r must lie inside the canvas). */
export function flattenRegion(sprite: Sprite, frame: number, r: Rect): PixelImage {
  const out = createImage(r.w, r.h);
  const dst = new Uint8Array(out.pixels.buffer);
  let first = true;
  for (const layer of sprite.layers) {
    if (!layer.visible || layer.opacity === 0) continue;
    const cel = getCel(sprite, layer.id, frame);
    if (!cel) continue;
    // The lowest opaque layer is copied verbatim, so values (even RGB of alpha-0 pixels) round-trip.
    const copy = first && layer.opacity === 255;
    first = false;
    const src = new Uint8Array(cel.image.pixels.buffer, cel.image.pixels.byteOffset);
    const op = layer.opacity;
    const x0 = Math.max(r.x, cel.x);
    const y0 = Math.max(r.y, cel.y);
    const x1 = Math.min(r.x + r.w, cel.x + cel.image.width);
    const y1 = Math.min(r.y + r.h, cel.y + cel.image.height);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const s = ((y - cel.y) * cel.image.width + (x - cel.x)) * 4;
        const d = ((y - r.y) * r.w + (x - r.x)) * 4;
        if (copy) {
          out.pixels[d >> 2] = cel.image.pixels[s >> 2]!;
          continue;
        }
        const sa = op === 255 ? src[s + 3]! : Math.round((src[s + 3]! * op) / 255);
        if (sa === 0) continue;
        const da = dst[d + 3]!;
        if (sa === 255 || da === 0) {
          dst[d] = src[s]!;
          dst[d + 1] = src[s + 1]!;
          dst[d + 2] = src[s + 2]!;
          dst[d + 3] = sa;
          continue;
        }
        const dw = (da * (255 - sa)) / 255;
        const oa = sa + dw;
        for (let c = 0; c < 3; c++)
          dst[d + c] = Math.round((src[s + c]! * sa + dst[d + c]! * dw) / oa);
        dst[d + 3] = Math.round(oa);
      }
    }
  }
  return out;
}
