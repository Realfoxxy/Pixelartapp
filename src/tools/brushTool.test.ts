import { describe, expect, it } from 'vitest';
import { getBrush } from '../core/brush';
import { bresenhamLine } from '../core/line';
import { alpha, packRgba } from '../core/color';
import { selectionFromMask } from '../core/selection';
import { DocumentSession } from '../state/documentSession';
import { createBrushTool } from './brushTool';
import type { ToolContext } from './tool';

const RED = packRgba(255, 0, 0, 255);

function ctx(session: DocumentSession, extra: Partial<ToolContext> = {}): ToolContext {
  return { session, color: RED, brushSize: 1, brushShape: 'square', mask: null, ...extra };
}

describe('brush shapes', () => {
  it('builds square and circle masks', () => {
    expect([...getBrush(2, 'circle').mask]).toEqual([0, 1, 0, 1, 1, 1, 0, 1, 0]);
    expect(getBrush(3, 'square').mask.every((v) => v === 1)).toBe(true);
    expect(getBrush(100, 'square').size).toBe(64);
    expect(getBrush(0, 'square').size).toBe(1);
  });

  it('the preview cursor is the stamped mask at the same hot spot', () => {
    const pencil = createBrushTool('pencil');
    for (const shape of ['circle', 'square'] as const) {
      for (let n = 1; n <= 6; n++) {
        const b = getBrush(n, shape);
        expect(
          pencil.preview(10, 10, {
            brushSize: n,
            brushShape: shape,
            brushAngle: 0,
            sprayRadius: 1,
          }),
        ).toEqual({
          x: 10 - b.offset,
          y: 10 - b.offset,
          w: b.span,
          h: b.span,
          mask: b.mask,
        });
      }
    }
  });
});

describe('pencil / eraser', () => {
  it('a fast stroke (two far-apart samples) leaves no gaps', () => {
    const s = DocumentSession.create('t', 32, 32);
    const pencil = createBrushTool('pencil');
    pencil.down(ctx(s), 1, 1);
    pencil.move(30, 20);
    pencil.up();
    const px = s.activeCel.image.pixels;
    let painted = 0;
    for (const p of px) if (p === RED) painted++;
    expect(painted).toBe(30); // max(|dx|, |dy|) + 1
    expect(px[1 * 32 + 1]).toBe(RED);
    expect(px[20 * 32 + 30]).toBe(RED);
    expect(s.history.undoCount).toBe(1);
  });

  it('clips stamps at the canvas edge', () => {
    const s = DocumentSession.create('t', 4, 4);
    const pencil = createBrushTool('pencil');
    pencil.down(ctx(s, { brushSize: 5 }), 0, 0);
    pencil.up();
    expect(s.activeCel.image.pixels.filter((p) => p === RED)).toHaveLength(9);
  });

  it('eraser writes fully transparent pixels', () => {
    const s = DocumentSession.create('t', 4, 4);
    s.activeCel.image.pixels.fill(RED);
    const eraser = createBrushTool('eraser');
    eraser.down(ctx(s, { brushSize: 2 }), 2, 2);
    eraser.up();
    const px = s.activeCel.image.pixels;
    expect(px[1 * 4 + 1]).toBe(0);
    expect(alpha(px[2 * 4 + 2]!)).toBe(0);
    expect(px[0]).toBe(RED);
  });

  it('never changes pixels outside the mask', () => {
    const s = DocumentSession.create('t', 8, 8);
    const mask = new Uint8Array(64);
    for (let y = 2; y < 5; y++) for (let x = 2; x < 5; x++) mask[y * 8 + x] = 1;
    const pencil = createBrushTool('pencil');
    pencil.down(ctx(s, { brushSize: 8, mask }), 0, 0);
    pencil.move(7, 7);
    pencil.up();
    const px = s.activeCel.image.pixels;
    for (let i = 0; i < 64; i++) expect(px[i] === RED).toBe(mask[i] === 1);
  });

  it('cancel restores pixels and records no undo step', () => {
    const s = DocumentSession.create('t', 8, 8);
    const pencil = createBrushTool('pencil');
    pencil.down(ctx(s), 0, 0);
    pencil.move(7, 7);
    pencil.cancel();
    expect(s.activeCel.image.pixels.every((p) => p === 0)).toBe(true);
    expect(s.history.canUndo).toBe(false);
  });

  it.each(['pencil', 'eraser'] as const)(
    '%s changes nothing outside the document selection (any brush, fast strokes, undo/redo)',
    (id) => {
      const W = 16;
      const s = DocumentSession.create('t', W, W);
      const px = s.activeCel.image.pixels;
      const BLUE = packRgba(0, 0, 255, 128);
      px.fill(BLUE);
      // Irregular mask: a ring plus a single isolated pixel.
      const m = new Uint8Array(W * W);
      for (let y = 3; y < 12; y++) for (let x = 3; x < 12; x++) m[y * W + x] = 1;
      for (let y = 6; y < 9; y++) for (let x = 6; x < 9; x++) m[y * W + x] = 0;
      m[14 * W + 1] = 1;
      s.setSelection(selectionFromMask(m, W, W));
      const before = px.slice();
      const tool = createBrushTool(id);
      for (const [size, shape] of [
        [1, 'square'],
        [5, 'circle'],
        [64, 'square'],
      ] as const) {
        tool.down(ctx(s, { brushSize: size, brushShape: shape, mask: s.selection.mask }), -5, -5);
        tool.move(20, 20);
        tool.move(0, 15);
        tool.move(15, 0);
        tool.up();
      }
      const expected = id === 'pencil' ? RED : 0;
      for (let i = 0; i < W * W; i++) expect(px[i]).toBe(m[i] ? expected : before[i]);
      s.undo();
      s.undo();
      s.undo();
      expect([...px]).toEqual([...before]);
      s.redo();
      for (let i = 0; i < W * W; i++) if (!m[i]) expect(px[i]).toBe(before[i]);
    },
  );
});

