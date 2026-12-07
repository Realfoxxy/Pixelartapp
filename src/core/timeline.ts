import { cloneImage } from './layerPixels';
import { hasCels } from './layers';
import { MAX_FRAMES } from './limits';
import {
  celKey,
  cleanTagName,
  DEFAULT_FRAME_MS,
  getCel,
  MAX_FRAME_MS,
  MAX_TAG_REPEAT,
  MAX_TAGS,
  MIN_FRAME_MS,
  newId,
  TAG_DIRECTIONS,
  type Cel,
  type Sprite,
  type Tag,
  type TagDirection,
} from './sprite';

/**
 * Frame, cel and tag operations (pure, no DOM). They mutate the sprite's frame list, cel map
 * and tag list; existing images are never edited (cels are replaced, links share an image).
 * The session wraps each call in layerEdit(), so every operation is ONE undo step.
 */

export const clampDuration = (ms: number): number =>
  Number.isFinite(ms)
    ? Math.min(MAX_FRAME_MS, Math.max(MIN_FRAME_MS, Math.round(ms)))
    : DEFAULT_FRAME_MS;

/** Rebuilds the cel map with each cel's frame index mapped by `map` (null = drop the cel). */
function remapCels(sp: Sprite, map: (frame: number) => number | null): void {
  const out = new Map<string, Cel>();
  for (const c of sp.cels.values()) {
    const f = map(c.frame);
    if (f === null) continue;
    out.set(celKey(c.layerId, f), f === c.frame ? c : { ...c, frame: f });
  }
  sp.cels = out;
}

/**
 * Inserts a new frame at `at` (0 = first). `copyOf`: the new frame repeats that frame's cels
 * (independent copies, or `linked` = sharing the images). Without it the frame is empty. Tags
 * that contain the insertion point grow by one frame. Returns false at the frame limit.
 */
export function insertFrame(
  sp: Sprite,
  at: number,
  opts: { copyOf?: number; linked?: boolean; duration?: number } = {},
): boolean {
  if (sp.frames.length >= MAX_FRAMES) return false;
  const n = sp.frames.length;
  const pos = Math.max(0, Math.min(n, Math.trunc(at)));
  const src = opts.copyOf;
  // Cels of the copied frame before the shift (its index moves if it is at or after `pos`).
  const copied =
    src !== undefined && src >= 0 && src < n
      ? [...sp.cels.values()].filter((c) => c.frame === src)
      : [];
  const duration = clampDuration(
    opts.duration ??
      (src !== undefined ? (sp.frames[src]?.duration ?? DEFAULT_FRAME_MS) : DEFAULT_FRAME_MS),
  );
  remapCels(sp, (f) => (f >= pos ? f + 1 : f));
  sp.frames.splice(pos, 0, { duration });
  for (const c of copied) {
    sp.cels.set(celKey(c.layerId, pos), {
      layerId: c.layerId,
      frame: pos,
      x: c.x,
      y: c.y,
      image: opts.linked ? c.image : cloneImage(c.image),
    });
  }
  for (const t of sp.tags) {
    if (t.from >= pos) {
      t.from++;
      t.to++;
    } else if (t.to >= pos) t.to++;
  }
  return true;
}

/** Deletes frames from..to (inclusive). At least one frame always remains. Tags shrink. */
export function deleteFrames(sp: Sprite, from: number, to: number): boolean {
  const n = sp.frames.length;
  const a = Math.max(0, Math.min(from, to));
  const b = Math.min(n - 1, Math.max(from, to));
  const count = b - a + 1;
  if (count <= 0 || count >= n) return false;
  remapCels(sp, (f) => (f < a ? f : f > b ? f - count : null));
  sp.frames.splice(a, count);
  sp.tags = sp.tags.flatMap((t) => {
    // A tag entirely inside the deleted range disappears.
    if (t.from >= a && t.to <= b) return [];
    const from2 = t.from > b ? t.from - count : t.from >= a ? a : t.from;
    const to2 = t.to > b ? t.to - count : t.to >= a ? a - 1 : t.to;
    return to2 < from2 ? [] : [{ ...t, from: from2, to: Math.min(to2, sp.frames.length - 1) }];
  });
  return true;
}

/**
 * Moves frames from..to (inclusive) so that the block starts at `dest` (an index in the frame
 * list after removal). Cels travel with their frames; tags keep their frame indices.
 */
export function moveFrames(sp: Sprite, from: number, to: number, dest: number): boolean {
  const n = sp.frames.length;
  const a = Math.max(0, Math.min(from, to));
  const b = Math.min(n - 1, Math.max(from, to));
  const count = b - a + 1;
  const d = Math.max(0, Math.min(n - count, Math.trunc(dest)));
  if (count <= 0 || d === a) return false;
  // order[newIndex] = oldIndex
  const rest: number[] = [];
  for (let i = 0; i < n; i++) if (i < a || i > b) rest.push(i);
  const block = Array.from({ length: count }, (_, i) => a + i);
  const order = [...rest.slice(0, d), ...block, ...rest.slice(d)];
  const newIndex = new Array<number>(n);
  order.forEach((old, i) => (newIndex[old] = i));
  remapCels(sp, (f) => newIndex[f]!);
  sp.frames = order.map((i) => sp.frames[i]!);
  return true;
}

