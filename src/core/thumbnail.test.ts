import { describe, expect, it } from 'vitest';
import { createImage } from './image';
import { thumbnail } from './thumbnail';

describe('thumbnail', () => {
  it('downscales with nearest sampling, keeps the aspect ratio, never upscales', () => {
    const img = createImage(8, 4);
    for (let i = 0; i < 32; i++) img.pixels[i] = i;
    const t = thumbnail(img, 4);
    expect([t.width, t.height]).toEqual([4, 2]);
    expect([...t.pixels]).toEqual([9, 11, 13, 15, 25, 27, 29, 31]);
    const same = thumbnail(img, 64);
    expect([same.width, same.height]).toEqual([8, 4]);
    expect([...same.pixels]).toEqual([...img.pixels]);
  });
});
