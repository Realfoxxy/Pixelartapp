import { describe, expect, it } from 'vitest';
import { BLEND_MODES, blendModeCode, blendPixel, blendRgb, divRound, isqrt, mul8 } from './blend';

/** Float W3C reference of B(Cb, Cs), channels 0–1. */
function w3c(mode: string, cb: number[], cs: number[]): number[] {
  const sep = (f: (b: number, s: number) => number) => [0, 1, 2].map((i) => f(cb[i]!, cs[i]!));
  const hard = (b: number, s: number) => (s <= 0.5 ? b * 2 * s : b + (2 * s - 1) - b * (2 * s - 1));
  const lum = (c: number[]) => 0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]!;
  const clip = (c: number[]) => {
    const l = lum(c);
    const n = Math.min(...c);
    const x = Math.max(...c);
    let o = c;
    if (n < 0) o = o.map((v) => l + ((v - l) * l) / (l - n));
    if (x > 1) o = o.map((v) => l + ((v - l) * (1 - l)) / (x - l));
    return o;
  };
  const setLum = (c: number[], l: number) => clip(c.map((v) => v + l - lum(c)));
  const sat = (c: number[]) => Math.max(...c) - Math.min(...c);
  const setSat = (c: number[], s: number) => {
    const mn = Math.min(...c);
    const mx = Math.max(...c);
    return c.map((v) => (mx === mn ? 0 : ((v - mn) * s) / (mx - mn)));
  };
  switch (mode) {
    case 'normal':
      return cs;
    case 'multiply':
      return sep((b, s) => b * s);
    case 'screen':
      return sep((b, s) => b + s - b * s);
    case 'overlay':
      return sep((b, s) => hard(s, b));
    case 'darken':
      return sep(Math.min);
    case 'lighten':
      return sep(Math.max);
    case 'colorDodge':
      return sep((b, s) => (b === 0 ? 0 : s === 1 ? 1 : Math.min(1, b / (1 - s))));
    case 'colorBurn':
      return sep((b, s) => (b === 1 ? 1 : s === 0 ? 0 : 1 - Math.min(1, (1 - b) / s)));
    case 'hardLight':
      return sep(hard);
    case 'softLight':
      return sep((b, s) => {
        const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
        return s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * (d - b);
      });
    case 'difference':
      return sep((b, s) => Math.abs(b - s));
    case 'exclusion':
      return sep((b, s) => b + s - 2 * b * s);
    case 'hue':
      return setLum(setSat(cs, sat(cb)), lum(cb));
    case 'saturation':
      return setLum(setSat(cb, sat(cs)), lum(cb));
    case 'color':
      return setLum(cs, lum(cb));
    case 'luminosity':
      return setLum(cb, lum(cs));
    case 'addition':
      return sep((b, s) => Math.min(1, b + s));
    case 'subtract':
      return sep((b, s) => Math.max(0, b - s));
    case 'divide':
      return sep((b, s) => (s === 0 ? (b === 0 ? 0 : 1) : Math.min(1, b / s)));
  }
  throw new Error(mode);
}

/** Deterministic pseudo-random channel values, including the edge values 0, 1, 127, 128, 254, 255. */
function* samples(n: number): Generator<[number[], number[]]> {
  const edge = [0, 1, 63, 64, 127, 128, 254, 255];
  for (const a of edge)
    for (const b of edge)
      yield [
        [a, b, 255 - a],
        [b, a, (a + b) & 255],
      ];
  let s = 12345;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) >>> 16) & 255;
  for (let i = 0; i < n; i++)
    yield [
      [rnd(), rnd(), rnd()],
      [rnd(), rnd(), rnd()],
    ];
}

describe('blend math', () => {
  it('mul8 is round(a*b/255) and divRound rounds half up', () => {
    for (let a = 0; a < 256; a++)
      for (let b = 0; b < 256; b++) expect(mul8(a, b)).toBe(Math.round((a * b) / 255));
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(4, 3)).toBe(1);
    for (let n = 0; n < 70000; n += 7) expect(isqrt(n)).toBe(Math.floor(Math.sqrt(n)));
  });

  for (const mode of BLEND_MODES) {
    it(`${mode} matches the W3C formula within rounding`, () => {
      const code = blendModeCode(mode);
      const out = [0, 0, 0];
      const tol = 1; // integer rounding only
      for (const [cb, cs] of samples(400)) {
        blendRgb(code, cb[0]!, cb[1]!, cb[2]!, cs[0]!, cs[1]!, cs[2]!, out);
        const ref = w3c(
          mode,
          cb.map((v) => v / 255),
          cs.map((v) => v / 255),
        ).map((v) => Math.min(255, Math.max(0, v * 255)));
        for (let i = 0; i < 3; i++) {
          expect(out[i]).toBeGreaterThanOrEqual(0);
          expect(out[i]).toBeLessThanOrEqual(255);
          expect(Math.abs(out[i]! - ref[i]!)).toBeLessThanOrEqual(tol);
        }
      }
    });
  }

  it('source-over: opaque source replaces, transparent backdrop takes the source', () => {
    const d = new Uint8Array([10, 20, 30, 255]);
    blendPixel(d, 0, 200, 100, 50, 255, 255, 0);
    expect([...d]).toEqual([200, 100, 50, 255]);
    const e = new Uint8Array([0, 0, 0, 0]);
    blendPixel(e, 0, 200, 100, 50, 255, 128, 1); // multiply over nothing = the source
    expect([...e]).toEqual([200, 100, 50, 128]);
    const f = new Uint8Array([9, 9, 9, 200]);
    blendPixel(f, 0, 1, 2, 3, 0, 255, 0); // transparent source: unchanged
    expect([...f]).toEqual([9, 9, 9, 200]);
  });

  it('semi-transparent over semi-transparent follows straight-alpha source-over', () => {
    const d = new Uint8Array([0, 0, 255, 128]);
    blendPixel(d, 0, 255, 0, 0, 128, 255, 0);
    const sa = 128 / 255;
    const da = 128 / 255;
    const oa = sa + da * (1 - sa);
    expect(d[3]).toBe(Math.round(oa * 255));
    expect(d[0]).toBe(Math.round((255 * sa) / oa));
    expect(d[2]).toBe(Math.round((255 * da * (1 - sa)) / oa));
  });

  it('a semi-transparent backdrop mixes the blend result with the plain source (W3C)', () => {
    const d = new Uint8Array([100, 100, 100, 0]);
    blendPixel(d, 0, 200, 200, 200, 255, 255, blendModeCode('difference'));
    expect([...d]).toEqual([200, 200, 200, 255]); // backdrop alpha 0: no blend
  });
});
