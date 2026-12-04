/**
 * Colors are straight (non-premultiplied) RGBA, packed into one uint32.
 *
 * All supported browsers are little-endian, so a Uint32 pixel 0xAABBGGRR is stored in memory as
 * bytes [R, G, B, A]. A Uint8Array view of a pixel buffer is therefore plain RGBA8 and can be
 * uploaded to WebGL or encoded to PNG without conversion.
 *
 * This file is the ONLY place where pixels are packed or unpacked. Never pack by hand elsewhere.
 */
export type Rgba = number;

export const TRANSPARENT: Rgba = 0;

export function packRgba(r: number, g: number, b: number, a: number): Rgba {
  return (((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff)) >>> 0;
}

export const red = (c: Rgba): number => c & 0xff;
export const green = (c: Rgba): number => (c >>> 8) & 0xff;
export const blue = (c: Rgba): number => (c >>> 16) & 0xff;
export const alpha = (c: Rgba): number => c >>> 24;

/** [r, g, b, a] of a packed color, exact straight-alpha values. */
export const unpackRgba = (c: Rgba): [number, number, number, number] => [
  red(c),
  green(c),
  blue(c),
  alpha(c),
];

/** Same color with a different alpha (0–255). */
export function withAlpha(c: Rgba, a: number): Rgba {
  return ((c & 0x00ffffff) | ((a & 0xff) << 24)) >>> 0;
}

/** True when the platform stores a Uint32 as little-endian (required by the pixel format). */
export function isLittleEndian(): boolean {
  return new Uint8Array(new Uint32Array([0x0a0b0c0d]).buffer)[0] === 0x0d;
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/** "#rrggbb" when opaque, otherwise "#rrggbbaa". Lower case. */
export function toHex(c: Rgba): string {
  const base = `#${hex2(red(c))}${hex2(green(c))}${hex2(blue(c))}`;
  return alpha(c) === 255 ? base : base + hex2(alpha(c));
}

/** Parses #rgb, #rgba, #rrggbb, #rrggbbaa (leading # optional). Returns null when invalid. */
export function parseHex(input: string): Rgba | null {
  let s = input.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]+$/.test(s)) return null;
  if (s.length === 3 || s.length === 4) s = [...s].map((ch) => ch + ch).join('');
  if (s.length === 6) s += 'ff';
  if (s.length !== 8) return null;
  const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
  return packRgba(n(0), n(2), n(4), n(6));
}

export interface Hsv {
  /** Hue 0–360 */ h: number;
  /** Saturation 0–1 */ s: number;
  /** Value 0–1 */ v: number;
}

export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const rf = r / 255,
    gf = g / 255,
    bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const d = max - Math.min(rf, gf, bf);
  let h = 0;
  if (d !== 0) {
    if (max === rf) h = ((gf - bf) / d) % 6;
    else if (max === gf) h = (bf - rf) / d + 2;
    else h = (rf - gf) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** HSV to an opaque-channel triple [r, g, b] in 0–255 (rounded). */
export function hsvToRgb({ h, s, v }: Hsv): [number, number, number] {
  const hh = (((h % 360) + 360) % 360) / 60;
  const c = v * s;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = v - c;
  let rgb: [number, number, number];
  if (hh < 1) rgb = [c, x, 0];
  else if (hh < 2) rgb = [x, c, 0];
  else if (hh < 3) rgb = [0, c, x];
  else if (hh < 4) rgb = [0, x, c];
  else if (hh < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return [
    Math.round((rgb[0] + m) * 255),
    Math.round((rgb[1] + m) * 255),
    Math.round((rgb[2] + m) * 255),
  ];
}

export interface Hsl {
  /** Hue 0–360 */ h: number;
  /** Saturation 0–1 */ s: number;
  /** Lightness 0–1 */ l: number;
}

export function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rf = r / 255,
    gf = g / 255,
    bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  const l = (max + min) / 2;
  const { h } = rgbToHsv(r, g, b);
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { h, s: Math.min(1, s), l };
}

/** HSL to [r, g, b] in 0–255 (rounded). */
export function hslToRgb({ h, s, l }: Hsl): [number, number, number] {
  const v = l + s * Math.min(l, 1 - l);
  const sv = v === 0 ? 0 : 2 * (1 - l / v);
  return hsvToRgb({ h, s: sv, v });
}

/** Rec. 601 luma of a color, 0–255 (rounded). Used by Grayscale mode. */
export function luma(c: Rgba): number {
  return Math.round(0.299 * red(c) + 0.587 * green(c) + 0.114 * blue(c));
}

/** The grey with the color's luma and the same alpha. */
export function toGray(c: Rgba): Rgba {
  if (alpha(c) === 0) return TRANSPARENT;
  const y = luma(c);
  return packRgba(y, y, y, alpha(c));
}
