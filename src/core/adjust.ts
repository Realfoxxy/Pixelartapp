import { alpha, blue, green, hslToRgb, packRgba, red, rgbToHsl, type Rgba } from './color';
import type { Rect } from './rect';

/** Color adjustments. Each is a pure per-color function, applied to the selected pixels only. */
export type Adjustment =
  | { kind: 'invert' }
  | { kind: 'replace'; from: Rgba; to: Rgba; /** 0–255 per channel */ tolerance: number }
  | {
      kind: 'hsl';
      /** -180..180 degrees */ hue: number;
      /** -100..100 */ saturation: number;
      /** -100..100 */ lightness: number;
    }
  | {
      kind: 'brightnessContrast';
      /** -100..100 */ brightness: number;
      /** -100..100 */ contrast: number;
    }
  | {
      kind: 'curve';
      channel: CurveChannel;
      /** control points (x, y) in 0–255, sorted by x */ points: [number, number][];
    };

export const CURVE_CHANNELS = ['rgb', 'r', 'g', 'b', 'a'] as const;
export type CurveChannel = (typeof CURVE_CHANNELS)[number];

const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/**
 * 256-entry lookup table through the points with monotone cubic interpolation
 * (Fritsch–Carlson): the curve never overshoots between points.
 */
export function curveLut(points: readonly [number, number][]): Uint8Array {
  const pts = [...points]
    .map(([x, y]) => [clamp8(x), clamp8(y)] as [number, number])
    .sort((a, b) => a[0] - b[0])
    .filter((p, i, a) => i === 0 || p[0] !== a[i - 1]![0]);
  const lut = new Uint8Array(256);
  if (pts.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  if (pts.length === 1) return lut.fill(pts[0]![1]);
  const n = pts.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++)
    d.push((pts[i + 1]![1] - pts[i]![1]) / (pts[i + 1]![0] - pts[i]![0]));
  const m: number[] = [d[0]!];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  let seg = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= pts[0]![0]) {
      lut[x] = pts[0]![1];
      continue;
    }
    if (x >= pts[n - 1]![0]) {
      lut[x] = pts[n - 1]![1];
      continue;
    }
    while (x > pts[seg + 1]![0]) seg++;
    const [x0, y0] = pts[seg]!;
    const [x1, y1] = pts[seg + 1]!;
    const h = x1 - x0;
    const t = (x - x0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const v =
      (2 * t3 - 3 * t2 + 1) * y0 +
      (t3 - 2 * t2 + t) * h * m[seg]! +
      (-2 * t3 + 3 * t2) * y1 +
      (t3 - t2) * h * m[seg + 1]!;
    lut[x] = clamp8(v);
  }
  return lut;
}

/** The per-color function of an adjustment. */
export function adjustmentFn(adj: Adjustment): (c: Rgba) => Rgba {
  switch (adj.kind) {
    case 'invert':
      return (c) =>
        alpha(c) === 0 ? c : packRgba(255 - red(c), 255 - green(c), 255 - blue(c), alpha(c));
    case 'replace': {
      const t = Math.max(0, Math.min(255, adj.tolerance));
      const f = adj.from;
      const fa = alpha(f);
      return (c) => {
        if (fa === 0) return alpha(c) === 0 ? adj.to : c;
        const hit =
          Math.abs(red(c) - red(f)) <= t &&
          Math.abs(green(c) - green(f)) <= t &&
          Math.abs(blue(c) - blue(f)) <= t &&
          Math.abs(alpha(c) - fa) <= t;
        return hit ? adj.to : c;
      };
    }
    case 'hsl': {
      const ds = adj.saturation / 100;
      const dl = adj.lightness / 100;
      return (c) => {
        if (alpha(c) === 0) return c;
        const hsl = rgbToHsl(red(c), green(c), blue(c));
        let s = hsl.s;
        let l = hsl.l;
        s = ds >= 0 ? s + (1 - s) * ds : s * (1 + ds);
        l = dl >= 0 ? l + (1 - l) * dl : l * (1 + dl);
        const [r, g, b] = hslToRgb({ h: hsl.h + adj.hue, s, l });
        return packRgba(r, g, b, alpha(c));
      };
    }
    case 'brightnessContrast': {
      const b = (adj.brightness / 100) * 255;
      const k = Math.tan(((adj.contrast / 100 + 1) * Math.PI) / 4);
      const lut = new Uint8Array(256);
      for (let i = 0; i < 256; i++) lut[i] = clamp8((i + b - 127.5) * k + 127.5);
      return (c) =>
        alpha(c) === 0 ? c : packRgba(lut[red(c)]!, lut[green(c)]!, lut[blue(c)]!, alpha(c));
    }
    case 'curve': {
      const lut = curveLut(adj.points);
      const ch = adj.channel;
      return (c) => {
        if (ch === 'a') return packRgba(red(c), green(c), blue(c), lut[alpha(c)]!);
        if (alpha(c) === 0) return c;
        return packRgba(
          ch === 'rgb' || ch === 'r' ? lut[red(c)]! : red(c),
          ch === 'rgb' || ch === 'g' ? lut[green(c)]! : green(c),
          ch === 'rgb' || ch === 'b' ? lut[blue(c)]! : blue(c),
          alpha(c),
        );
      };
    }
  }
}

/**
 * Applies `adj` to the pixels of `src` inside `rect` where `mask` (sprite-sized; null = all)
 * is non-zero, writing into `out` (same size; may be `src`). Pixels outside stay untouched.
 * Each distinct color is computed once.
 */
export function applyAdjustment(
  src: Uint32Array,
  out: Uint32Array,
  width: number,
  rect: Rect,
  mask: Uint8Array | null,
  adj: Adjustment,
): void {
  const fn = adjustmentFn(adj);
  const cache = new Map<number, number>();
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let i = y * width + rect.x, end = i + rect.w; i < end; i++) {
      if (mask !== null && mask[i] === 0) continue;
      const c = src[i]!;
      let v = cache.get(c);
      if (v === undefined) {
        v = fn(c) >>> 0;
        cache.set(c, v);
      }
      out[i] = v;
    }
  }
}
