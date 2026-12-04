import type { PixelImage } from './image';

/**
 * Nearest-neighbour downscale so the longer side is at most `max` px (never upscales), keeping
 * the aspect ratio. Exact source colors (layer thumbnails).
 */
export function thumbnail(img: PixelImage, max: number): PixelImage {
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * s));
  const h = Math.max(1, Math.round(img.height * s));
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / w));
      out[y * w + x] = img.pixels[sy * img.width + sx]!;
    }
  }
  return { width: w, height: h, pixels: out };
}
