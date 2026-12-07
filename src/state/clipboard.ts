import type { Rgba } from '../core/color';
import { conformIndexed } from '../core/colorMode';
import { flattenFrame } from '../core/flatten';
import { readRect, type PixelImage } from '../core/image';
import { blankImage, indexedInfoFor } from '../core/layerPixels';
import { clipInto, type Rect } from '../core/rect';
import { readMaskRect, selectionFromMask } from '../core/selection';
import { contentMask } from '../core/selectionOps';
import { createLayer, getCel, celKey } from '../core/sprite';
import { MAX_LAYERS } from '../core/limits';
import { layerIndex } from '../core/layers';
import type { DocumentSession } from './documentSession';
import { pasteFloating, type Floating } from './floating';

/**
 * The app-wide clipboard (MULTI-DOCUMENT RULE): one for every open document. It carries the
 * pixels, their mask and the source palette, so a paste into another document keeps exact
 * colors (RGBA) or maps them to that document's palette (Indexed).
 */
export interface ClipData {
  width: number;
  height: number;
  /** Where the pixels came from (sprite px): "paste in place" puts them back there. */
  x: number;
  y: number;
  pixels: Uint32Array;
  mask: Uint8Array;
  /** Palette indices (Indexed source only). */
  indices?: Uint8Array;
  /** The source document's active palette colors (for index-exact pastes). */
  palette: readonly Rgba[];
  colorMode: string;
}

let clip: ClipData | null = null;

export const clipboardData = (): ClipData | null => clip;
export function setClipboard(c: ClipData | null): void {
  clip = c;
}

/** Mask and rect a copy uses: the selection, or the content of the active cel. */
function copyRegion(d: DocumentSession, pixels: Uint32Array): { mask: Uint8Array; r: Rect } | null {
  const { width, height } = d.sprite;
  const sel = d.selection.mask
    ? d.selection
    : selectionFromMask(contentMask(pixels), width, height);
  if (!sel.mask) return null;
  return { mask: sel.mask, r: sel.bounds };
}

function clipFrom(d: DocumentSession, img: PixelImage, withIndices: boolean): ClipData | null {
  const reg = copyRegion(d, img.pixels);
  if (!reg) return null;
  const { r } = reg;
  const W = d.sprite.width;
  const mask = readMaskRect(reg.mask, W, r);
  const pixels = readRect(img.pixels, W, r);
  for (let i = 0; i < mask.length; i++) if (!mask[i]) pixels[i] = 0;
  return {
    width: r.w,
    height: r.h,
    x: r.x,
    y: r.y,
    pixels,
    mask,
    indices: withIndices && img.indices ? readMaskRect(img.indices, W, r) : undefined,
    palette: d.palette.colors.slice(),
    colorMode: d.sprite.colorMode,
  };
}

/** Copy: the selected pixels of the active cel. False if there is nothing to copy. */
export function copySelection(d: DocumentSession): boolean {
  const cel = d.activeCelOrNull;
  if (!cel) return false;
  const c = clipFrom(d, cel.image, true);
  if (c) clip = c;
  return c !== null;
}

/** Copy merged: the selected pixels of the visible image (all layers of the frame). */
export function copyMerged(d: DocumentSession): boolean {
  const c = clipFrom(d, flattenFrame(d.sprite, d.activeFrame), false);
  if (c) clip = c;
  return c !== null;
}

/** True if `c`'s indices mean the same colors in `d` (same mode and identical palette). */
function sameIndices(c: ClipData, d: DocumentSession): boolean {
  if (!c.indices || d.sprite.colorMode !== 'indexed') return false;
  const p = d.palette.colors;
  return p.length === c.palette.length && p.every((v, i) => v === c.palette[i]);
}

/**
 * Paste in place: a floating paste on the active cel at the copied position (the centre of the
 * canvas when that is off the canvas now). The caller opens it as a transform.
 */
export function pasteClip(d: DocumentSession, c: ClipData, label = 'Paste'): Floating | null {
  const { width, height } = d.sprite;
  let at = { x: c.x, y: c.y };
  const visible = c.x < width && c.y < height && c.x + c.width > 0 && c.y + c.height > 0;
  if (!visible)
    at = { x: Math.floor((width - c.width) / 2), y: Math.floor((height - c.height) / 2) };
  const fl = pasteFloating(
    d,
    c.pixels,
    c.mask,
    c.width,
    c.height,
    at,
    sameIndices(c, d) ? c.indices : undefined,
    label,
  );
  if (fl) d.setFloating(fl);
  return fl;
}

/**
 * Paste as new layer (one undo step): a new layer above the active one with the pixels at the
 * copied position. Indexed documents map the colors to their palette.
 */
export function pasteAsNewLayer(d: DocumentSession, c: ClipData): boolean {
  const sp = d.sprite;
  if (sp.layers.length >= MAX_LAYERS) return false;
  return d.layerEdit('Paste as new layer', () => {
    const at = layerIndex(sp.layers, d.activeLayerId);
    const active = sp.layers[at];
    const layer = createLayer(`Layer ${sp.layers.length + 1}`);
    // Above the active layer, in the same group (background stays at the bottom).
    layer.parentId = active?.parentId ?? null;
    sp.layers.splice(at + 1, 0, layer);
    const ix = indexedInfoFor(sp);
    const image = blankImage(sp.width, sp.height, ix ?? undefined);
    const r = { x: c.x, y: c.y, w: c.width, h: c.height };
    clipInto(r, sp.width, sp.height);
    const exact = sameIndices(c, d);
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const s = (y - c.y) * c.width + (x - c.x);
        if (!c.mask[s] || c.pixels[s]! >>> 24 === 0) continue;
        const i = y * sp.width + x;
        image.pixels[i] = c.pixels[s]!;
        if (exact && image.indices) image.indices[i] = c.indices![s]!;
      }
    }
    if (image.indices) conformIndexed(image, r, d.palette.colors, d.nearest);
    sp.cels.set(celKey(layer.id, d.activeFrame), {
      layerId: layer.id,
      frame: d.activeFrame,
      x: 0,
      y: 0,
      image,
    });
    d.activeLayerId = layer.id;
    return getCel(sp, layer.id, d.activeFrame) !== undefined;
  });
}
