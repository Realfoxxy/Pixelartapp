import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { getCel } from '../core/sprite';
import { C, fromAscii, toAscii } from '../test/ascii';
import { DocumentSession } from './documentSession';
import { applyFloating } from './floating';
import {
  clipboardData,
  copyMerged,
  copySelection,
  pasteAsNewLayer,
  pasteClip,
  setClipboard,
} from './clipboard';
import { clearSelection } from './editOps';
import { convertColorMode } from './colorOps';
import { addLayer } from './layerOps';

function doc(rows: string[]) {
  const d = DocumentSession.create('t', rows[0]!.length, rows.length);
  d.activeCel.image.pixels.set(fromAscii(rows).pixels);
  return d;
}
const img = (d: DocumentSession) => toAscii(d.activeCel.image);

describe('app-wide clipboard', () => {
  it('copy + paste in place into another document; apply is one undo step', () => {
    setClipboard(null);
    const a = doc(['rg..', 'bw..']);
    a.setSelection(rectSelection(4, 2, { x: 0, y: 0, w: 1, h: 2 }));
    expect(copySelection(a)).toBe(true);
    const c = clipboardData()!;
    expect([c.width, c.height, c.x, c.y]).toEqual([1, 2, 0, 0]);
    const b = doc(['wwww', 'wwww']);
    const n = b.history.undoCount;
    pasteClip(b, c);
    applyFloating(b);
    expect(img(b)).toEqual(['rwww', 'bwww']);
    expect(b.history.undoCount).toBe(n + 1);
    b.undo();
    expect(img(b)).toEqual(['wwww', 'wwww']);
    // The source document is untouched.
    expect(img(a)).toEqual(['rg..', 'bw..']);
  });

  it('cut = copy + clear (one undo step); clear never touches pixels outside the selection', () => {
    const d = doc(['rrr', 'ggg']);
    d.setSelection(rectSelection(3, 2, { x: 1, y: 0, w: 1, h: 2 }));
    const n = d.history.undoCount;
    copySelection(d);
    clearSelection(d, 'cel', C.w, 'Cut');
    expect(img(d)).toEqual(['r.r', 'g.g']);
    expect(d.history.undoCount).toBe(n + 1);
    d.undo();
    expect(img(d)).toEqual(['rrr', 'ggg']);
  });

  it('clear on a background layer paints the background color', () => {
    const d = doc(['rr']);
    d.activeLayer.type = 'background';
    d.setSelection(rectSelection(2, 1, { x: 0, y: 0, w: 1, h: 1 }));
    clearSelection(d, 'cel', C.b);
    expect(img(d)).toEqual(['br']);
  });

  it('copy merged takes every visible layer', () => {
    const d = doc(['r.']);
    addLayer(d);
    getCel(d.sprite, d.activeLayerId, 0)!.image.pixels[1] = C.g;
    d.setSelection(rectSelection(2, 1, { x: 0, y: 0, w: 2, h: 1 }));
    copyMerged(d);
    expect(Array.from(clipboardData()!.pixels)).toEqual([C.r, C.g]);
  });

  it('paste as new layer is one undo step and keeps the old layers', async () => {
    const d = doc(['r.', '..']);
    d.setSelection(rectSelection(2, 2, { x: 0, y: 0, w: 1, h: 1 }));
    copySelection(d);
    const n = d.sprite.layers.length;
    const u = d.history.undoCount;
    expect(pasteAsNewLayer(d, clipboardData()!)).toBe(true);
    expect(d.sprite.layers.length).toBe(n + 1);
    expect(img(d)).toEqual(['r.', '..']);
    expect(d.history.undoCount).toBe(u + 1);
    d.undo();
    expect(d.sprite.layers.length).toBe(n);
  });

  it('Indexed: same palette keeps the indices; RGBA colors map to the nearest entry', async () => {
    const a = doc(['r.']);
    expect(await convertColorMode(a, 'indexed', 'none')).toBe(true);
    a.setSelection(rectSelection(2, 1, { x: 0, y: 0, w: 1, h: 1 }));
    copySelection(a);
    const c = clipboardData()!;
    expect(c.indices).toBeDefined();
    const b = doc(['..']);
    expect(await convertColorMode(b, 'indexed', 'none')).toBe(true);
    pasteClip(b, { ...c, x: 1 });
    applyFloating(b);
    expect(b.activeCel.image.indices![1]).toBe(c.indices![0]);
    // From an RGBA document: the nearest palette color.
    const rgb = doc(['h']); // semi-transparent red
    rgb.setSelection(rectSelection(1, 1, { x: 0, y: 0, w: 1, h: 1 }));
    copySelection(rgb);
    pasteClip(b, clipboardData()!);
    applyFloating(b);
    const px = b.activeCel.image.pixels[0]!;
    expect(b.palette.colors).toContain(px);
  });
});
