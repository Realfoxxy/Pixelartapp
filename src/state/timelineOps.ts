import { hasCels } from '../core/layers';
import {
  addTag as addTagCore,
  clearCel as clearCelCore,
  deleteFrames,
  deleteTag as deleteTagCore,
  insertFrame,
  linkCels as linkCelsCore,
  moveCel as moveCelCore,
  moveFrames,
  setFrameDurations,
  tagAt,
  unlinkCel as unlinkCelCore,
  updateTag as updateTagCore,
  type TagInput,
} from '../core/timeline';
import { sanitizeOnion, type OnionSkin } from '../core/playback';
import { getCel, type Tag } from '../core/sprite';
import type { DocumentSession } from './documentSession';

/**
 * Frame, cel and tag operations on a document. Each one is ONE undo step (layerEdit) and keeps
 * the selection (SELECTION MASK RULE: it stays when switching frames or layers).
 */

/** The frame range the timeline operations act on: the selected range, else the active frame. */
export function frameRange(doc: DocumentSession): { from: number; to: number } {
  const r = doc.frameSelection;
  const n = doc.sprite.frames.length;
  if (r && r.from < n && r.to < n)
    return { from: Math.min(r.from, r.to), to: Math.max(r.from, r.to) };
  return { from: doc.activeFrame, to: doc.activeFrame };
}

/** Shows another frame (view state, not an undo step). A pending shape is committed first. */
export function setActiveFrame(doc: DocumentSession, frame: number): void {
  const f = Math.max(0, Math.min(doc.sprite.frames.length - 1, Math.trunc(frame)));
  if (f === doc.activeFrame || doc.recorder.active) return;
  doc.pendingEdit?.commit();
  doc.activeFrame = f;
  doc.emitLayers();
}

/** Selects a layer and frame together (tap on a timeline cell). */
export function selectCel(doc: DocumentSession, layerId: string, frame: number): void {
  if (doc.recorder.active) return;
  const changedLayer = doc.activeLayerId !== layerId;
  if (changedLayer) {
    doc.pendingEdit?.commit();
    doc.activeLayerId = layerId;
  }
  if (frame !== doc.activeFrame) setActiveFrame(doc, frame);
  else if (changedLayer) doc.emitLayers();
}

export function stepFrame(doc: DocumentSession, delta: number, wrap = true): void {
  const n = doc.sprite.frames.length;
  let f = doc.activeFrame + delta;
  if (wrap) f = ((f % n) + n) % n;
  setActiveFrame(doc, f);
}

/** New empty frame after the active one (it becomes active). */
export function newFrame(doc: DocumentSession): boolean {
  const at = doc.activeFrame + 1;
  return doc.layerEdit('New frame', () => {
    if (!insertFrame(doc.sprite, at, { duration: doc.sprite.frames[doc.activeFrame]?.duration })) {
      return false;
    }
    doc.activeFrame = at;
    doc.frameSelection = null;
  });
}

/** Copies of the selected frames (or the active one) after them; `linked` shares the images. */
export function duplicateFrames(doc: DocumentSession, linked = false): boolean {
  const { from, to } = frameRange(doc);
  return doc.layerEdit(linked ? 'Duplicate frame (linked)' : 'Duplicate frame', () => {
    for (let i = 0; i <= to - from; i++) {
      if (!insertFrame(doc.sprite, to + 1 + i, { copyOf: from + i, linked })) return false;
    }
    doc.activeFrame = to + 1;
    doc.frameSelection = to > from ? { from: to + 1, to: to + 1 + (to - from) } : null;
  });
}

export function deleteSelectedFrames(doc: DocumentSession): boolean {
  const { from, to } = frameRange(doc);
  return doc.layerEdit('Delete frame', () => {
    if (!deleteFrames(doc.sprite, from, to)) return false;
    doc.activeFrame = Math.min(from, doc.sprite.frames.length - 1);
    doc.frameSelection = null;
  });
}

