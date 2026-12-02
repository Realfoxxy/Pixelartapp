import { hsvToRgb } from '../../core/color';

/*
 * Painters for the color UI. They write exact RGBA bytes into an ImageData buffer, which is
 * shown on a 2D <canvas>: forced/auto dark mode recolors CSS backgrounds but never canvas
 * content. No allocations here (they run on every color change while dragging).
 */

/** Checkerboard tones (same as the viewport/UI checker). */
const CHECK_LIGHT = 0xd6;
const CHECK_DARK = 0xa8;

/** Scratch for the hue's channel fractions (0–1), reused by paintSv. */
const hueFrac = new Float64Array(3);

function set(r: number, g: number, b: number): void {
  hueFrac[0] = r;
  hueFrac[1] = g;
  hueFrac[2] = b;
}

/** Fractional (unrounded) channels of the fully saturated, full-value color of `h`. */
function hueFractions(h: number): void {
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((hh % 2) - 1);
  if (hh < 1) set(1, x, 0);
  else if (hh < 2) set(x, 1, 0);
  else if (hh < 3) set(0, 1, x);
  else if (hh < 4) set(0, x, 1);
  else if (hh < 5) set(x, 0, 1);
  else set(1, 0, x);
}

/**
 * Saturation (x, 0 → 1) / value (y, 1 → 0) square for hue `h`. The first and last pixel
 * columns/rows are exactly s = 0 / 1 and v = 1 / 0, so the corners are white, the pure hue
 * and black. Each pixel equals hsvToRgb({h, s, v}) of its position.
 */
export function paintSv(data: Uint8ClampedArray, w: number, h: number, hue: number): void {
  hueFractions(hue);
  const fr = hueFrac[0]!,
    fg = hueFrac[1]!,
    fb = hueFrac[2]!;
  const sx = w > 1 ? 1 / (w - 1) : 0;
  const sy = h > 1 ? 1 / (h - 1) : 0;
  let i = 0;
  for (let y = 0; y < h; y++) {
    const v = 1 - y * sy;
    for (let x = 0; x < w; x++) {
      const s = x * sx;
      // hsvToRgb: (c * f + m) * 255 with c = v·s, m = v − c  →  v · (1 − s + s·f) · 255
      data[i] = Math.round(v * (1 - s + s * fr) * 255);
      data[i + 1] = Math.round(v * (1 - s + s * fg) * 255);
      data[i + 2] = Math.round(v * (1 - s + s * fb) * 255);
      data[i + 3] = 255;
      i += 4;
    }
  }
}

/** Hue strip, left (0°, red) to right (360°, red). Depends only on the size. */
export function paintHue(data: Uint8ClampedArray, w: number, h: number): void {
  const sx = w > 1 ? 360 / (w - 1) : 0;
  for (let x = 0; x < w; x++) {
    const [r, g, b] = hsvToRgb({ h: x * sx, s: 1, v: 1 });
    for (let y = 0, i = x * 4; y < h; y++, i += w * 4) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
}

/**
 * Color (r, g, b) over a checkerboard of `cell`-pixel squares. Opacity is `a` (0–255), or,
 * when `a` < 0, a ramp from 0 (left) to 255 (right) for the alpha bar. An opaque color is
 * written exactly.
 */
export function paintOverChecker(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a: number,
  cell: number,
): void {
  const c = Math.max(1, Math.round(cell));
  const ramp = a < 0;
  const sx = w > 1 ? 1 / (w - 1) : 0;
  let i = 0;
  for (let y = 0; y < h; y++) {
    const rowOdd = Math.floor(y / c) & 1;
    for (let x = 0; x < w; x++) {
      const t = ramp ? x * sx : a / 255;
      const k = ((Math.floor(x / c) & 1) ^ rowOdd) === 0 ? CHECK_LIGHT : CHECK_DARK;
      data[i] = Math.round(r * t + k * (1 - t));
      data[i + 1] = Math.round(g * t + k * (1 - t));
      data[i + 2] = Math.round(b * t + k * (1 - t));
      data[i + 3] = 255;
      i += 4;
    }
  }
}
