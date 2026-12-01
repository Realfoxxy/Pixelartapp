import { describe, expect, it } from 'vitest';
import { DocumentSession } from './documentSession';

describe('DocumentSession', () => {
  it('keeps separate histories per document and emits dirty rects on undo', () => {
    const a = DocumentSession.create('a', 4, 4);
    const b = DocumentSession.create('b', 4, 4);
    const img = a.activeCel.image;
    a.recorder.begin(img);
    img.pixels[5] = 0xff0000ff;
    a.recorder.touch(1, 1, 1, 1);
    a.pushApplied(a.recorder.finish('stroke')!);
    expect(a.history.canUndo).toBe(true);
    expect(b.history.canUndo).toBe(false);

    const rects: unknown[] = [];
    a.onPixels((_img, r) => rects.push({ ...r }));
    a.undo();
    expect(img.pixels[5]).toBe(0);
    expect(rects).toEqual([{ x: 1, y: 1, w: 1, h: 1 }]);
  });
});
