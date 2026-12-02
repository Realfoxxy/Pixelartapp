import { alpha, packRgba, type Rgba } from './color';

/**
 * Ink modes: how a tool's color is written onto a pixel.
 * - simple: the color replaces the pixel exactly (straight alpha, no blending).
 * - alpha: the color is composited over the pixel (source-over, like layer blending).
 * - lockAlpha: paints only where the pixel is not fully transparent and keeps its alpha.
 * - shading: steps the pixel's color one place along a color ramp (dir +1 / -1); pixels whose
 *   color is not in the ramp stay unchanged. The tool color is ignored.
 */
export const INK_MODES = ['simple', 'alpha', 'lockAlpha', 'shading'] as const;
export type InkMode = (typeof INK_MODES)[number];

/** Max colors in a shading ramp. */
export const MAX_RAMP = 32;

/** Source-over of straight-alpha `src` onto `dst` (same rounding as layer flattening). */
export function compositeOver(dst: Rgba, src: Rgba): Rgba {
  const sa = alpha(src);
  if (sa === 0) return dst;
  const da = alpha(dst);
  if (sa === 255 || da === 0) return src;
  const dw = (da * (255 - sa)) / 255;
  const oa = sa + dw;
  const ch = (shift: number) =>
    Math.round((((src >>> shift) & 0xff) * sa + ((dst >>> shift) & 0xff) * dw) / oa);
  return packRgba(ch(0), ch(8), ch(16), Math.round(oa));
}

/** Mixes the color's RGB into a non-transparent pixel by the color's alpha; keeps the pixel alpha. */
export function lockAlphaMix(dst: Rgba, src: Rgba): Rgba {
  const da = alpha(dst);
  if (da === 0) return dst;
  const sa = alpha(src);
  const ch = (shift: number) => {
    const d = (dst >>> shift) & 0xff;
    return Math.round(d + ((((src >>> shift) & 0xff) - d) * sa) / 255);
  };
  return packRgba(ch(0), ch(8), ch(16), da);
}

/** The ramp color one step from `dst` in direction `dir`; `dst` itself if not in the ramp. */
export function shade(dst: Rgba, ramp: readonly Rgba[], dir: 1 | -1): Rgba {
  for (let i = 0; i < ramp.length; i++) {
    if (ramp[i] !== dst) continue;
    const j = Math.min(ramp.length - 1, Math.max(0, i + dir));
    return ramp[j]!;
  }
  return dst;
}

/** New value of a pixel whose value at stroke start was `base`. Pure. */
export function applyInk(
  base: Rgba,
  color: Rgba,
  ink: InkMode,
  ramp: readonly Rgba[],
  dir: 1 | -1,
): Rgba {
  switch (ink) {
    case 'simple':
      return color;
    case 'alpha':
      return compositeOver(base, color);
    case 'lockAlpha':
      return lockAlphaMix(base, color);
    case 'shading':
      return shade(base, ramp, dir);
  }
}