/** Indices of the 1-px Bresenham line a -> b in a W-wide image. */
function lineSet(W: number, x0: number, y0: number, x1: number, y1: number): Set<number> {
  const out = new Set<number>();
  bresenhamLine(x0, y0, x1, y1, (x, y) => out.add(y * W + x));
  return out;
}

function painted(px: Uint32Array, color: number): Set<number> {
  const out = new Set<number>();
  px.forEach((p, i) => {
    if (p === color) out.add(i);
  });
  return out;
}

describe('hold-to-straighten (line mode)', () => {
  it('replaces the freehand stroke with exactly the Bresenham line start -> end', () => {
    const W = 32;
    const s = DocumentSession.create('t', W, W);
    const pencil = createBrushTool('pencil');
    pencil.down(ctx(s), 2, 3);
    pencil.move(10, 20); // wobbly freehand path
    pencil.move(25, 4);
    pencil.move(17, 11);
    expect(pencil.straighten!()).toBe(true);
    expect(painted(s.activeCel.image.pixels, RED)).toEqual(lineSet(W, 2, 3, 17, 11));
    // Keep moving: the end point follows, the line stays exact.
    pencil.move(29, 26);
    pencil.move(30, 9);
    pencil.up();
    expect(painted(s.activeCel.image.pixels, RED)).toEqual(lineSet(W, 2, 3, 30, 9));
    expect(s.history.undoCount).toBe(1);
    s.undo();
    expect(s.activeCel.image.pixels.every((p) => p === 0)).toBe(true);
    s.redo();
    expect(painted(s.activeCel.image.pixels, RED)).toEqual(lineSet(W, 2, 3, 30, 9));
  });

  it('keeps the original pixels under the discarded freehand path and the brush size', () => {
    const W = 16;
    const s = DocumentSession.create('t', W, W);
    const BLUE = packRgba(0, 0, 255, 255);
    s.activeCel.image.pixels.fill(BLUE);
    const eraser = createBrushTool('eraser');
    eraser.down(ctx(s, { brushSize: 3 }), 2, 2);
    eraser.move(2, 13);
    eraser.move(13, 13);
    eraser.straighten!();
    eraser.up();
    const px = s.activeCel.image.pixels;
    const expected = new Set<number>();
    bresenhamLine(2, 2, 13, 13, (x, y) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          expected.add((y + dy) * W + x + dx);
        }
    });
    expect(painted(px, 0)).toEqual(expected);
    expect(s.history.undoCount).toBe(1);
  });

  it.each(['pencil', 'eraser'] as const)(
    '%s line never changes pixels outside the selection',
    (id) => {
      const W = 16;
      const s = DocumentSession.create('t', W, W);
      const px = s.activeCel.image.pixels;
      const GREEN = packRgba(0, 255, 0, 77);
      px.fill(GREEN);
      const m = new Uint8Array(W * W);
      for (let y = 4; y < 12; y++) for (let x = 0; x < 8; x++) m[y * W + x] = 1;
      s.setSelection(selectionFromMask(m, W, W));
      const before = px.slice();
      const tool = createBrushTool(id);
      tool.down(ctx(s, { brushSize: 4, brushShape: 'circle', mask: s.selection.mask }), 0, 0);
      tool.move(15, 3);
      tool.straighten!();
      tool.move(15, 15);
      tool.up();
      tool.down(ctx(s, { mask: s.selection.mask, lineFrom: { x: 15, y: 15 } }), 0, 8);
      tool.up();
      for (let i = 0; i < W * W; i++) if (!m[i]) expect(px[i]).toBe(before[i]);
      expect(px.some((p, i) => m[i] && p !== before[i])).toBe(true);
    },
  );

  it('cancel after a snap restores everything', () => {
    const s = DocumentSession.create('t', 8, 8);
    const pencil = createBrushTool('pencil');
    pencil.down(ctx(s), 0, 0);
    pencil.move(7, 3);
    pencil.straighten!();
    pencil.move(7, 7);
    pencil.cancel();
    expect(s.activeCel.image.pixels.every((p) => p === 0)).toBe(true);
    expect(s.history.canUndo).toBe(false);
  });
});

