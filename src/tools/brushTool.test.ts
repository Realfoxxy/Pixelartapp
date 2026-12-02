import { describe, expect, it } from 'vitest';
import { getBrush } from '../core/brush';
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
    expect([...getBrush(3, 'circle').mask]).toEqual([0, 1, 0, 1, 1, 1, 0, 1, 0]);
    expect(getBrush(3, 'square').mask.every((v) => v === 1)).toBe(true);
    expect(getBrush(100, 'square').size).toBe(64);
    expect(getBrush(0, 'square').size).toBe(1);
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
