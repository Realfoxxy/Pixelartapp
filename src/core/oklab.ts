import { blue, green, red, packRgba, type Rgba } from './color';

/**
 * OKLab (Björn Ottosson, 2020, public algorithm): a perceptual color space where Euclidean
 * distance roughly matches how different two colors look. Used for k-means, ramps and ΔE.
 */
export interface Lab {
  L: number;
  a: number;
  b: number;
}

const toLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) LINEAR[i] = toLinear(i);

const toSrgb = (v: number): number => {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, Math.round(c * 255)));
};

/** OKLab of 8-bit sRGB channels. */
export function rgbToOklab(r: number, g: number, b: number): Lab {
  const lr = LINEAR[r & 255]!,
    lg = LINEAR[g & 255]!,
    lb = LINEAR[b & 255]!;
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** 8-bit sRGB [r, g, b] of an OKLab color (clamped into gamut). */
export function oklabToRgb({ L, a, b }: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export const labOf = (c: Rgba): Lab => rgbToOklab(red(c), green(c), blue(c));

export const labToRgba = (lab: Lab, a = 255): Rgba => {
  const [r, g, b] = oklabToRgb(lab);
  return packRgba(r, g, b, a);
};

/**
 * ΔE in OKLab, scaled by 100 so the numbers match the familiar CIE ΔE range (about 1 = just
 * noticeable, 100 = black vs white).
 */
export function deltaE(x: Rgba, y: Rgba): number {
  const p = labOf(x);
  const q = labOf(y);
  return 100 * Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
}
