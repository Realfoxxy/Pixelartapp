/**
 * Layer blend modes, integer math on 8-bit straight-alpha channels.
 *
 * Formulas follow the W3C "Compositing and Blending Level 1" spec (separable and non-separable
 * modes) plus Addition, Subtract and Divide. Everything is integer arithmetic on non-negative
 * values (rounded divisions), so the GPU shader (render/shaders.ts, COMPOSITE_SHADER) can repeat
 * it exactly: CPU and GPU results match pixel for pixel. Keep both in sync.
 *
 * Compositing one source pixel S (opacity applied) over backdrop B (straight alpha):
 *   Cs' = ((255 - Ab) * Cs + Ab * Blend(Cb, Cs)) / 255      (W3C: backdrop alpha mixes the blend)
 *   Ar  = As + Ab * (255 - As) / 255
 *   Cr  = (Cs' * As * 255 + Cb * Ab * (255 - As)) / (Ar * 255)
 */

export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'colorDodge',
  'colorBurn',
  'hardLight',
  'softLight',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
  'addition',
  'subtract',
  'divide',
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/** Shader / file code of a mode (its index in BLEND_MODES). */
export const blendModeCode = (m: BlendMode): number => BLEND_MODES.indexOf(m);
export const isBlendMode = (v: unknown): v is BlendMode =>
  (BLEND_MODES as readonly unknown[]).includes(v);

/** round(a * b / 255) for a, b in 0–255 (exact, no ties possible). */
export const mul8 = (a: number, b: number): number => {
  const t = a * b + 128;
  return ((t >> 8) + t) >> 8;
};

/** round(n / d) for n >= 0, d > 0 (half up). */
export const divRound = (n: number, d: number): number => Math.floor((n + (d >> 1)) / d);

/** round(n / d) for any n, d > 0 (half away from zero). */
const sdivRound = (n: number, d: number): number => (n >= 0 ? divRound(n, d) : -divRound(-n, d));

function hardLight(cb: number, cs: number): number {
  if (cs < 128) return mul8(cb, cs * 2);
  const s = cs * 2 - 255;
  return cb + s - mul8(cb, s);
}

/** W3C soft-light D(Cb) scaled by 4080 (= 255 * 16). */
function softD(cb: number): number {
  if (cb <= 63) {
    // ((16x - 12)x + 4)x with x = cb / 255, times 4080
    return divRound(16 * ((16 * cb - 3060) * cb + 260100) * cb, 65025);
  }
  return isqrt(cb * 65280); // sqrt(cb / 255) * 4080 = sqrt(cb * 255 * 256)
}