describe('Shift line', () => {
  it('draws from the previous stroke end point in this document, as one undo step', () => {
    const W = 32;
    const a = DocumentSession.create('a', W, W);
    const b = DocumentSession.create('b', W, W);
    const pencil = createBrushTool('pencil');
    expect(a.lastStrokePoint).toBeNull();
    pencil.down(ctx(a), 1, 1);
    pencil.move(4, 6);
    pencil.up();
    expect(a.lastStrokePoint).toEqual({ x: 4, y: 6 });
    expect(b.lastStrokePoint).toBeNull(); // per document
    const before = a.activeCel.image.pixels.slice();
    pencil.down(ctx(a, { lineFrom: a.lastStrokePoint }), 20, 9); // live preview while dragging
    pencil.move(28, 30);
    pencil.up();
    const px = a.activeCel.image.pixels;
    const expected = painted(before, RED);
    for (const i of lineSet(W, 4, 6, 28, 30)) expected.add(i);
    expect(painted(px, RED)).toEqual(expected);
    expect(a.history.undoCount).toBe(2);
    expect(a.lastStrokePoint).toEqual({ x: 28, y: 30 });
    a.undo();
    expect([...px]).toEqual([...before]);
  });

  it('straighten() is a no-op while already drawing a line', () => {
    const s = DocumentSession.create('t', 8, 8);
    const pencil = createBrushTool('pencil');
    pencil.down(ctx(s, { lineFrom: { x: 0, y: 0 } }), 7, 7);
    expect(pencil.straighten!()).toBe(false);
    pencil.up();
  });
});
