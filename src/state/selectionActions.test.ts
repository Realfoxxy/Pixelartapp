import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { C, fromAscii, toAscii } from '../test/ascii';
import { createTools } from '../tools/index';
import { defaultToolOptions } from '../tools/toolOptions';
import { DocumentSession } from './documentSession';
import * as sel from './selectionActions';

function doc(rows: string[]) {
  const d = DocumentSession.create('t', rows[0]!.length, rows.length);
  d.activeCel.image.pixels.set(fromAscii(rows).pixels);
  return d;
}

describe('selection commands', () => {
  it('deselect / reselect / invert / layer content are one undo step each', () => {
    const d = doc(['.r..', '.rr.', '....']);
    sel.selectLayerContent(d);
    expect(d.selection.bounds).toEqual({ x: 1, y: 0, w: 2, h: 2 });
    sel.deselect(d);
    expect(sel.canReselect(d)).toBe(true);
    sel.reselect(d);
    expect(d.selection.bounds).toEqual({ x: 1, y: 0, w: 2, h: 2 });
    sel.invert(d);
    expect(d.selection.mask![0]).toBe(1);
    expect(d.selection.mask![1]).toBe(0);
    expect(d.history.undoCount).toBe(4);
    d.undo();
    expect(d.selection.mask![1]).toBe(1);
  });

  it('modify: expand, contract, border (inside the old edge)', () => {
    const d = doc(['......', '......', '......', '......', '......', '......']);
    d.setSelection(rectSelection(6, 6, { x: 1, y: 1, w: 4, h: 4 }));
    sel.modifySelection(d, 'expand', 1, 'square');
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 6, h: 6 });
    sel.modifySelection(d, 'contract', 2, 'square');
    expect(d.selection.bounds).toEqual({ x: 2, y: 2, w: 2, h: 2 });
    d.undo();
    sel.modifySelection(d, 'border', 1, 'square');
    expect(d.selection.mask![0]).toBe(1);
    expect(d.selection.mask![2 * 6 + 2]).toBe(0);
  });

  it('named selections: save, load with a mode, rename, delete; each undoable', () => {
    const d = doc(['....', '....']);
    d.setSelection(rectSelection(4, 2, { x: 0, y: 0, w: 1, h: 2 }));
    sel.saveNamedSelection(d, 'face');
    sel.deselect(d);
    const id = d.sprite.selections[0]!.id;
    sel.loadNamedSelection(d, id);
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 1, h: 2 });
    d.setSelection(rectSelection(4, 2, { x: 3, y: 0, w: 1, h: 1 }));
    sel.loadNamedSelection(d, id, 'add');
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    sel.renameNamedSelection(d, id, 'eye‮');
    expect(d.sprite.selections[0]!.name).toBe('eye');
    sel.deleteNamedSelection(d, id);
    expect(d.sprite.selections).toEqual([]);
    d.undo();
    d.undo();
    expect(d.sprite.selections[0]!.name).toBe('face');
  });

  it('canvas resize moves named selections with the canvas', () => {
    const d = doc(['....', '....']);
    d.setSelection(rectSelection(4, 2, { x: 0, y: 0, w: 1, h: 1 }));
    sel.saveNamedSelection(d, 'corner');
    d.resizeCanvas(6, 4, 8); // anchor bottom-right: content moves by (2, 2)
    expect(d.sprite.selections[0]!.mask.length).toBe(24);
    expect(d.sprite.selections[0]!.mask[2 * 6 + 2]).toBe(1);
    d.undo();
    expect(d.sprite.selections[0]!.mask.length).toBe(8);
  });
});

describe('quick mask', () => {
  it('brushes paint the mask (own undo); leaving it makes the selection in one step', () => {
    const d = doc(['....', '....']);
    d.setSelection(rectSelection(4, 2, { x: 0, y: 0, w: 1, h: 1 }));
    const before = d.history.undoCount;
    sel.enterQuickMask(d);
    expect(d.drawBlock).toBeNull();
    const pencil = createTools().pencil;
    const ctx = {
      session: d,
      color: C.g,
      brushSize: 1,
      brushShape: 'square' as const,
      options: defaultToolOptions(),
      mask: null,
    };
    pencil.down(ctx, 2, 1);
    pencil.up();
    pencil.down(ctx, 3, 1);
    pencil.up();
    d.undo(); // undoes the last quick-mask stroke only
    expect(d.history.undoCount).toBe(1);
    // The cel is untouched: brushes painted the mask.
    expect(toAscii(d.activeCel.image)).toEqual(['....', '....']);
    sel.exitQuickMask(d);
    expect(d.quickMask).toBeNull();
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 3, h: 2 });
    expect(d.selection.mask![1]).toBe(0);
    expect(d.history.undoCount).toBe(before + 1);
    d.undo();
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('any other edit leaves quick mask first (nothing lands in its history)', () => {
    const d = doc(['r...']);
    sel.enterQuickMask(d);
    sel.selectAllOf(d);
    expect(d.quickMask).toBeNull();
    expect(d.selection.bounds.w).toBe(4);
  });
});
