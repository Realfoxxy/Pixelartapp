import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { createImage } from '../core/image';
import { ioOps } from './ioOps';
import { decodePng } from './png';

describe('IO worker ops', () => {
  it('exportPng returns a PNG of the scaled size with transparency kept', async () => {
    const img = createImage(3, 2);
    img.pixels[0] = packRgba(9, 8, 7, 6);
    const png = await ioOps.exportPng({ image: img, scale: 4 });
    const back = await decodePng(png);
    expect([back.width, back.height]).toEqual([12, 8]);
    expect(back.pixels[0]).toBe(packRgba(9, 8, 7, 6));
    expect(back.pixels[4]).toBe(0);
  });
});
