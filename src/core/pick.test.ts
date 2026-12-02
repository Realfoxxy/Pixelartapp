import { describe, expect, it } from 'vitest';
import { packRgba, unpackRgba } from './color';
import { pickColor } from './pick';
import { celKey, createSprite, newId } from './sprite';

describe('pickColor (eyedropper)', () => {
  it('returns the exact stored RGBA, without premultiplying', () => {
    const s = createSprite(3, 1);
    const cel = s.cels.values().next().value!;
    cel.image.pixels[0] = packRgba(200, 100, 50, 1);
    cel.image.pixels[1] = packRgba(255, 128, 3, 127);
    cel.image.pixels[2] = packRgba(9, 8, 7, 255);
    expect(unpackRgba(pickColor(s, 0, 0, 0)!)).toEqual([200, 100, 50, 1]);
    expect(unpackRgba(pickColor(s, 0, 1, 0)!)).toEqual([255, 128, 3, 127]);
    expect(unpackRgba(pickColor(s, 0, 2, 0)!)).toEqual([9, 8, 7, 255]);
  });

  it('a fully transparent pixel picks transparent (0,0,0,0) even if RGB is stored', () => {
    const s = createSprite(1, 1);
    s.cels.values().next().value!.image.pixels[0] = packRgba(12, 34, 56, 0);
    expect(pickColor(s, 0, 0, 0)).toBe(0);
  });

  it('picks what is visible (top layer, hidden layers ignored) and null outside', () => {
    const s = createSprite(1, 1);
    s.cels.values().next().value!.image.pixels[0] = packRgba(1, 2, 3, 255);
    const top = { id: newId('layer'), name: 't', visible: false, opacity: 255 };
    s.layers.push(top);
    const img = { width: 1, height: 1, pixels: new Uint32Array([packRgba(9, 9, 9, 255)]) };
    s.cels.set(celKey(top.id, 0), { layerId: top.id, frame: 0, x: 0, y: 0, image: img });
    expect(pickColor(s, 0, 0, 0)).toBe(packRgba(1, 2, 3, 255));
    top.visible = true;
    expect(pickColor(s, 0, 0, 0)).toBe(packRgba(9, 9, 9, 255));
    expect(pickColor(s, 0, -1, 0)).toBeNull();
    expect(pickColor(s, 0, 1, 0)).toBeNull();
  });
});
