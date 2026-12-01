import { describe, expect, it } from 'vitest';
import { createImage, readRect } from '../core/image';
import type { Command } from './command';
import { UndoHistory } from './history';
import { PixelDiffCommand } from './pixelDiff';
import { StrokeRecorder } from './strokeRecorder';

function paint(image: ReturnType<typeof createImage>, x: number, y: number, c: number) {
  image.pixels[y * image.width + x] = c;
}

describe('PixelDiffCommand + UndoHistory', () => {
  it('stores only the dirty rect and restores pixels on undo/redo', () => {
    const img = createImage(8, 8);
    img.pixels.fill(1);
    const rec = new StrokeRecorder();
    rec.begin(img);
    paint(img, 2, 3, 7);
    rec.touch(2, 3, 1, 1);
    paint(img, 4, 5, 9);
    rec.touch(4, 5, 1, 1);
    const cmd = rec.finish('stroke')!;
    expect(cmd.rect).toEqual({ x: 2, y: 3, w: 3, h: 3 });
    expect(cmd.byteSize).toBeLessThan(img.pixels.byteLength);

    const h = new UndoHistory();
    h.push(cmd);
    const afterPixels = img.pixels.slice();
    h.undo();
    expect(img.pixels.every((p) => p === 1)).toBe(true);
    h.redo();
    expect(img.pixels).toEqual(afterPixels);
  });

  it('returns null for a stroke that changed nothing', () => {
    const img = createImage(4, 4);
    const rec = new StrokeRecorder();
    rec.begin(img);
    paint(img, 1, 1, 0);
    rec.touch(1, 1, 1, 1);
    expect(rec.finish('noop')).toBeNull();
  });

  it('cancel restores pixels exactly and creates no undo step', () => {
    const img = createImage(4, 4);
    img.pixels.fill(5);
    const rec = new StrokeRecorder();
    rec.begin(img);
    paint(img, 0, 0, 1);
    paint(img, 3, 3, 1);
    rec.touch(0, 0, 1, 1);
    rec.touch(3, 3, 1, 1);
    rec.touch(-5, -5, 2, 2); // off-canvas touches are clipped safely
    const restored = rec.cancel();
    expect(restored).toEqual({ x: 0, y: 0, w: 4, h: 4 });
    expect(img.pixels.every((p) => p === 5)).toBe(true);
    expect(rec.active).toBe(false);
  });

  it('pushing a new step clears redo', () => {
    const img = createImage(2, 1);
    const h = new UndoHistory();
    const r = { x: 0, y: 0, w: 1, h: 1 };
    h.execute(new PixelDiffCommand('a', img, r, new Uint32Array([0]), new Uint32Array([1])));
    h.undo();
    expect(h.canRedo).toBe(true);
    h.execute(new PixelDiffCommand('b', img, r, new Uint32Array([0]), new Uint32Array([2])));
    expect(h.canRedo).toBe(false);
    expect([...readRect(img.pixels, 2, r)]).toEqual([2]);
  });

  it('drops the oldest steps beyond the step limit', () => {
    const h = new UndoHistory(3, Infinity);
    const log: string[] = [];
    const mk = (n: string): Command => ({
      label: n,
      byteSize: 1,
      do: () => log.push('do' + n),
      undo: () => log.push('undo' + n),
    });
    for (const n of ['1', '2', '3', '4', '5']) h.push(mk(n));
    expect(h.undoCount).toBe(3);
    while (h.undo());
    expect(log).toEqual(['undo5', 'undo4', 'undo3']);
  });

  it('drops the oldest steps beyond the byte limit', () => {
    const h = new UndoHistory(200, 100);
    const mk = (size: number): Command => ({ label: 'x', byteSize: size, do() {}, undo() {} });
    h.push(mk(40));
    h.push(mk(40));
    h.push(mk(40));
    expect(h.undoCount).toBe(2);
    expect(h.byteSize).toBe(80);
  });
});
