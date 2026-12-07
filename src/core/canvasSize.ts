import { createImage, type PixelImage } from './image';
import { selectionFromMask, type Selection } from './selection';
import { renderIndexed } from './colorMode';
import { transparentIndex } from './palette';
import { activePaletteOf, celKey, type Cel, type Sprite, type NamedSelection } from './sprite';

/** 3x3 anchor: index = row * 3 + col (0 = top-left, 4 = center, 8 = bottom-right). */
export type Anchor = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Where the old canvas's top-left corner lands in the new canvas. */
export function anchorOffset(
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  anchor: Anchor,
): { dx: number; dy: number } {
  const along = (oldLen: number, newLen: number, k: number) =>
    // Centre: an odd leftover goes to the right/bottom both when enlarging and when cropping.
    k === 0 ? 0 : k === 1 ? Math.trunc((newLen - oldLen) / 2) : newLen - oldLen;
  return { dx: along(oldW, newW, anchor % 3), dy: along(oldH, newH, Math.floor(anchor / 3)) };
}

/**
 * Copies `src` placed at (dx, dy) into a new transparent w x h image (outside parts are cropped).
 * Indexed images keep their indices; new pixels get `fillIndex` (the transparent entry).
 */
export function placeImage(
  src: PixelImage,
  w: number,
  h: number,
  dx: number,
  dy: number,
  fillIndex = 0,
): PixelImage {
  const img = createImage(w, h);
  const indices = src.indices ? new Uint8Array(w * h).fill(fillIndex) : undefined;
  const out: PixelImage = indices ? { ...img, indices } : img;
  const x0 = Math.max(0, dx);
  const x1 = Math.min(w, dx + src.width);
  if (x0 >= x1) return out;
  for (let y = Math.max(0, dy); y < Math.min(h, dy + src.height); y++) {
    const s = (y - dy) * src.width + (x0 - dx);
    out.pixels.set(src.pixels.subarray(s, s + (x1 - x0)), y * w + x0);
    indices?.set(src.indices!.subarray(s, s + (x1 - x0)), y * w + x0);
  }
  return out;
}

/** Same for a byte mask. */
export function placeMask(
  src: Uint8Array,
  srcW: number,
  srcH: number,
  w: number,
  h: number,
  dx: number,
  dy: number,
): Uint8Array {
  const out = new Uint8Array(w * h);
  const x0 = Math.max(0, dx);
  const x1 = Math.min(w, dx + srcW);
  if (x0 >= x1) return out;
  for (let y = Math.max(0, dy); y < Math.min(h, dy + srcH); y++) {
    const s = (y - dy) * srcW + (x0 - dx);
    out.set(src.subarray(s, s + (x1 - x0)), y * w + x0);
  }
  return out;
}

export interface CanvasState {
  width: number;
  height: number;
  cels: Map<string, Cel>;
  selection: Selection;
  /** Named selections (masks re-placed like the selection). */
  selections: NamedSelection[];
}

/**
 * New canvas state: every cel of every layer and frame is re-placed on a newW x newH canvas
 * (enlarging adds transparent pixels, shrinking crops), and so is the selection mask.
 * The input is not modified.
 */
export function resizeCanvas(
  sprite: Sprite,
  selection: Selection,
  newW: number,
  newH: number,
  anchor: Anchor,
): CanvasState {
  const { dx, dy } = anchorOffset(sprite.width, sprite.height, newW, newH, anchor);
  const fill = Math.max(0, transparentIndex(activePaletteOf(sprite).colors));
  const cels = new Map<string, Cel>();
  const colors = activePaletteOf(sprite).colors;
  for (const cel of sprite.cels.values()) {
    const image = placeImage(cel.image, newW, newH, cel.x + dx, cel.y + dy, fill);
    // Indexed: new pixels show the fill entry's color (transparent unless the palette has none).
    if (image.indices) renderIndexed(image, colors);
    cels.set(celKey(cel.layerId, cel.frame), {
      layerId: cel.layerId,
      frame: cel.frame,
      x: 0,
      y: 0,
      image,
    });
  }
  const mask = selection.mask
    ? placeMask(selection.mask, sprite.width, sprite.height, newW, newH, dx, dy)
    : null;
  return {
    width: newW,
    height: newH,
    cels,
    selection: mask ? selectionFromMask(mask, newW, newH) : selection,
    selections: sprite.selections.map((n) => ({
      ...n,
      mask: placeMask(n.mask, sprite.width, sprite.height, newW, newH, dx, dy),
    })),
  };
}

/** Memory estimate (CLAUDE.md: width x height x 4 x non-empty cels) for a canvas size. */
export const estimateResizedBytes = (sprite: Sprite, w: number, h: number): number =>
  w * h * 4 * sprite.cels.size;
