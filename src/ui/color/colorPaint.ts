import { hsvToRgb } from '../../core/color';

/*
 * Painters for the color UI. They write exact RGBA bytes into an ImageData buffer, which is
 * shown on a 2D <canvas>: forced/auto dark mode recolors CSS backgrounds but never canvas
 * content. No allocations here (they run on every color change while dragging).
 */

/** Checkerboard tones (same as the viewport/UI checker). */
export const CHECK_LIGHT = 0xd6;
export const CHECK_DARK = 0xa8;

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

/** Writes color c (packed straight RGBA) over the checker at byte index i. */
function put(data: Uint8ClampedArray, i: number, c: number, k: number): void {
  const t = (c >>> 24) / 255;
  data[i] = Math.round((c & 0xff) * t + k * (1 - t));
  data[i + 1] = Math.round(((c >>> 8) & 0xff) * t + k * (1 - t));
  data[i + 2] = Math.round(((c >>> 16) & 0xff) * t + k * (1 - t));
  data[i + 3] = 255;
}

const checkTone = (x: number, y: number, c: number) =>
  ((Math.floor(x / c) & 1) ^ (Math.floor(y / c) & 1)) === 0 ? CHECK_LIGHT : CHECK_DARK;

/** Horizontal gradient: column x shows colorAt(x / (w - 1)) over a checkerboard. */
export function paintGradient(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  colorAt: (t: number) => number,
  cell: number,
): void {
  const c = Math.max(1, Math.round(cell));
  const sx = w > 1 ? 1 / (w - 1) : 0;
  for (let x = 0; x < w; x++) {
    const col = colorAt(x * sx);
    for (let y = 0, i = x * 4; y < h; y++, i += w * 4) put(data, i, col, checkTone(x, y, c));
  }
}

/** Equal-width bands of the colors, left to right (palette preview strips). */
export function paintStrip(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  colors: readonly number[],
  cell: number,
): void {
  const c = Math.max(1, Math.round(cell));
  const n = Math.max(1, colors.length);
  for (let x = 0; x < w; x++) {
    const col = colors.length ? colors[Math.min(n - 1, Math.floor((x * n) / w))]! : 0;
    for (let y = 0, i = x * 4; y < h; y++, i += w * 4) put(data, i, col, checkTone(x, y, c));
  }
}

export interface SwatchGridLayout {
  /** Device pixels. */
  cell: number;
  gap: number;
  cols: number;
}

/** Index of the swatch at device position (x, y), or -1 (gap or past the end). */
export function swatchAt(l: SwatchGridLayout, count: number, x: number, y: number): number {
  const pitch = l.cell + l.gap;
  const col = Math.floor(x / pitch);
  const row = Math.floor(y / pitch);
  if (col < 0 || row < 0 || col >= l.cols) return -1;
  if (x - col * pitch >= l.cell || y - row * pitch >= l.cell) return -1;
  const i = row * l.cols + col;
  return i < count ? i : -1;
}

/** Insertion point (0..count) for a drop at (x, y): before the swatch under the pointer's half. */
export function dropIndexAt(l: SwatchGridLayout, count: number, x: number, y: number): number {
  const pitch = l.cell + l.gap;
  const row = Math.max(0, Math.floor(y / pitch));
  const col = Math.max(0, Math.min(l.cols, Math.round(x / pitch)));
  return Math.max(0, Math.min(count, row * l.cols + col));
}

/**
 * Palette swatch grid. Gaps stay transparent (the themed panel shows through). Selected
 * swatches get a black-and-white ring (visible on any color), `marked` (the current color) a
 * corner tab, and `drop` (>= 0) an insertion bar.
 */
export function paintSwatchGrid(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  l: SwatchGridLayout,
  colors: readonly number[],
  selected: Uint8Array,
  marked: number,
  drop: number,
  checkCell: number,
): void {
  data.fill(0);
  const pitch = l.cell + l.gap;
  const ring = Math.max(2, Math.round(l.cell / 16));
  const c = Math.max(1, Math.round(checkCell));
  const px = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  };
  for (let n = 0; n < colors.length; n++) {
    const x0 = (n % l.cols) * pitch;
    const y0 = Math.floor(n / l.cols) * pitch;
    const col = colors[n]!;
    for (let y = 0; y < l.cell && y0 + y < h; y++) {
      for (let x = 0; x < l.cell && x0 + x < w; x++) {
        put(data, ((y0 + y) * w + x0 + x) * 4, col, checkTone(x, y, c));
      }
    }
    if (selected[n]) {
      for (let y = 0; y < l.cell; y++) {
        for (let x = 0; x < l.cell; x++) {
          const d = Math.min(x, y, l.cell - 1 - x, l.cell - 1 - y);
          if (d < ring) px(x0 + x, y0 + y, 0, 0, 0);
          else if (d < ring * 2) px(x0 + x, y0 + y, 255, 255, 255);
        }
      }
    }
    if (n === marked) {
      const s = Math.max(6, Math.round(l.cell / 3));
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s - y; x++) {
          const edge = x === 0 || y === 0 || x === s - y - 1;
          if (edge) px(x0 + x, y0 + y, 0, 0, 0);
          else px(x0 + x, y0 + y, 255, 255, 255);
        }
      }
    }
  }
  if (drop >= 0) {
    const x0 = (drop % l.cols) * pitch - Math.ceil(l.gap / 2) - 2;
    const y0 = Math.floor(drop / l.cols) * pitch;
    for (let y = -2; y < l.cell + 2; y++) {
      for (let x = 0; x < 5; x++) {
        const edge = x === 0 || x === 4;
        px(x0 + x, y0 + y, edge ? 255 : 0, edge ? 255 : 0, edge ? 255 : 0);
      }
    }
  }
}
