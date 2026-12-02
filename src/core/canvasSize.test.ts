import { describe, expect, it } from 'vitest';
import { DocumentSession } from '../state/documentSession';
import { anchorOffset, estimateResizedBytes, type Anchor } from './canvasSize';
import { packRgba } from './color';
import { rectSelection } from './selection';
import { celKey, newId } from './sprite';

const A = packRgba(255, 0, 0, 255);
const B = packRgba(0, 0, 255, 77);

/** 3x2 doc: row 0 = A B A, row 1 = B A B. */
function doc() {
  const d = DocumentSession.create('t', 3, 2);
  d.activeCel.image.pixels.set([A, B, A, B, A, B]);
  return d;
}

describe('anchorOffset', () => {
  it('places the old canvas by the 3x3 anchor', () => {
    const at = (a: Anchor) => anchorOffset(3, 2, 7, 6, a);
    expect(at(0)).toEqual({ dx: 0, dy: 0 });
    expect(at(4)).toEqual({ dx: 2, dy: 2 });
    expect(at(8)).toEqual({ dx: 4, dy: 4 });
    expect(at(2)).toEqual({ dx: 4, dy: 0 });
    expect(at(6)).toEqual({ dx: 0, dy: 4 });
    expect(anchorOffset(5, 5, 2, 2, 4)).toEqual({ dx: -1, dy: -1 }); // crops 1 left/top, 2 right/bottom
  });
});

describe('Canvas Size', () => {
  it('enlarging adds transparent pixels around the anchored content', () => {
    const d = doc();
    d.resizeCanvas(5, 4, 8);
    expect([d.sprite.width, d.sprite.height]).toEqual([5, 4]);
    const px = [...d.activeCel.image.pixels];
    expect(px).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, A, B, A, 0, 0, B, A, B]);
  });

  it('shrinking crops, and undo brings the cropped pixels back exactly (one step)', () => {
    const d = doc();
    d.resizeCanvas(1, 1, 4);
    expect([...d.activeCel.image.pixels]).toEqual([B]);
    expect(d.history.undoCount).toBe(1);
    d.undo();
    expect([d.sprite.width, d.sprite.height]).toEqual([3, 2]);
    expect([...d.activeCel.image.pixels]).toEqual([A, B, A, B, A, B]);
    d.redo();
    expect([...d.activeCel.image.pixels]).toEqual([B]);
  });

  it('applies to every layer and frame and to the selection mask', () => {
    const d = doc();
    const layer = { id: newId('layer'), name: 'L2', visible: true, opacity: 255 };
    d.sprite.layers.push(layer);
    d.sprite.frames.push({ duration: 100 });
    const img = { width: 3, height: 2, pixels: new Uint32Array([1, 2, 3, 4, 5, 6]) };
    d.sprite.cels.set(celKey(layer.id, 1), { layerId: layer.id, frame: 1, x: 0, y: 0, image: img });
    d.setSelection(rectSelection(3, 2, { x: 2, y: 0, w: 1, h: 2 }));
    d.resizeCanvas(4, 2, 3); // anchor middle-left: content stays at x = 0
    const other = d.sprite.cels.get(celKey(layer.id, 1))!.image;
    expect([...other.pixels]).toEqual([1, 2, 3, 0, 4, 5, 6, 0]);
    expect([...d.selection.mask!]).toEqual([0, 0, 1, 0, 0, 0, 1, 0]);
    expect(d.selection.bounds).toEqual({ x: 2, y: 0, w: 1, h: 2 });
    d.resizeCanvas(2, 2, 3); // crops the selected column away: no selection left
    expect(d.selection.mask).toBeNull();
    d.undo();
    d.undo();
    expect([...d.selection.mask!]).toEqual([0, 0, 1, 0, 0, 1]);
    expect(d.sprite.cels.get(celKey(layer.id, 1))!.image).toBe(img);
  });

  it('notifies views of the structure change and estimates memory', () => {
    const d = doc();
    let calls = 0;
    d.onStructure(() => calls++);
    d.resizeCanvas(4, 4, 0);
    d.undo();
    expect(calls).toBe(2);
    expect(estimateResizedBytes(d.sprite, 4096, 4096)).toBe(4096 * 4096 * 4);
  });

  it('pencil strokes after a resize undo in the right order', () => {
    const d = doc();
    d.resizeCanvas(4, 2, 0);
    const img = d.activeCel.image;
    d.recorder.begin(img);
    img.pixels[3] = A;
    d.recorder.touch(3, 0, 1, 1);
    d.pushApplied(d.recorder.finish('stroke')!);
    d.undo();
    d.undo();
    expect([...d.activeCel.image.pixels]).toEqual([A, B, A, B, A, B]);
    d.redo();
    d.redo();
    expect(d.activeCel.image.pixels[3]).toBe(A);
  });
});