/** Sets the duration of frames from..to (inclusive). */
export function setFrameDurations(sp: Sprite, from: number, to: number, ms: number): boolean {
  const d = clampDuration(ms);
  let changed = false;
  for (
    let f = Math.max(0, Math.min(from, to));
    f <= Math.min(sp.frames.length - 1, Math.max(from, to));
    f++
  ) {
    if (sp.frames[f]!.duration !== d) {
      sp.frames[f] = { duration: d };
      changed = true;
    }
  }
  return changed;
}

/** Number of cels (in the whole sprite) sharing this cel's image (1 = not linked). */
export function linkCount(sp: Sprite, cel: Cel): number {
  let n = 0;
  for (const c of sp.cels.values()) if (c.image === cel.image) n++;
  return n;
}

/** Makes a cel empty (no pixels stored). */
export function clearCel(sp: Sprite, layerId: string, frame: number): boolean {
  return sp.cels.delete(celKey(layerId, frame));
}

/**
 * Links the cels of one layer over frames from..to to the cel at `from` (or, if that one is
 * empty, the first non-empty cel of the range): they share one image afterwards.
 */
export function linkCels(sp: Sprite, layerId: string, from: number, to: number): boolean {
  const a = Math.max(0, Math.min(from, to));
  const b = Math.min(sp.frames.length - 1, Math.max(from, to));
  let src: Cel | undefined;
  for (let f = a; f <= b && !src; f++) src = getCel(sp, layerId, f);
  if (!src) return false;
  let changed = false;
  for (let f = a; f <= b; f++) {
    const c = getCel(sp, layerId, f);
    if (c && c.image === src.image) continue;
    sp.cels.set(celKey(layerId, f), { layerId, frame: f, x: src.x, y: src.y, image: src.image });
    changed = true;
  }
  return changed;
}

/** Gives a linked cel its own copy of the image. */
export function unlinkCel(sp: Sprite, layerId: string, frame: number): boolean {
  const c = getCel(sp, layerId, frame);
  if (!c || linkCount(sp, c) < 2) return false;
  sp.cels.set(celKey(layerId, frame), { ...c, image: cloneImage(c.image) });
  return true;
}

/**
 * Moves (or copies) a cel to another layer/frame; the destination is replaced. A copy gets its
 * own image; a move keeps the image (and its links). Only layers that hold cels.
 */
export function moveCel(
  sp: Sprite,
  from: { layerId: string; frame: number },
  to: { layerId: string; frame: number },
  copy: boolean,
): boolean {
  if (from.layerId === to.layerId && from.frame === to.frame) return false;
  if (to.frame < 0 || to.frame >= sp.frames.length) return false;
  const dst = sp.layers.find((l) => l.id === to.layerId);
  if (!dst || !hasCels(dst)) return false;
  const c = getCel(sp, from.layerId, from.frame);
  if (!c) return false;
  if (!copy) sp.cels.delete(celKey(from.layerId, from.frame));
  sp.cels.set(celKey(to.layerId, to.frame), {
    layerId: to.layerId,
    frame: to.frame,
    x: c.x,
    y: c.y,
    image: copy ? cloneImage(c.image) : c.image,
  });
  return true;
}

/** Fixed set of tag colors (opaque RGBA, little-endian packed); drawn on canvas only. */
export const TAG_COLORS: readonly number[] = [
  0xff3c4ce7, 0xff2ab3f1, 0xff5ec96f, 0xffd9a53b, 0xffb35cc4, 0xff9b9b9b, 0xff3a7bd5, 0xff7f5fff,
];

export interface TagInput {
  name: string;
  from: number;
  to: number;
  color?: number;
  direction?: TagDirection;
  repeat?: number;
}

/** A valid tag for this sprite (range clamped, name cleaned) or null. */
export function makeTag(sp: Sprite, t: TagInput, id = newId('tag')): Tag | null {
  const n = sp.frames.length;
  const from = Math.max(0, Math.min(n - 1, Math.trunc(Math.min(t.from, t.to))));
  const to = Math.max(from, Math.min(n - 1, Math.trunc(Math.max(t.from, t.to))));
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return {
    id,
    name: cleanTagName(t.name),
    from,
    to,
    color: ((t.color ?? TAG_COLORS[sp.tags.length % TAG_COLORS.length]!) | 0xff000000) >>> 0,
    direction: TAG_DIRECTIONS.includes(t.direction as TagDirection) ? t.direction! : 'forward',
    repeat: Math.max(0, Math.min(MAX_TAG_REPEAT, Math.trunc(t.repeat ?? 0) || 0)),
  };
}

export function addTag(sp: Sprite, t: TagInput): Tag | null {
  if (sp.tags.length >= MAX_TAGS) return null;
  const tag = makeTag(sp, t);
  if (tag) sp.tags.push(tag);
  return tag;
}

export function updateTag(sp: Sprite, id: string, t: TagInput): boolean {
  const i = sp.tags.findIndex((x) => x.id === id);
  if (i < 0) return false;
  const next = makeTag(sp, { color: sp.tags[i]!.color, ...t }, id);
  if (!next) return false;
  sp.tags[i] = next;
  return true;
}

export function deleteTag(sp: Sprite, id: string): boolean {
  const n = sp.tags.length;
  sp.tags = sp.tags.filter((t) => t.id !== id);
  return sp.tags.length !== n;
}

/** The innermost tag containing `frame` (the shortest range), or null. */
export function tagAt(sp: Sprite, frame: number): Tag | null {
  let best: Tag | null = null;
  for (const t of sp.tags) {
    if (frame < t.from || frame > t.to) continue;
    if (!best || t.to - t.from < best.to - best.from) best = t;
  }
  return best;
}
