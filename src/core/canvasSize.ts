import { createImage, type PixelImage } from './image';
import { emptyRect, unionInto, type Rect } from './rect';
import { rotateFlip } from './transform';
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
  return resizeCanvasBy(sprite, selection, newW, newH, dx, dy);
}

/** Same as resizeCanvas with the old canvas placed at (dx, dy) on the new one (crop, trim). */
export function resizeCanvasBy(
  sprite: Sprite,
  selection: Selection,
  newW: number,
  newH: number,
  dx: number,
  dy: number,
): CanvasState {
  const fill = Math.max(0, transparentIndex(activePaletteOf(sprite).colors));
  const colors = activePaletteOf(sprite).colors;
  return mapCanvas(
    sprite,
    selection,
    newW,
    newH,
    (image) => {
      const out = placeImage(image, newW, newH, dx, dy, fill);
      // Indexed: new pixels show the fill entry's color (transparent unless the palette has none).
      if (out.indices) renderIndexed(out, colors);
      return out;
    },
    (mask) => placeMask(mask, sprite.width, sprite.height, newW, newH, dx, dy),
  );
}

/**
 * New canvas state with every cel image and mask mapped. Linked cels stay linked (each image
 * is mapped once). Cels are sprite-sized at (0, 0).
 */
function mapCanvas(
  sprite: Sprite,
  selection: Selection,
  newW: number,
  newH: number,
  image: (img: PixelImage) => PixelImage,
  mask: (m: Uint8Array) => Uint8Array,
): CanvasState {
  const done = new Map<PixelImage, PixelImage>();
  const cels = new Map<string, Cel>();
  for (const cel of sprite.cels.values()) {
    let img = done.get(cel.image);
    if (!img) {
      img = image(cel.image);
      done.set(cel.image, img);
    }
    cels.set(celKey(cel.layerId, cel.frame), {
      layerId: cel.layerId,
      frame: cel.frame,
      x: 0,
      y: 0,
      image: img,
    });
  }
  const sel = selection.mask ? selectionFromMask(mask(selection.mask), newW, newH) : selection;
  return {
    width: newW,
    height: newH,
    cels,
    selection: sel,
    selections: sprite.selections.map((n) => ({ ...n, mask: mask(n.mask) })),
  };
}

/** Whole-canvas flips and quarter turns. */
export const CANVAS_TURNS = ['flipH', 'flipV', 'cw', 'ccw', '180'] as const;
export type CanvasTurn = (typeof CANVAS_TURNS)[number];

/** The canvas flipped or turned: every cel of every layer and frame, the selection and saved selections. */
export function turnCanvas(sprite: Sprite, selection: Selection, op: CanvasTurn): CanvasState {
  const { width: w, height: h } = sprite;
  const quarter = op === 'cw' || op === 'ccw';
  const nw = quarter ? h : w;
  const nh = quarter ? w : h;
  return mapCanvas(
    sprite,
    selection,
    nw,
    nh,
    (img) => {
      const pixels = rotateFlip(img.pixels, w, h, op, (n) => new Uint32Array(n));
      const indices = img.indices
        ? rotateFlip(img.indices, w, h, op, (n) => new Uint8Array(n))
        : undefined;
      return indices
        ? { width: nw, height: nh, pixels, indices }
        : { width: nw, height: nh, pixels };
    },
    (m) => rotateFlip(m, w, h, op, (n) => new Uint8Array(n)),
  );
}

/** Bounds of every pixel with any alpha in every cel, hidden layers too (Trim); empty if none. */
export function contentBounds(sprite: Sprite): Rect {
  const r = emptyRect();
  const seen = new Set<PixelImage>();
  for (const cel of sprite.cels.values()) {
    if (seen.has(cel.image)) continue;
    seen.add(cel.image);
    const { width, height, pixels } = cel.image;
    let x0 = width;
    let y0 = height;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0, i = y * width; x < width; x++, i++) {
        if (pixels[i]! >>> 24 === 0) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
    if (x1 >= 0) unionInto(r, cel.x + x0, cel.y + y0, x1 - x0 + 1, y1 - y0 + 1);
  }
  return r;
}

/** Memory estimate (CLAUDE.md: width x height x 4 x non-empty cels) for a canvas size. */
export const estimateResizedBytes = (sprite: Sprite, w: number, h: number): number =>
  w * h * 4 * sprite.cels.size;
