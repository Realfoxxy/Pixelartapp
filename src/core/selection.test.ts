import { describe, expect, it } from 'vitest';
import { DocumentSession } from '../state/documentSession';
import {
  isSelected,
  maskBounds,
  noSelection,
  rectSelection,
  selectAll,
  selectionFromMask,
} from './selection';

describe('selection mask', () => {
  it('computes bounds and treats an empty mask as no selection', () => {
    const m = new Uint8Array(16);
    expect(selectionFromMask(m, 4, 4).mask).toBeNull();
    m[1 * 4 + 2] = 1;
    m[3 * 4 + 1] = 1;
    expect(maskBounds(m, 4, 4)).toEqual({ x: 1, y: 1, w: 2, h: 3 });
  });

  it('clips rectangles to the canvas', () => {
    const s = rectSelection(4, 4, { x: -2, y: 2, w: 4, h: 9 });
    expect(s.bounds).toEqual({ x: 0, y: 2, w: 2, h: 2 });
    expect(isSelected(s, 4, 4, 1, 3)).toBe(true);
    expect(isSelected(s, 4, 4, 2, 3)).toBe(false);
    expect(isSelected(noSelection(), 4, 4, 3, 3)).toBe(true);
    expect(isSelected(noSelection(), 4, 4, 4, 3)).toBe(false);
    expect(selectAll(3, 2).mask!.every((v) => v === 1)).toBe(true);
  });

  it('create, change and clear are undoable steps that restore the exact mask', () => {
    const doc = DocumentSession.create('t', 8, 8);
    const a = rectSelection(8, 8, { x: 1, y: 1, w: 2, h: 2 });
    const b = rectSelection(8, 8, { x: 4, y: 3, w: 3, h: 4 });
    doc.setSelection(a);
    doc.setSelection(b);
    doc.setSelection(noSelection());
    expect(doc.history.undoCount).toBe(3);
    expect(doc.selection.mask).toBeNull();
    doc.undo();
    expect([...doc.selection.mask!]).toEqual([...b.mask!]);
    expect(doc.selection.bounds).toEqual(b.bounds);
    doc.undo();
    expect([...doc.selection.mask!]).toEqual([...a.mask!]);
    doc.undo();
    expect(doc.selection.mask).toBeNull();
    doc.redo();
    expect([...doc.selection.mask!]).toEqual([...a.mask!]);
  });

  it('stores only the bytes inside the union of the bounding boxes', () => {
    const doc = DocumentSession.create('t', 256, 256);
    doc.setSelection(rectSelection(256, 256, { x: 0, y: 0, w: 2, h: 2 }));
    expect(doc.history.byteSize).toBeLessThan(200);
  });
});
