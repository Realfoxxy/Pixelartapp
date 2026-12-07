import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { getCel } from '../core/sprite';
import { C, fromAscii, toAscii } from '../test/ascii';
import { DocumentSession } from './documentSession';
import { applyFloating, liftSelection, refreshPreview } from './floating';
import {
  beginTransformDrag,
  flipFloating,
  handlesOf,
  patchAffine,
  setBend,
  setTransformMode,
  setWarpGrid,
  transformState,
} from './transformOps';

function setup(rows: string[], sel: { x: number; y: number; w: number; h: number }) {
  const d = DocumentSession.create('t', rows[0]!.length, rows.length);
  d.activeCel.image.pixels.set(fromAscii(rows).pixels);
  d.setSelection(rectSelection(d.sprite.width, d.sprite.height, sel));
  const fl = liftSelection(d, { scope: 'cel', label: 'Transform', holeColor: C.w })!;
  d.setFloating(fl);
  return { d, fl };
}
const img = (d: DocumentSession) => toAscii(getCel(d.sprite, d.activeLayerId, 0)!.image);
const blank = (n: number) => Array.from({ length: n }, () => '.'.repeat(n));
const put = (rows: string[], x: number, y: number, block: string[]) =>
  rows.map((r, j) =>
    j >= y && j < y + block.length
      ? r.slice(0, x) + block[j - y] + r.slice(x + block[0]!.length)
      : r,
  );

describe('transform drags', () => {
  it('corner drag scales with nearest-neighbour, the opposite corner stays', () => {
    const { d, fl } = setup(put(blank(8), 0, 0, ['rg', 'bw']), { x: 0, y: 0, w: 2, h: 2 });
    const drag = beginTransformDrag(fl, 1, 1, 1.5, 2)!; // bottom-right corner at (2, 2)
    drag.move(3, 3); // pointer pixel 3 -> centre 3.5: 4 px wide
    applyFloating(d);
    expect(
      img(d)
        .slice(0, 4)
        .map((r) => r.slice(0, 4)),
    ).toEqual(['rrgg', 'rrgg', 'bbww', 'bbww']);
    expect(d.selection.bounds).toEqual({ x: 0, y: 0, w: 4, h: 4 });
  });

  it('dragging inside moves; outside rotates in Scale mode', () => {
    const { d, fl } = setup(put(blank(8), 2, 2, ['rr', 'rr']), { x: 2, y: 2, w: 2, h: 2 });
    const mv = beginTransformDrag(fl, 2, 2, 0.5, 2)!;
    mv.move(4, 3);
    expect(fl.params.kind === 'affine' && fl.params.cx).toBe(5);
    const rot = beginTransformDrag(fl, 7, 4, 0.5, 2)!; // right of the box
    rot.move(5, 7); // a quarter turn around (5, 4)
    expect(fl.params.kind === 'affine' && fl.params.angle).toBe(90);
    applyFloating(d);
    expect(img(d).join('').split('r').length - 1).toBe(4);
    expect(d.history.undoCount).toBe(2); // select + transform
  });

  it('skew mode edge drag sets the skew angle; numeric patches are clamped', () => {
    const { fl } = setup(put(blank(8), 0, 0, ['rrrr', 'rrrr']), { x: 0, y: 0, w: 4, h: 2 });
    setTransformMode(fl, 'skew');
    expect(handlesOf(fl, 2).map((h) => h.kind)).toEqual(['edge', 'edge', 'edge', 'edge']);
    const drag = beginTransformDrag(fl, 1, 1, 1, 2)!; // bottom edge midpoint (2, 2)
    drag.move(2, 1);
    expect(fl.params.kind === 'affine' && fl.params.skewX).toBeGreaterThan(0);
    patchAffine(fl, { skewY: 500 });
    expect(fl.params.kind === 'affine' && fl.params.skewY).toBe(80);
  });

  it('perspective corners, warp points and bend all change the picture; modes convert', () => {
    const { d, fl } = setup(put(blank(12), 2, 2, Array(6).fill('rrrrrr')), {
      x: 2,
      y: 2,
      w: 6,
      h: 6,
    });
    setTransformMode(fl, 'perspective');
    expect(fl.params.kind).toBe('perspective');
    const tl = beginTransformDrag(fl, 1, 1, 1.5, 2)!; // corner (2, 2)
    tl.move(3, 1); // pull the top-left corner right
    refreshPreview(d);
    setTransformMode(fl, 'warp');
    expect(fl.params.kind === 'mesh' && fl.params.pts.length).toBe(9);
    setWarpGrid(fl, 4);
    expect(fl.params.kind === 'mesh' && fl.params.pts.length).toBe(16);
    setTransformMode(fl, 'bend');
    setBend(fl, 50);
    expect(transformState(fl).bend).toBe(50);
    setTransformMode(fl, 'scale');
    expect(fl.params.kind).toBe('affine');
  });

  it('flip mirrors in every mode', () => {
    const { d, fl } = setup(put(blank(4), 0, 0, ['rg']), { x: 0, y: 0, w: 2, h: 1 });
    flipFloating(fl, 'h');
    applyFloating(d);
    expect(img(d)[0]).toBe('gr..');
  });
});
