import { blendPixel } from './blend';
import type { Rgba } from './color';
import { colorOfIndex } from './colorMode';
import { bytesOf, createImage, type PixelImage } from './image';

/**
 * Pixel helpers for layer operations. They never modify their inputs (layer operations keep the
 * old images for undo) and always return new images. Indexed images: `transparent` is the
 * palette index used for empty pixels and `colors` the active palette.
 */

export interface IndexedInfo {
  colors: readonly Rgba[];
  transparent: number;
}

/** An empty image (transparent, or the transparent index in Indexed mode). */
export function blankImage(width: number, height: number, ix?: IndexedInfo): PixelImage {
  const img = createImage(width, height);
  if (!ix) return img;
  const indices = new Uint8Array(width * height).fill(ix.transparent);
  img.pixels.fill(colorOfIndex(ix.colors, ix.transparent));
  return { ...img, indices };
}

export const cloneImage = (img: PixelImage): PixelImage => ({
  width: img.width,
  height: img.height,
  pixels: img.pixels.slice(),
  ...(img.indices ? { indices: img.indices.slice() } : {}),
});

/** The pixels of `img` inside `mask` (null = all); everything else empty. */
export function copyMasked(img: PixelImage, mask: Uint8Array | null, ix?: IndexedInfo): PixelImage {
  if (!mask) return cloneImage(img);
  const out = blankImage(img.width, img.height, ix);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    out.pixels[i] = img.pixels[i]!;
    if (out.indices && img.indices) out.indices[i] = img.indices[i]!;
  }
  return out;
}

/** A copy of `img` with the pixels inside `mask` (null = all) made empty. */
export function clearMasked(
  img: PixelImage,
  mask: Uint8Array | null,
  ix?: IndexedInfo,
): PixelImage {
  if (!mask) return blankImage(img.width, img.height, ix);
  const out = cloneImage(img);
  const empty = ix ? colorOfIndex(ix.colors, ix.transparent) : 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    out.pixels[i] = empty;
    if (out.indices && ix) out.indices[i] = ix.transparent;
  }
  return out;
}

/**
 * `upper` blended onto a copy of `lower` with the upper layer's opacity and blend mode
 * (blendModeCode), only inside `mask` (null = everywhere). Same-size images. Indexed results
 * must be conformed to the palette by the caller.
 */
export function mergeImages(
  lower: PixelImage,
  upper: PixelImage,
  opacity: number,
  mode: number,
  mask: Uint8Array | null,
): PixelImage {
  const out = cloneImage(lower);
  const dst = bytesOf(out);
  const src = bytesOf(upper);
  for (let i = 0; i < out.pixels.length; i++) {
    if (mask && !mask[i]) continue;
    const s = i * 4;
    blendPixel(dst, s, src[s]!, src[s + 1]!, src[s + 2]!, src[s + 3]!, opacity, mode);
  }
  return out;
}

/** `img` composited over an opaque `color` (Convert to background). */
export function overOpaque(img: PixelImage, color: Rgba): PixelImage {
  const out = createImage(img.width, img.height);
  out.pixels.fill(color | 0xff000000);
  const dst = bytesOf(out);
  const src = bytesOf(img);
  for (let i = 0; i < out.pixels.length; i++) {
    const s = i * 4;
    blendPixel(dst, s, src[s]!, src[s + 1]!, src[s + 2]!, src[s + 3]!, 255, 0);
  }
  return out;
}

/** True if every pixel is fully transparent. */
export function isImageEmpty(img: PixelImage): boolean {
  for (let i = 0; i < img.pixels.length; i++) if (img.pixels[i]! >>> 24 !== 0) return false;
  return true;
}