/** floor(sqrt(n)) for n >= 0, exact. */
export function isqrt(n: number): number {
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

/** Separable blend function B(Cb, Cs) for one channel (0–255). */
export function blendChannel(code: number, cb: number, cs: number): number {
  switch (code) {
    case 1: // multiply
      return mul8(cb, cs);
    case 2: // screen
      return cb + cs - mul8(cb, cs);
    case 3: // overlay = hard light with the layers swapped
      return hardLight(cs, cb);
    case 4: // darken
      return cb < cs ? cb : cs;
    case 5: // lighten
      return cb > cs ? cb : cs;
    case 6: // color dodge
      if (cb === 0) return 0;
      if (cs === 255) return 255;
      return Math.min(255, divRound(cb * 255, 255 - cs));
    case 7: // color burn
      if (cb === 255) return 255;
      if (cs === 0) return 0;
      return 255 - Math.min(255, divRound((255 - cb) * 255, cs));
    case 8: // hard light
      return hardLight(cb, cs);
    case 9: // soft light
      if (cs < 128) return cb - divRound((255 - 2 * cs) * cb * (255 - cb), 65025);
      return cb + divRound((2 * cs - 255) * (softD(cb) - 16 * cb), 4080);
    case 10: // difference
      return cb > cs ? cb - cs : cs - cb;
    case 11: // exclusion
      return cb + cs - 2 * mul8(cb, cs);
    case 16: // addition
      return Math.min(255, cb + cs);
    case 17: // subtract
      return Math.max(0, cb - cs);
    case 18: // divide (x / 0 = 255, 0 / 0 = 0)
      if (cs === 0) return cb === 0 ? 0 : 255;
      return Math.min(255, divRound(cb * 255, cs));
    default: // normal
      return cs;
  }
}

/**
 * Non-separable modes work in fixed point with 2 decimals (channel * 100), so luminosity is
 * exact and clipping does not amplify rounding errors. All values stay below 2^31.
 */
const S = 100;
const MAXS = 255 * S;

/** Luminosity 0.3 R + 0.59 G + 0.11 B of 0–255 channels, scaled by 100 (exact). */
export const lum100 = (r: number, g: number, b: number): number => 30 * r + 59 * g + 11 * b;

/** Luminosity of scaled (x100), non-negative channels, scaled by 100. */
const lumS = (c: readonly number[]): number => divRound(lum100(c[0]!, c[1]!, c[2]!), S);

/** SetSat of 0–255 channels to saturation s (0–255); result scaled by 100. */
function setSat(c: number[], s: number): void {
  const mn = Math.min(c[0]!, c[1]!, c[2]!);
  const mx = Math.max(c[0]!, c[1]!, c[2]!);
  for (let i = 0; i < 3; i++) c[i] = mx === mn ? 0 : divRound((c[i]! - mn) * s * S, mx - mn);
}

/** SetLum + ClipColor on scaled channels to scaled luminosity l; then back to 0–255. */
function setLum(c: number[], l: number): void {
  const d = l - lumS(c);
  for (let i = 0; i < 3; i++) c[i] = c[i]! + d;
  const n = Math.min(c[0]!, c[1]!, c[2]!);
  const x = Math.max(c[0]!, c[1]!, c[2]!);
  if (n < 0) for (let i = 0; i < 3; i++) c[i] = l + sdivRound((c[i]! - l) * l, l - n);
  if (x > MAXS) for (let i = 0; i < 3; i++) c[i] = l + sdivRound((c[i]! - l) * (MAXS - l), x - l);
  for (let i = 0; i < 3; i++) {
    const v = c[i]!;
    c[i] = divRound(v < 0 ? 0 : v > MAXS ? MAXS : v, S);
  }
}

const sat = (c: readonly number[]): number =>
  Math.max(c[0]!, c[1]!, c[2]!) - Math.min(c[0]!, c[1]!, c[2]!);

const tmpB = [0, 0, 0];
const tmpS = [0, 0, 0];

/**
 * B(Cb, Cs) for all three channels into `out` (code = blendModeCode). Non-separable modes (hue,
 * saturation, color, luminosity) use all channels at once.
 */
export function blendRgb(
  code: number,
  br: number,
  bg: number,
  bb: number,
  sr: number,
  sg: number,
  sb: number,
  out: number[],
): void {
  if (code >= 12 && code <= 15) {
    tmpB[0] = br;
    tmpB[1] = bg;
    tmpB[2] = bb;
    tmpS[0] = sr;
    tmpS[1] = sg;
    tmpS[2] = sb;
    const lb = lum100(br, bg, bb);
    let c = tmpS;
    if (code === 12) {
      // hue: SetLum(SetSat(Cs, Sat(Cb)), Lum(Cb))
      setSat(tmpS, sat(tmpB));
      setLum(tmpS, lb);
    } else if (code === 13) {
      // saturation: SetLum(SetSat(Cb, Sat(Cs)), Lum(Cb))
      setSat(tmpB, sat(tmpS));
      setLum(tmpB, lb);
      c = tmpB;
    } else if (code === 14) {
      // color: SetLum(Cs, Lum(Cb))
      for (let i = 0; i < 3; i++) tmpS[i] = tmpS[i]! * S;
      setLum(tmpS, lb);
    } else {
      // luminosity: SetLum(Cb, Lum(Cs))
      for (let i = 0; i < 3; i++) tmpB[i] = tmpB[i]! * S;
      setLum(tmpB, lum100(sr, sg, sb));
      c = tmpB;
    }
    out[0] = c[0]!;
    out[1] = c[1]!;
    out[2] = c[2]!;
    return;
  }
  out[0] = blendChannel(code, br, sr);
  out[1] = blendChannel(code, bg, sg);
  out[2] = blendChannel(code, bb, sb);
}

const tmpOut = [0, 0, 0];

/**
 * Composites source pixel (sr, sg, sb, sa) with layer `opacity` (0–255) and blend `code` onto
 * the RGBA8 backdrop `dst` at byte offset `d` (in place).
 */
export function blendPixel(
  dst: Uint8Array,
  d: number,
  sr: number,
  sg: number,
  sb: number,
  srcA: number,
  opacity: number,
  code: number,
): void {
  const sa = opacity === 255 ? srcA : mul8(srcA, opacity);
  if (sa === 0) return;
  const ba = dst[d + 3]!;
  const cbR = dst[d]!;
  const cbG = dst[d + 1]!;
  const cbB = dst[d + 2]!;
  let r = sr;
  let g = sg;
  let b = sb;
  if (code !== 0 && ba > 0) {
    blendRgb(code, cbR, cbG, cbB, sr, sg, sb, tmpOut);
    if (ba === 255) {
      r = tmpOut[0]!;
      g = tmpOut[1]!;
      b = tmpOut[2]!;
    } else {
      const ia = 255 - ba;
      r = divRound(ia * sr + ba * tmpOut[0]!, 255);
      g = divRound(ia * sg + ba * tmpOut[1]!, 255);
      b = divRound(ia * sb + ba * tmpOut[2]!, 255);
    }
  }
  if (sa === 255 || ba === 0) {
    dst[d] = r;
    dst[d + 1] = g;
    dst[d + 2] = b;
    dst[d + 3] = sa;
    return;
  }
  const dw = ba * (255 - sa);
  const ra = sa * 255 + dw;
  const k = sa * 255;
  dst[d] = divRound(r * k + cbR * dw, ra);
  dst[d + 1] = divRound(g * k + cbG * dw, ra);
  dst[d + 2] = divRound(b * k + cbB * dw, ra);
  dst[d + 3] = divRound(ra, 255);
}
