import { CompoundCommand, type Command } from '../commands/command';
import { PixelDiffCommand } from '../commands/pixelDiff';
import type { Rgba } from '../core/color';
import { readRect } from '../core/image';
import { hasCels, isLockedDeep, isShown } from '../core/layers';
import { readMaskRect } from '../core/selection';
import { getCel, type Layer } from '../core/sprite';
import type { PixelImage } from '../core/image';
import type { ColorScope } from '../tools/toolOptions';
import { contentBounds, resizeCanvasBy, turnCanvas, type CanvasTurn } from '../core/canvasSize';
import { isEmptyRect } from '../core/rect';
import type { DocumentSession } from './documentSession';

/** Editable cels (layer + image, linked images once) of an edit scope. */
export function scopeCels(
  d: DocumentSession,
  scope: ColorScope,
): { layer: Layer; image: PixelImage }[] {
  const sp = d.sprite;
  const oneLayer = scope === 'cel' || scope === 'layerFrames';
  const oneFrame = scope === 'cel' || scope === 'frameLayers';
  const layers = (oneLayer ? [d.activeLayer] : sp.layers).filter(
    (l) => hasCels(l) && !isLockedDeep(sp.layers, l) && isShown(sp.layers, l),
  );
  const seen = new Set<PixelImage>();
  const out: { layer: Layer; image: PixelImage }[] = [];
  for (const layer of layers) {
    for (let f = 0; f < sp.frames.length; f++) {
      if (oneFrame && f !== d.activeFrame) continue;
      const cel = getCel(sp, layer.id, f);
      if (!cel || seen.has(cel.image)) continue;
      seen.add(cel.image);
      out.push({ layer, image: cel.image });
    }
  }
  return out;
}

/** Palette index of a cleared pixel (the transparent entry, or the nearest to `color`). */
function clearIndex(d: DocumentSession, color: Rgba): number {
  const colors = d.palette.colors;
  if (color >>> 24 === 0) {
    const t = colors.findIndex((c) => c >>> 24 === 0);
    if (t >= 0) return t;
  }
  return Math.max(0, d.nearest.index(color));
}

/**
 * Clear: the selected pixels of every editable cel in scope become transparent (background
 * layers: `bgColor`, opaque). ONE undo step; pixels outside the selection never change.
 * Returns false when there is no selection or nothing in scope.
 */
export function clearSelection(
  d: DocumentSession,
  scope: ColorScope,
  bgColor: Rgba,
  label = 'Clear',
): boolean {
  const sel = d.selection;
  if (!sel.mask || d.recorder.active) return false;
  d.pendingEdit?.commit();
  const W = d.sprite.width;
  const r = sel.bounds;
  const m = readMaskRect(sel.mask, W, r);
  const cmds: Command[] = [];
  for (const { layer, image } of scopeCels(d, scope)) {
    const color = layer.type === 'background' ? (bgColor | 0xff000000) >>> 0 : 0;
    const idx = image.indices ? clearIndex(d, color) : 0;
    const px = image.indices ? (d.palette.colors[idx] ?? 0) : color;
    const before = readRect(image.pixels, W, r);
    const beforeIdx = image.indices ? readMaskRect(image.indices, W, r) : undefined;
    let changed = false;
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        if (!m[y * r.w + x]) continue;
        const i = (r.y + y) * W + r.x + x;
        if (image.pixels[i] !== px || (image.indices && image.indices[i] !== idx)) changed = true;
        image.pixels[i] = px;
        if (image.indices) image.indices[i] = idx;
      }
    }
    if (!changed) continue;
    const after = readRect(image.pixels, W, r);
    const afterIdx = image.indices ? readMaskRect(image.indices, W, r) : undefined;
    cmds.push(new PixelDiffCommand(label, image, { ...r }, before, after, beforeIdx, afterIdx));
    d.emitPixels(image, r);
  }
  if (cmds.length === 0) return false;
  d.pushApplied(new CompoundCommand(label, cmds));
  return true;
}

/** Flip / rotate the whole canvas (every layer, frame, the selection and saved selections). */
export function turnCanvasOp(d: DocumentSession, op: CanvasTurn): boolean {
  const labels: Record<CanvasTurn, string> = {
    flipH: 'Flip canvas horizontal',
    flipV: 'Flip canvas vertical',
    cw: 'Rotate canvas 90° clockwise',
    ccw: 'Rotate canvas 90° counter-clockwise',
    '180': 'Rotate canvas 180°',
  };
  return d.applyCanvas(labels[op], () => turnCanvas(d.sprite, d.selection, op));
}

/** Crop the canvas to the selection bounds (one undo step). */
export function cropToSelection(d: DocumentSession): boolean {
  const b = d.selection.bounds;
  if (!d.selection.mask) return false;
  const { width, height } = d.sprite;
  if (b.x === 0 && b.y === 0 && b.w === width && b.h === height) return false;
  return d.applyCanvas('Crop to selection', () =>
    resizeCanvasBy(d.sprite, d.selection, b.w, b.h, -b.x, -b.y),
  );
}

/**
 * Trim: crop the canvas to the pixels with any alpha in every cel (all layers and frames).
 * 'empty' if there are none, 'same' if nothing would change.
 */
export function trimCanvas(d: DocumentSession): 'done' | 'empty' | 'same' {
  const b = contentBounds(d.sprite);
  if (isEmptyRect(b)) return 'empty';
  const { width, height } = d.sprite;
  if (b.x === 0 && b.y === 0 && b.w === width && b.h === height) return 'same';
  return d.applyCanvas('Trim', () => resizeCanvasBy(d.sprite, d.selection, b.w, b.h, -b.x, -b.y))
    ? 'done'
    : 'same';
}
