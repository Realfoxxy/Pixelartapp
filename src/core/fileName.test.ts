import { describe, expect, it } from 'vitest';
import { fileNameWithExtension, sanitizeFileName, stripExtension } from './fileName';
import { flattenFrame } from './flatten';
import { createSprite, celKey, newId } from './sprite';
import { packRgba } from './color';

describe('sanitizeFileName', () => {
  it.each([
    ['my sprite', 'my sprite'],
    ['../../etc/passwd', '_._etc_passwd'],
    ['a/b\\c', 'a_b_c'],
    ['a..b', 'a.b'],
    ['..', 'sprite'],
    ['   ', 'sprite'],
    ['x\u0000y\u001fz', 'x_y_z'],
    ['CON', '_CON'],
    ['lpt1.png', '_lpt1.png'],
    ['evil\u202egnp.exe', 'evilgnp.exe'],
    ['name. ', 'name'],
    ['.hidden', 'hidden'],
    ['a:b*c?"<>|', 'a_b_c_____'],
    ['Şekil çizim', 'Şekil çizim'],
  ])('%j -> %j', (input, expected) => {
    expect(sanitizeFileName(input)).toBe(expected);
  });

  it('caps the length and never ends with a dot or space', () => {
    const s = sanitizeFileName('a'.repeat(99) + ' .bbbbbb');
    expect(Array.from(s).length).toBeLessThanOrEqual(100);
    expect(s).not.toMatch(/[ .]$/);
  });

  it('adds an extension once', () => {
    expect(fileNameWithExtension('hero.PNG', 'png')).toBe('hero.png');
    expect(fileNameWithExtension('hero', 'png')).toBe('hero.png');
    expect(fileNameWithExtension('', 'png')).toBe('sprite.png');
    expect(stripExtension('walk.cycle.gif')).toBe('walk.cycle');
    expect(stripExtension('.png')).toBe('.png');
  });
});

describe('flattenFrame', () => {
  it('copies a single opaque layer exactly (even RGB under alpha 0)', () => {
    const s = createSprite(2, 1);
    const cel = s.cels.values().next().value!;
    cel.image.pixels[0] = packRgba(10, 20, 30, 0);
    cel.image.pixels[1] = packRgba(1, 2, 3, 128);
    expect([...flattenFrame(s, 0).pixels]).toEqual([...cel.image.pixels]);
  });

  it('skips hidden layers and blends source-over', () => {
    const s = createSprite(1, 1);
    const base = s.cels.values().next().value!;
    base.image.pixels[0] = packRgba(0, 0, 255, 255);
    const top = { id: newId('layer'), name: 'top', visible: true, opacity: 255 };
    s.layers.push(top);
    const img = { width: 1, height: 1, pixels: new Uint32Array([packRgba(255, 0, 0, 255)]) };
    s.cels.set(celKey(top.id, 0), { layerId: top.id, frame: 0, x: 0, y: 0, image: img });
    expect(flattenFrame(s, 0).pixels[0]).toBe(packRgba(255, 0, 0, 255));
    top.opacity = 0;
    expect(flattenFrame(s, 0).pixels[0]).toBe(packRgba(0, 0, 255, 255));
    top.opacity = 255;
    top.visible = false;
    expect(flattenFrame(s, 0).pixels[0]).toBe(packRgba(0, 0, 255, 255));
    top.visible = true;
    img.pixels[0] = packRgba(255, 0, 0, 128);
    expect(flattenFrame(s, 0).pixels[0]).toBe(packRgba(128, 0, 127, 255));
  });
});
