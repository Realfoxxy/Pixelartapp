import { describe, expect, it } from 'vitest';
import { packRgba } from './color';
import { applyInk, compositeOver, lockAlphaMix, shade } from './ink';

const red = packRgba(255, 0, 0, 255);
const blueHalf = packRgba(0, 0, 255, 128);

describe('ink modes', () => {
  it('simple replaces exactly, even with transparent or semi-transparent colors', () => {
    expect(applyInk(red, blueHalf, 'simple', [], 1)).toBe(blueHalf);
    expect(applyInk(red, 0, 'simple', [], 1)).toBe(0);
  });

  it('alpha compositing blends source-over', () => {
    expect(compositeOver(red, blueHalf)).toBe(packRgba(127, 0, 128, 255));
    expect(compositeOver(0, blueHalf)).toBe(blueHalf);
    expect(compositeOver(red, 0)).toBe(red);
    expect(compositeOver(packRgba(255, 0, 0, 128), packRgba(0, 0, 255, 128))).toBe(
      packRgba(85, 0, 170, 192),
    );
  });

  it('lock alpha skips transparent pixels and keeps alpha', () => {
    expect(lockAlphaMix(0, red)).toBe(0);
    expect(lockAlphaMix(packRgba(0, 0, 255, 100), red)).toBe(packRgba(255, 0, 0, 100));
    expect(lockAlphaMix(packRgba(0, 0, 255, 100), packRgba(255, 0, 0, 128))).toBe(
      packRgba(128, 0, 127, 100),
    );
  });

  it('shading steps along the ramp and clamps at the ends; other colors stay', () => {
    const ramp = [1, 2, 3].map((v) => packRgba(v * 60, v * 60, v * 60, 255));
    expect(shade(ramp[0]!, ramp, 1)).toBe(ramp[1]);
    expect(shade(ramp[1]!, ramp, -1)).toBe(ramp[0]);
    expect(shade(ramp[2]!, ramp, 1)).toBe(ramp[2]);
    expect(shade(ramp[0]!, ramp, -1)).toBe(ramp[0]);
    expect(shade(red, ramp, 1)).toBe(red);
    expect(applyInk(ramp[0]!, red, 'shading', ramp, 1)).toBe(ramp[1]);
  });
});
