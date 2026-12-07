import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { getCel } from '../core/sprite';
import { insertFrame } from '../core/timeline';
import { fromAscii, toAscii } from '../test/ascii';
import { DocumentSession } from './documentSession';
import { cropToSelection, trimCanvas, turnCanvasOp } from './editOps';
import { saveNamedSelection } from './selectionActions';
import { convertColorMode } from './colorOps';

function doc(rows: string[]) {
  const d = DocumentSession.create('t', rows[0]!.length, rows.length);
  d.activeCel.image.pixels.set(fromAscii(rows).pixels);
  return d;
}
const img = (d: DocumentSession, f = 0) => toAscii(getCel(d.sprite, d.activeLayerId, f)!.image);

describe('canvas operations', () => {
  it('rotate 90° turns every frame, the selection and saved selections; one undo step', () => {
    const d = doc(['rg.', 'bw.']);
    insertFrame(d.sprite, 1, { copyOf: 0, linked: true });
    d.setSelection(rectSelection(3, 2, { x: 0, y: 0, w: 1, h: 1 }));
    saveNamedSelection(d, 'corner');
    const n = d.history.undoCount;
    expect(turnCanvasOp(d, 'cw')).toBe(true);
    expect([d.sprite.width, d.sprite.height]).toEqual([2, 3]);
    expect(img(d)).toEqual(['br', 'wg', '..']);
    // Linked cels stay linked.
    const l = d.activeLayerId;
    expect(getCel(d.sprite, l, 1)!.image).toBe(getCel(d.sprite, l, 0)!.image);
    expect(d.selection.bounds).toEqual({ x: 1, y: 0, w: 1, h: 1 });
    expect(d.sprite.selections[0]!.mask[1]).toBe(1);
    expect(d.history.undoCount).toBe(n + 1);
    d.undo();
    expect(img(d)).toEqual(['rg.', 'bw.']);
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('flip and 180° are exact; indices follow (Indexed)', async () => {
    const d = doc(['rg', 'bw']);
    expect(await convertColorMode(d, 'indexed', 'none')).toBe(true);
    const idx = Array.from(d.activeCel.image.indices!);
    const px = Array.from(d.activeCel.image.pixels);
    const swap = (a: number[]) => [a[1], a[0], a[3], a[2]];
    turnCanvasOp(d, 'flipH');
    expect(Array.from(d.activeCel.image.pixels)).toEqual(swap(px));
    expect(Array.from(d.activeCel.image.indices!)).toEqual(swap(idx));
    turnCanvasOp(d, 'flipV');
    turnCanvasOp(d, '180');
    expect(Array.from(d.activeCel.image.pixels)).toEqual(px);
  });

  it('crop to selection and trim transparent edges', () => {
    const d = doc(['....', '.rg.', '.b..', '....']);
    expect(trimCanvas(d)).toBe('done');
    expect(img(d)).toEqual(['rg', 'b.']);
    expect(trimCanvas(d)).toBe('same');
    d.setSelection(rectSelection(2, 2, { x: 1, y: 0, w: 1, h: 1 }));
    expect(cropToSelection(d)).toBe(true);
    expect(img(d)).toEqual(['g']);
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    d.undo(); // crop
    d.undo(); // selection
    d.undo(); // trim
    expect(img(d)).toEqual(['....', '.rg.', '.b..', '....']);
    const empty = doc(['..']);
    expect(trimCanvas(empty)).toBe('empty');
  });
});
