import type { PixelImage } from '../core/image';
import { encodePng, type PngRowSource } from './png';

export const MIN_EXPORT_SCALE = 1;
export const MAX_EXPORT_SCALE = 64;
/** Max output width/height: keeps exports inside what image viewers and engines can open. */
export const MAX_EXPORT_SIDE = 16384;

export const isValidExportScale = (w: number, h: number, scale: number): boolean =>
  Number.isInteger(scale) &&
  scale >= MIN_EXPORT_SCALE &&
  scale <= MAX_EXPORT_SCALE &&
  w * scale <= MAX_EXPORT_SIDE &&
  h * scale <= MAX_EXPORT_SIDE;

/** Largest allowed scale for a w x h image. */
export const maxExportScale = (w: number, h: number): number =>
  Math.max(1, Math.min(MAX_EXPORT_SCALE, Math.floor(MAX_EXPORT_SIDE / Math.max(w, h))));

/**
 * Integer nearest-neighbour upscale by pixel replication, one output row at a time
 * (a scaled source row is built once and reused for its `scale` output rows).
 */
export function scaledRowSource(image: PixelImage, scale: number): PngRowSource {
  const outW = image.width * scale;
  const row32 = new Uint32Array(outW);
  const row8 = new Uint8Array(row32.buffer);
  let built = -1;
  return {
    width: outW,
    height: image.height * scale,
    row(y) {
      const sy = Math.floor(y / scale);
      if (sy !== built) {
        const src = image.pixels;
        const base = sy * image.width;
        for (let x = 0, o = 0; x < image.width; x++, o += scale) {
          row32.fill(src[base + x]!, o, o + scale);
        }
        built = sy;
      }
      return row8;
    },
  };
}

/** PNG of `image` scaled by `scale` (1–64). Transparency and exact pixel values preserved. */
export function exportScaledPng(image: PixelImage, scale: number): Promise<Uint8Array> {
  if (!isValidExportScale(image.width, image.height, scale)) {
    throw new RangeError(`invalid export scale ${scale} for ${image.width}x${image.height}`);
  }
  return encodePng(scaledRowSource(image, scale));
}
