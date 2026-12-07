import { describe, expect, it } from 'vitest';
import {
  addTag,
  clearCel,
  deleteFrames,
  insertFrame,
  linkCels,
  linkCount,
  makeTag,
  moveCel,
  moveFrames,
  setFrameDurations,
  tagAt,
  unlinkCel,
} from './timeline';
import { celKey, cleanTagName, createSprite, getCel, MAX_TAG_NAME, type Sprite } from './sprite';

/** Sprite with `n` frames; frame f's cel has pixel 0 = f + 1 (so frames are identifiable). */
function sprite(n: number): Sprite {
  const sp = createSprite(2, 2);
  const id = sp.layers[0]!.id;
  for (let f = 1; f < n; f++) insertFrame(sp, f, { copyOf: 0 });
  for (let f = 0; f < n; f++) getCel(sp, id, f)!.image.pixels[0] = f + 1;
  return sp;
}
const marks = (sp: Sprite) =>
  sp.frames.map((_, f) => getCel(sp, sp.layers[0]!.id, f)?.image.pixels[0] ?? 0);

describe('frames', () => {
  it('insert: empty or copied (independent or linked); later cels shift; tags grow', () => {
    const sp = sprite(3);
    addTag(sp, { name: 'a', from: 0, to: 2 });
    addTag(sp, { name: 'b', from: 2, to: 2 });
    insertFrame(sp, 1);
    expect(marks(sp)).toEqual([1, 0, 2, 3]);
    expect(sp.tags.map((t) => [t.from, t.to])).toEqual([
      [0, 3],
      [3, 3],
    ]);
    insertFrame(sp, 4, { copyOf: 3 });
    const id = sp.layers[0]!.id;
    expect(getCel(sp, id, 4)!.image).not.toBe(getCel(sp, id, 3)!.image);
    expect(marks(sp)).toEqual([1, 0, 2, 3, 3]);
    insertFrame(sp, 5, { copyOf: 0, linked: true });
    expect(getCel(sp, id, 5)!.image).toBe(getCel(sp, id, 0)!.image);
    expect(linkCount(sp, getCel(sp, id, 0)!)).toBe(2);
    // Every cel's own frame field matches its key.
    for (const [k, c] of sp.cels) expect(k).toBe(celKey(c.layerId, c.frame));
  });

  it('delete a range; at least one frame stays; tags shrink or go', () => {
    const sp = sprite(5);
    addTag(sp, { name: 'in', from: 1, to: 2 });
    addTag(sp, { name: 'over', from: 0, to: 4 });
    expect(deleteFrames(sp, 1, 2)).toBe(true);
    expect(marks(sp)).toEqual([1, 4, 5]);
    expect(sp.tags.map((t) => [t.name, t.from, t.to])).toEqual([['over', 0, 2]]);
    expect(deleteFrames(sp, 0, 2)).toBe(false);
    expect(sp.frames).toHaveLength(3);
  });

  it('move a block of frames; cels travel with them', () => {
    const sp = sprite(5);
    moveFrames(sp, 1, 2, 3);
    expect(marks(sp)).toEqual([1, 4, 5, 2, 3]);
    moveFrames(sp, 4, 4, 0);
    expect(marks(sp)).toEqual([3, 1, 4, 5, 2]);
    expect(moveFrames(sp, 0, 0, 0)).toBe(false);
  });

  it('durations: a range at once, clamped to 1–65535 ms', () => {
    const sp = sprite(3);
    setFrameDurations(sp, 0, 1, 250);
    setFrameDurations(sp, 2, 2, 1e9);
    expect(sp.frames.map((f) => f.duration)).toEqual([250, 250, 65535]);
    expect(setFrameDurations(sp, 0, 0, 250)).toBe(false);
    setFrameDurations(sp, 0, 0, Number.NaN);
    expect(sp.frames[0]!.duration).toBe(100);
  });
});

describe('cels', () => {
  it('link, unlink, clear (empty cels are not stored)', () => {
    const sp = sprite(3);
    const id = sp.layers[0]!.id;
    expect(linkCels(sp, id, 0, 2)).toBe(true);
    const a = getCel(sp, id, 0)!.image;
    expect(getCel(sp, id, 2)!.image).toBe(a);
    a.pixels[1] = 9; // an edit on frame 0 shows on every linked frame
    expect(getCel(sp, id, 1)!.image.pixels[1]).toBe(9);
    expect(unlinkCel(sp, id, 1)).toBe(true);
    expect(getCel(sp, id, 1)!.image).not.toBe(a);
    expect(getCel(sp, id, 1)!.image.pixels[1]).toBe(9);
    expect(unlinkCel(sp, id, 1)).toBe(false);
    expect(clearCel(sp, id, 2)).toBe(true);
    expect(sp.cels.has(celKey(id, 2))).toBe(false);
  });

  it('move and copy a cel by drag; the target is replaced', () => {
    const sp = sprite(3);
    const id = sp.layers[0]!.id;
    expect(moveCel(sp, { layerId: id, frame: 0 }, { layerId: id, frame: 2 }, false)).toBe(true);
    expect(marks(sp)).toEqual([0, 2, 1]);
    expect(moveCel(sp, { layerId: id, frame: 1 }, { layerId: id, frame: 0 }, true)).toBe(true);
    expect(marks(sp)).toEqual([2, 2, 1]);
    expect(getCel(sp, id, 0)!.image).not.toBe(getCel(sp, id, 1)!.image);
    expect(moveCel(sp, { layerId: id, frame: 0 }, { layerId: id, frame: 9 }, false)).toBe(false);
  });
});

describe('tags', () => {
  it('names are cleaned user text; ranges, direction and repeat are validated', () => {
    const sp = sprite(4);
    const t = makeTag(sp, {
      name: '  <b>walk</b>\u0000‮ ',
      from: 3,
      to: 1,
      direction: 'sideways' as never,
      repeat: -4,
    })!;
    expect(t.name).toBe('<b>walk</b>');
    expect([t.from, t.to]).toEqual([1, 3]);
    expect(t.direction).toBe('forward');
    expect(t.repeat).toBe(0);
    expect(cleanTagName('x'.repeat(500))).toHaveLength(MAX_TAG_NAME);
    expect(makeTag(sp, { name: '', from: -5, to: 99 })).toMatchObject({
      name: 'Tag',
      from: 0,
      to: 3,
    });
  });

  it('tagAt picks the innermost tag', () => {
    const sp = sprite(6);
    addTag(sp, { name: 'all', from: 0, to: 5 });
    addTag(sp, { name: 'run', from: 2, to: 3 });
    expect(tagAt(sp, 2)!.name).toBe('run');
    expect(tagAt(sp, 5)!.name).toBe('all');
  });
});
