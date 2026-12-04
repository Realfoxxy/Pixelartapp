import { toGray, type Rgba } from './color';
import type { PixelImage } from './image';
import { NearestColor } from './palette';
import type { Rect } from './rect';
import { remapPixels, type DitherMethod } from './remap';
import type { ColorMode } from './sprite';

/** Palette color of an index (indices past the palette's end show as transparent). */
export const colorOfIndex = (colors: readonly Rgba[], i: number): Rgba =>
  i < colors.length ? colors[i]! : 0;

/** Writes the palette colors of `image.indices` into its RGBA pixels (inside `rect`, or all). */
export function renderIndexed(image: PixelImage, colors: readonly Rgba[], rect?: Rect): void {
  const idx = image.indices;
  if (!idx) return;
  const { width, pixels } = image;
  const r = rect ?? { x: 0, y: 0, w: width, h: image.height };
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let i = y * width + r.x, end = i + r.w; i < end; i++)
      pixels[i] = colorOfIndex(colors, idx[i]!);
  }
}

/**
 * Makes an Indexed image consistent again after its RGBA pixels inside `rect` were painted:
 * pixels whose RGBA still equals their index's color keep that index (so duplicates in the
 * palette stay apart); changed pixels get the nearest palette entry (`hint` first when it is an
 * exact match, e.g. the swatch the user picked) and are snapped to that color.
 * Returns true if any pixel had to be snapped (its RGBA changed).
 */
export function conformIndexed(
  image: PixelImage,
  rect: Rect,
  colors: readonly Rgba[],
  near: NearestColor,
  hint = -1,
): boolean {
  const idx = image.indices;
  if (!idx || colors.length === 0) return false;
  const { width, pixels } = image;
  const hintColor = hint >= 0 && hint < colors.length ? colors[hint]! : -1;
  let snapped = false;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let i = y * width + rect.x, end = i + rect.w; i < end; i++) {
      const c = pixels[i]!;
      if (colorOfIndex(colors, idx[i]!) === c) continue;
      const k = c === hintColor ? hint : Math.max(0, near.index(c));
      idx[i] = k;
      const p = colors[k]!;
      if (p !== c) {
        pixels[i] = p;
        snapped = true;
      }
    }
  }
  return snapped;
}

/** Grayscale mode: turns every pixel inside `rect` grey (luma, alpha kept). True if any changed. */
export function conformGray(image: PixelImage, rect: Rect): boolean {
  const { width, pixels } = image;
  let changed = false;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let i = y * width + rect.x, end = i + rect.w; i < end; i++) {
      const g = toGray(pixels[i]!);
      if (g !== pixels[i]) {
        pixels[i] = g;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Converts one image to another color mode, returning a NEW image (the input is untouched).
 * To Indexed: nearest palette color, optionally dithered. To Grayscale: luma. To RGBA: the
 * indices are dropped, colors kept.
 */
export function convertImage(
  image: PixelImage,
  to: ColorMode,
  colors: readonly Rgba[],
  dither: DitherMethod,
): PixelImage {
  const { width, height } = image;
  if (to === 'indexed') {
    const { pixels, indices } = remapPixels(image.pixels, width, height, colors, dither);
    return { width, height, pixels, indices };
  }
  const pixels = image.pixels.slice();
  const out: PixelImage = { width, height, pixels };
  if (to === 'grayscale') conformGray(out, { x: 0, y: 0, w: width, h: height });
  return out;
}