/** Moves the selected frames (or the active one) so the block starts at `dest`. */
export function moveSelectedFrames(doc: DocumentSession, dest: number): boolean {
  const { from, to } = frameRange(doc);
  return doc.layerEdit('Move frame', () => {
    if (!moveFrames(doc.sprite, from, to, dest)) return false;
    const n = doc.sprite.frames.length;
    const d = Math.max(0, Math.min(n - (to - from + 1), dest));
    doc.activeFrame = d + (doc.activeFrame - from);
    doc.frameSelection = to > from ? { from: d, to: d + (to - from) } : null;
  });
}

/** Moves one frame one step earlier (-1) or later (+1). */
export function shiftFrame(doc: DocumentSession, dir: -1 | 1): boolean {
  const { from } = frameRange(doc);
  return moveSelectedFrames(doc, from + dir);
}

export function setDuration(doc: DocumentSession, ms: number, range = frameRange(doc)): boolean {
  return doc.layerEdit('Frame duration', () =>
    setFrameDurations(doc.sprite, range.from, range.to, ms),
  );
}

const celLayer = (doc: DocumentSession) => {
  const l = doc.activeLayer;
  return hasCels(l) ? l : null;
};

/** Empties the active cel (or the selected frames of the active layer). */
export function clearCels(doc: DocumentSession): boolean {
  const l = celLayer(doc);
  if (!l || l.locked) return false;
  const { from, to } = frameRange(doc);
  return doc.layerEdit('Clear cel', () => {
    let any = false;
    for (let f = from; f <= to; f++) any = clearCelCore(doc.sprite, l.id, f) || any;
    return any;
  });
}

/** Links the active layer's cels over the selected frames to the first of them. */
export function linkCels(doc: DocumentSession): boolean {
  const l = celLayer(doc);
  const { from, to } = frameRange(doc);
  if (!l || to <= from) return false;
  return doc.layerEdit('Link cels', () => linkCelsCore(doc.sprite, l.id, from, to));
}

export function unlinkCels(doc: DocumentSession): boolean {
  const l = celLayer(doc);
  if (!l) return false;
  const { from, to } = frameRange(doc);
  return doc.layerEdit('Unlink cel', () => {
    let any = false;
    for (let f = from; f <= to; f++) any = unlinkCelCore(doc.sprite, l.id, f) || any;
    return any;
  });
}

/** Drag a cel to another cell: move (or copy) it; the target becomes active. */
export function moveCel(
  doc: DocumentSession,
  from: { layerId: string; frame: number },
  to: { layerId: string; frame: number },
  copy: boolean,
): boolean {
  const layer = doc.sprite.layers.find((x) => x.id === to.layerId);
  if (!layer || layer.locked || !getCel(doc.sprite, from.layerId, from.frame)) return false;
  return doc.layerEdit(copy ? 'Copy cel' : 'Move cel', () => {
    if (!moveCelCore(doc.sprite, from, to, copy)) return false;
    doc.activeLayerId = to.layerId;
    doc.activeFrame = to.frame;
  });
}

/** New tag over the selected frames (or the active one). */
export function addTag(doc: DocumentSession, input: Partial<TagInput> = {}): Tag | null {
  const { from, to } = frameRange(doc);
  let tag: Tag | null = null;
  doc.layerEdit('New tag', () => {
    tag = addTagCore(doc.sprite, {
      name: input.name ?? `Tag ${doc.sprite.tags.length + 1}`,
      from: input.from ?? from,
      to: input.to ?? to,
      ...input,
    });
    return tag !== null;
  });
  return tag;
}

export function updateTag(doc: DocumentSession, id: string, input: TagInput): boolean {
  return doc.layerEdit('Tag properties', () => updateTagCore(doc.sprite, id, input));
}

export function deleteTag(doc: DocumentSession, id: string): boolean {
  return doc.layerEdit('Delete tag', () => deleteTagCore(doc.sprite, id));
}

/** The tag playback uses: the innermost tag around the active frame (null = all frames). */
export const activeTag = (doc: DocumentSession): Tag | null => tagAt(doc.sprite, doc.activeFrame);

/** Changes onion skin settings (view preferences saved with the document; not undo steps). */
export function setOnion(doc: DocumentSession, patch: Partial<OnionSkin>): void {
  doc.onion = sanitizeOnion({ ...doc.onion, ...patch });
  doc.persistVersion++; // autosave keeps the settings
  doc.emitLayers();
}
