import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { getCel } from '../core/sprite';
import { C, fromAscii, toAscii } from '../test/ascii';
import { DocumentSession } from './documentSession';
import {
  applyFloating,
  cancelFloating,
  floatOverlays,
  liftSelection,
  pasteFloating,
  refreshPreview,
} from './floating';
import { compositeFrame, compositePlan, runPlan } from '../core/composite';
import { bytesOf, createImage } from '../core/image';
import { insertFrame } from '../core/timeline';

function doc(rows: string[]) {
  const d = DocumentSession.create('t', rows[0]!.length, rows.length);
  d.activeCel.image.pixels.set(fromAscii(rows).pixels);
  return d;
}
const img = (d: DocumentSession, frame = 0) =>
  toAscii(getCel(d.sprite, d.activeLayerId, frame)!.image);

const lift = (d: DocumentSession, scope: 'cel' | 'layerFrames' | 'frameLayers' | 'all' = 'cel') => {
  const fl = liftSelection(d, { scope, label: 'Move', holeColor: C.w });
  if (fl) d.setFloating(fl);
  return fl;
};

describe('floating pixels', () => {
  it('lifting cuts a hole; moving then applying is one undo step that moves the selection', () => {
    const d = doc(['rg..', 'bw..', '....']);
    d.setSelection(rectSelection(4, 3, { x: 0, y: 0, w: 1, h: 2 }));
    const fl = lift(d)!;
    expect(img(d)).toEqual(['.g..', '.w..', '....']);
    if (fl.params.kind === 'affine') fl.setParams({ ...fl.params, cx: fl.params.cx + 2 });
    refreshPreview(d);
    // The preview composite equals the applied result.
    const plan = compositePlan(d.sprite, 0, floatOverlays(d));
    const shown = createImage(4, 3);
    runPlan(plan, { x: 0, y: 0, w: 4, h: 3 }, bytesOf(shown));
    expect(toAscii(shown)).toEqual(['.gr.', '.wb.', '....']);
    const undo = d.history.undoCount;
    expect(applyFloating(d)).toBe(true);
    expect(img(d)).toEqual(['.gr.', '.wb.', '....']);
    expect(d.selection.bounds).toEqual({ x: 2, y: 0, w: 1, h: 2 });
    expect(d.history.undoCount).toBe(undo + 1);
    expect(d.floating).toBeNull();
    d.undo();
    expect(img(d)).toEqual(['rg..', 'bw..', '....']);
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 1, h: 2 });
    d.redo();
    expect(img(d)).toEqual(['.gr.', '.wb.', '....']);
  });

  it('cancel restores every cel and records nothing', () => {
    const d = doc(['rg', 'bw']);
    d.setSelection(rectSelection(2, 2, { x: 0, y: 0, w: 2, h: 1 }));
    const n = d.history.undoCount;
    lift(d);
    cancelFloating(d);
    expect(img(d)).toEqual(['rg', 'bw']);
    expect(d.history.undoCount).toBe(n);
  });

  it('transparent floating pixels keep what is below; content leaving the canvas is cut', () => {
    const d = doc(['r.g', 'www']);
    d.setSelection(rectSelection(3, 2, { x: 0, y: 0, w: 3, h: 1 }));
    const fl = lift(d)!;
    if (fl.params.kind === 'affine')
      fl.setParams({ ...fl.params, cy: fl.params.cy + 1, cx: fl.params.cx + 1 });
    applyFloating(d);
    expect(img(d)).toEqual(['...', 'wrw']);
  });

  it('no selection lifts the layer content; background holes get the background color', () => {
    const d = doc(['.r', '..']);
    const fl = lift(d)!;
    expect(fl.bounds).toEqual({ x: 1, y: 0, w: 1, h: 1 });
    cancelFloating(d);
    d.activeLayer.type = 'background';
    d.setSelection(rectSelection(2, 2, { x: 1, y: 0, w: 1, h: 1 }));
    lift(d);
    expect(img(d)[0]).toBe('.w');
    cancelFloating(d);
  });

  it('scope all frames moves the same region in every frame (linked images once)', () => {
    const d = doc(['r.', '..']);
    insertFrame(d.sprite, 1, { copyOf: 0 });
    d.setSelection(rectSelection(2, 2, { x: 0, y: 0, w: 1, h: 1 }));
    const fl = lift(d, 'layerFrames')!;
    expect(fl.pieces.length).toBe(2);
    if (fl.params.kind === 'affine') fl.setParams({ ...fl.params, cy: fl.params.cy + 1 });
    applyFloating(d);
    expect(img(d, 0)).toEqual(['..', 'r.']);
    expect(img(d, 1)).toEqual(['..', 'r.']);
    d.undo();
    expect(img(d, 1)).toEqual(['r.', '..']);
  });

  it('a paste floats over the cel without a hole and applies once', () => {
    const d = doc(['ww', 'ww']);
    const px = fromAscii(['r']).pixels;
    const fl = pasteFloating(d, px, new Uint8Array([1]), 1, 1, { x: 1, y: 1 }, undefined, 'Paste')!;
    d.setFloating(fl);
    refreshPreview(d);
    applyFloating(d);
    expect(img(d)).toEqual(['ww', 'wr']);
    expect(d.selection.bounds).toEqual({ x: 1, y: 1, w: 1, h: 1 });
    expect(toAscii(compositeFrame(d.sprite, 0))).toEqual(['ww', 'wr']);
  });
});
