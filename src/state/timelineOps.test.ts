import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { getCel } from '../core/sprite';
import { createTools } from '../tools/index';
import type { ToolContext } from '../tools/tool';
import { defaultToolOptions } from '../tools/toolOptions';
import { DocumentSession } from './documentSession';
import {
  addTag,
  clearCels,
  deleteSelectedFrames,
  duplicateFrames,
  linkCels,
  moveCel,
  moveSelectedFrames,
  newFrame,
  selectCel,
  setActiveFrame,
  setDuration,
  unlinkCels,
  updateTag,
} from './timelineOps';

const RED = packRgba(255, 0, 0, 255);

function pencil(doc: DocumentSession, x: number, y: number) {
  const t = createTools().pencil;
  const ctx: ToolContext = {
    session: doc,
    color: RED,
    brushSize: 1,
    brushShape: 'square',
    options: defaultToolOptions(),
    mask: doc.selection.mask,
  };
  t.down(ctx, x, y);
  t.up();
}

const cel = (doc: DocumentSession, f: number) => getCel(doc.sprite, doc.activeLayerId, f);

describe('timeline operations (each one undo step)', () => {
  it('new, duplicate, move, delete frames and durations; undo/redo restore exactly', () => {
    const doc = DocumentSession.create('t', 4, 4);
    pencil(doc, 0, 0);
    const steps0 = doc.history.undoCount;
    expect(newFrame(doc)).toBe(true);
    expect(doc.sprite.frames).toHaveLength(2);
    expect(doc.activeFrame).toBe(1);
    expect(cel(doc, 1)).toBeUndefined(); // a new frame is empty: costs nothing
    setActiveFrame(doc, 0);
    expect(duplicateFrames(doc)).toBe(true);
    expect(cel(doc, 1)!.image.pixels[0]).toBe(RED);
    expect(setDuration(doc, 40, { from: 0, to: 2 })).toBe(true);
    doc.frameSelection = { from: 0, to: 1 };
    expect(moveSelectedFrames(doc, 1)).toBe(true);
    expect(cel(doc, 0)).toBeUndefined();
    doc.frameSelection = null;
    setActiveFrame(doc, 0);
    expect(deleteSelectedFrames(doc)).toBe(true);
    expect(doc.sprite.frames).toHaveLength(2);
    expect(doc.history.undoCount).toBe(steps0 + 5);
    for (let i = 0; i < 5; i++) doc.undo();
    expect(doc.sprite.frames).toHaveLength(1);
    expect(doc.sprite.frames[0]!.duration).toBe(100);
    for (let i = 0; i < 5; i++) doc.redo();
    expect(doc.sprite.frames.map((f) => f.duration)).toEqual([40, 40]);
  });

  it('drawing on an empty cel creates it in the same undo step; no paint, no cel', () => {
    const doc = DocumentSession.create('t', 4, 4);
    newFrame(doc);
    const steps = doc.history.undoCount;
    pencil(doc, 1, 1);
    expect(cel(doc, 1)!.image.pixels[5]).toBe(RED);
    expect(doc.history.undoCount).toBe(steps + 1);
    doc.undo();
    expect(cel(doc, 1)).toBeUndefined();
    doc.redo();
    expect(cel(doc, 1)!.image.pixels[5]).toBe(RED);
    // A tap outside the canvas paints nothing: the empty cel stays empty, no step.
    newFrame(doc);
    const n = doc.history.undoCount;
    pencil(doc, -5, -5);
    expect(cel(doc, 2)).toBeUndefined();
    expect(doc.history.undoCount).toBe(n);
  });

  it('a linked cel edited on frame 1 changes every linked frame; undo restores all', () => {
    const doc = DocumentSession.create('t', 4, 4);
    duplicateFrames(doc, true);
    duplicateFrames(doc, true);
    expect(cel(doc, 0)!.image).toBe(cel(doc, 2)!.image);
    setActiveFrame(doc, 0);
    pencil(doc, 2, 2);
    for (const f of [0, 1, 2]) expect(cel(doc, f)!.image.pixels[10]).toBe(RED);
    doc.undo();
    for (const f of [0, 1, 2]) expect(cel(doc, f)!.image.pixels[10]).toBe(0);
    // Unlink frame 1: later edits stay on their own frame.
    doc.redo();
    setActiveFrame(doc, 1);
    expect(unlinkCels(doc)).toBe(true);
    pencil(doc, 0, 3);
    expect(cel(doc, 1)!.image.pixels[12]).toBe(RED);
    expect(cel(doc, 0)!.image.pixels[12]).toBe(0);
    // Link frames 0–2 again: one step.
    doc.frameSelection = { from: 0, to: 2 };
    expect(linkCels(doc)).toBe(true);
    expect(cel(doc, 1)!.image).toBe(cel(doc, 0)!.image);
  });

  it('clear and move/copy cels, tags: one step each, selection kept across frames', () => {
    const doc = DocumentSession.create('t', 4, 4);
    pencil(doc, 0, 0);
    newFrame(doc);
    doc.setSelection({ ...doc.selection });
    const sel = doc.selection;
    const layer = doc.activeLayerId;
    expect(moveCel(doc, { layerId: layer, frame: 0 }, { layerId: layer, frame: 1 }, true)).toBe(
      true,
    );
    expect(doc.activeFrame).toBe(1);
    expect(cel(doc, 1)!.image.pixels[0]).toBe(RED);
    expect(clearCels(doc)).toBe(true);
    expect(cel(doc, 1)).toBeUndefined();
    selectCel(doc, layer, 0);
    expect(doc.selection).toBe(sel);
    doc.frameSelection = { from: 0, to: 1 };
    const tag = addTag(doc, { name: 'walk\u0007' })!;
    expect(tag).toMatchObject({ name: 'walk', from: 0, to: 1 });
    expect(updateTag(doc, tag.id, { ...tag, direction: 'pingpong', repeat: 2 })).toBe(true);
    expect(doc.sprite.tags[0]).toMatchObject({ direction: 'pingpong', repeat: 2 });
    const n = doc.history.undoCount;
    doc.undo();
    expect(doc.sprite.tags[0]!.direction).toBe('forward');
    doc.undo();
    expect(doc.sprite.tags).toEqual([]);
    expect(doc.history.undoCount).toBe(n - 2);
  });
});
