import { CompoundCommand, type Command } from '../commands/command';
import { PixelDiffCommand } from '../commands/pixelDiff';
import { SetSelectionCommand } from '../commands/selectionCommand';
import { blendPixel } from '../core/blend';
import type { Rgba } from '../core/color';
import { conformGray, conformIndexed } from '../core/colorMode';
import type { FloatOverlay } from '../core/composite';
import { createImage, readRect, writeRect, type PixelImage } from '../core/image';
import { hasCels, isLockedDeep, isShown } from '../core/layers';
import { clipInto, emptyRect, isEmptyRect, unionInto, type Rect } from '../core/rect';
import { readMaskRect, selectionFromMask, writeMaskRect } from '../core/selection';
import { contentMask } from '../core/selectionOps';
import { getCel, type Layer } from '../core/sprite';
import {
  identityParams,
  ROTSPRITE_MAX_AREA,
  transformMap,
  type TransformMap,
  type TransformParams,
} from '../core/transform';
import { deforms, renderFloat, type FloatRender, type FloatRenderJob } from './floatRender';

/** Largest source area whose live preview uses RotSprite (bigger: nearest while dragging). */
export const PREVIEW_ROTSPRITE_AREA = 256 * 256;
/** Above this total source area, Apply renders in the paint worker. */
export const WORKER_TRANSFORM_AREA = 256 * 256;
import type { ColorScope, RotateAlgo } from '../tools/toolOptions';
import type { DocumentSession } from './documentSession';

/**
 * Floating pixels: the content of the selection lifted off one or more cels (Move, Transform,
 * Paste). While floating, each source cel has a hole where the content was; the content itself
 * is shown through the layer's own slot in the composite (see compositePlan `floats`), so the
 * screen equals the applied result. Apply writes it back as ONE undo step (pixels of every
 * target cel + the selection); Cancel restores the cels and records nothing.
 */
export interface FloatPiece {
  layer: Layer;
  frame: number;
  /** The target cel image (sprite-sized). Null for a paste onto an empty cel (created on apply). */
  image: PixelImage | null;
  /** Source pixels (bounds-sized; outside the mask 0). */
  src: Uint32Array;
  srcIdx?: Uint8Array;
  /** Cel pixels inside `bounds` before the hole was cut (null: no hole, e.g. a paste). */
  before: Uint32Array | null;
  beforeIdx?: Uint8Array;
  /** Colors come from another document / the system clipboard: conform on apply. */
  foreign: boolean;
  /** RotSprite 8x upscale cache (built on first rotation). */
  up8?: Int32Array;
  /** Live preview image (active frame only) and its position. */
  preview: PixelImage | null;
  previewAt: { x: number; y: number };
}

export class Floating {
  params: TransformParams;
  algo: RotateAlgo = 'rotsprite';
  cleanup = false;
  /** Set when a RotSprite rotation fell back to nearest because the source is too large. */
  rotspriteFallback = false;
  /** Coverage of the current params (sprite px), used for the selection on apply. */
  private coverage: TransformMap | null = null;

  constructor(
    readonly label: string,
    /** Source rect in sprite px (the selection bounds when lifted). */
    readonly bounds: Rect,
    /** Bounds-sized source mask. */
    readonly mask: Uint8Array,
    readonly pieces: FloatPiece[],
    /** Apply moves the selection with the pixels (false: whole-layer move keeps it). */
    readonly moveSelection: boolean,
    /** Color painted into the hole on background layers (opaque). */
    readonly holeColor: Rgba,
  ) {
    this.params = identityParams(bounds);
  }

  get w(): number {
    return this.bounds.w;
  }
  get h(): number {
    return this.bounds.h;
  }

  /** The render job of a piece with the current params (also what the worker runs). */
  job(piece: FloatPiece, preview = false): FloatRenderJob {
    return {
      params: this.params,
      w: this.w,
      h: this.h,
      mask: this.mask,
      src: piece.src,
      srcIdx: piece.srcIdx,
      rotsprite: this.algo === 'rotsprite',
      // Live previews of big selections rotate with nearest (fast); Apply does RotSprite.
      rotspriteMax: preview ? PREVIEW_ROTSPRITE_AREA : ROTSPRITE_MAX_AREA,
      cleanup: this.cleanup,
    };
  }

  /** True when the result is not a plain move / flip / quarter turn (cleanup applies). */
  get deforms(): boolean {
    return deforms(this.params);
  }

  /** Renders a piece on this thread: dest rect, RGBA values, indices and the map (-1 = empty). */
  render(piece: FloatPiece, preview = false): FloatRender {
    const r = renderFloat(this.job(piece, preview), piece);
    if (r.fallback) this.rotspriteFallback = true;
    return r;
  }

  /** Source area of all pieces: above WORKER_TRANSFORM_AREA, Apply renders in the worker. */
  get workArea(): number {
    return this.w * this.h * this.pieces.length;
  }

  /** Mask coverage of the current params (nearest; shape of the new selection). */
  coverageMap(): TransformMap {
    this.coverage ??= transformMap(this.params, { w: this.w, h: this.h, mask: this.mask });
    return this.coverage;
  }

  setParams(p: TransformParams): void {
    this.params = p;
    this.coverage = null;
  }
}

/** Layers a move / transform with this scope changes (editable pixel layers only). */
function scopeLayers(d: DocumentSession, scope: ColorScope): Layer[] {
  const sp = d.sprite;
  const one = scope === 'cel' || scope === 'layerFrames';
  const list = one ? [d.activeLayer] : sp.layers;
  return list.filter((l) => hasCels(l) && !isLockedDeep(sp.layers, l) && isShown(sp.layers, l));
}

function scopeFrames(d: DocumentSession, scope: ColorScope): number[] {
  if (scope === 'cel' || scope === 'frameLayers') return [d.activeFrame];
  return d.sprite.frames.map((_, i) => i);
}

export interface LiftOptions {
  scope: ColorScope;
  /** Move the whole layer (ignores the selection; the selection stays). */
  wholeLayer?: boolean;
  label: string;
  holeColor: Rgba;
}

/**
 * Lifts the selected pixels (no selection: the layer content of the active cel) of every cel
 * in scope into a Floating and cuts the holes. Returns null when there is nothing to lift.
 * The caller shows it with setFloating(); nothing is an undo step yet.
 */
export function liftSelection(d: DocumentSession, o: LiftOptions): Floating | null {
  if (d.recorder.active || d.floating) return null;
  d.leaveQuickMask();
  const sp = d.sprite;
  const W = sp.width;
  const H = sp.height;
  let full: Uint8Array;
  if (o.wholeLayer) full = new Uint8Array(W * H).fill(1);
  else if (d.selection.mask) full = d.selection.mask;
  else {
    // No selection: the content of the active cel (Aseprite-like "transform the layer").
    const cel = d.activeCelOrNull;
    if (!cel) return null;
    full = contentMask(cel.image.pixels);
  }
  const sel = selectionFromMask(full.slice(), W, H);
  if (!sel.mask) return null;
  const b = sel.bounds;
  const mask = readMaskRect(sel.mask, W, b);
  const seen = new Set<PixelImage>();
  const pieces: FloatPiece[] = [];
  for (const layer of scopeLayers(d, o.scope)) {
    for (const frame of scopeFrames(d, o.scope)) {
      const cel = getCel(sp, layer.id, frame);
      if (!cel || seen.has(cel.image)) continue; // empty, or a linked image already lifted
      seen.add(cel.image);
      const img = cel.image;
      const before = readRect(img.pixels, W, b);
      const beforeIdx = img.indices ? readMaskRect(img.indices, W, b) : undefined;
      const src = before.slice();
      const srcIdx = beforeIdx?.slice();
      for (let i = 0; i < mask.length; i++) if (!mask[i]) src[i] = 0;
      pieces.push({
        layer,
        frame,
        image: img,
        src,
        srcIdx,
        before,
        beforeIdx,
        foreign: false,
        preview: null,
        previewAt: { x: 0, y: 0 },
      });
    }
  }
  if (pieces.length === 0) return null;
  const fl = new Floating(o.label, { ...b }, mask, pieces, !o.wholeLayer, o.holeColor);
  for (const p of pieces) cutHole(fl, p, d);
  return fl;
}

/** Clears the selected pixels of a lifted piece's cel (background layers: the hole color). */
function cutHole(fl: Floating, p: FloatPiece, d: DocumentSession): void {
  const img = p.image;
  if (!img) return;
  const W = img.width;
  const b = fl.bounds;
  const bg = p.layer.type === 'background';
  const color = bg ? fl.holeColor : 0;
  const holeIdx = img.indices ? holeIndex(d, color) : 0;
  const holePx = img.indices ? (d.palette.colors[holeIdx] ?? 0) : color;
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      if (!fl.mask[y * b.w + x]) continue;
      const i = (b.y + y) * W + b.x + x;
      img.pixels[i] = holePx;
      if (img.indices) img.indices[i] = holeIdx;
    }
  }
  d.emitPixels(img, b);
}

/** Palette index for a hole: the transparent entry (or the nearest to the background color). */
function holeIndex(d: DocumentSession, color: Rgba): number {
  const colors = d.palette.colors;
  if (color >>> 24 === 0) {
    const t = colors.findIndex((c) => c >>> 24 === 0);
    if (t >= 0) return t;
  }
  return Math.max(0, d.nearest.index(color));
}

/**
 * A floating paste onto the active cel at `at` (sprite px): the pasted pixels and mask, no
 * hole. Colors from elsewhere are conformed to the document's color mode on apply.
 */
export function pasteFloating(
  d: DocumentSession,
  pixels: Uint32Array,
  mask: Uint8Array,
  w: number,
  h: number,
  at: { x: number; y: number },
  indices: Uint8Array | undefined,
  label: string,
): Floating | null {
  if (d.recorder.active || d.floating || w <= 0 || h <= 0) return null;
  d.leaveQuickMask();
  const src = pixels.slice();
  for (let i = 0; i < mask.length; i++) if (!mask[i]) src[i] = 0;
  const piece: FloatPiece = {
    layer: d.activeLayer,
    frame: d.activeFrame,
    image: d.activeCelOrNull?.image ?? null,
    src,
    srcIdx: indices?.slice(),
    before: null,
    foreign: !indices,
    preview: null,
    previewAt: { x: 0, y: 0 },
  };
  return new Floating(label, { x: at.x, y: at.y, w, h }, mask.slice(), [piece], true, 0);
}

/**
 * Re-renders the preview of the pieces in the active frame and tells views. Preview images are
 * reused while their size stays (no texture re-creation on every move).
 */
export function refreshPreview(d: DocumentSession): void {
  const fl = d.floating;
  if (!fl) return;
  const { width, height } = d.sprite;
  for (const p of fl.pieces) {
    if (p.frame !== d.activeFrame) {
      p.preview = null;
      continue;
    }
    const { map, px } = fl.render(p, true);
    const r = { ...map.rect };
    clipInto(r, width, height);
    if (isEmptyRect(r)) {
      p.preview = createImage(1, 1);
      p.previewAt = { x: 0, y: 0 };
      continue;
    }
    let img = p.preview;
    if (!img || img.width !== r.w || img.height !== r.h) img = createImage(r.w, r.h);
    const mw = map.rect.w;
    for (let y = 0; y < r.h; y++) {
      const sy = r.y - map.rect.y + y;
      const sx = r.x - map.rect.x;
      img.pixels.set(px.subarray(sy * mw + sx, sy * mw + sx + r.w), y * r.w);
    }
    p.preview = img;
    p.previewAt = { x: r.x, y: r.y };
  }
  d.emitFloating();
}

/** The floating previews of the active frame, by layer id (for compositePlan). */
export function floatOverlays(d: DocumentSession): Map<string, FloatOverlay> | undefined {
  const fl = d.floating;
  if (!fl) return undefined;
  const m = new Map<string, FloatOverlay>();
  for (const p of fl.pieces) {
    if (p.frame === d.activeFrame && p.preview) {
      m.set(p.layer.id, { image: p.preview, x: p.previewAt.x, y: p.previewAt.y });
    }
  }
  return m;
}

/** Restores every cel and drops the floating pixels (no undo step). */
export function cancelFloating(d: DocumentSession): void {
  const fl = d.floating;
  if (!fl) return;
  for (const p of fl.pieces) {
    if (!p.image || !p.before) continue;
    writeRect(p.image.pixels, p.image.width, fl.bounds, p.before);
    if (p.image.indices && p.beforeIdx)
      writeMaskRect(p.image.indices, p.image.width, fl.bounds, p.beforeIdx);
    d.emitPixels(p.image, fl.bounds);
  }
  d.setFloating(null);
}

/**
 * Writes the floating pixels into their cels (source-over: transparent floating pixels keep
 * what is below) and records ONE undo step with the new selection. Pixels outside the canvas
 * are dropped.
 */
export function applyFloating(d: DocumentSession, renders?: Map<FloatPiece, FloatRender>): boolean {
  const fl = d.floating;
  if (!fl) return false;
  const sp = d.sprite;
  const W = sp.width;
  const H = sp.height;
  const cmds: Command[] = [];
  const pal = d.palette.colors;
  for (const p of fl.pieces) {
    let img = p.image;
    if (!img) {
      // Paste onto an empty cel: create it (part of this undo step via pushApplied).
      if (d.activeLayerId !== p.layer.id || d.activeFrame !== p.frame) continue;
      img = d.ensureActiveCel().image;
    }
    const { map, px, idx } = renders?.get(p) ?? fl.render(p);
    const dest = { ...map.rect };
    clipInto(dest, W, H);
    const rect = emptyRect();
    if (p.before) unionInto(rect, fl.bounds.x, fl.bounds.y, fl.bounds.w, fl.bounds.h);
    unionInto(rect, dest.x, dest.y, dest.w, dest.h);
    clipInto(rect, W, H);
    if (isEmptyRect(rect)) continue;
    // "Before" = the cel before the hole: current rect with the saved bounds pixels put back.
    const before = readRect(img.pixels, W, rect);
    const beforeIdx = img.indices ? readMaskRect(img.indices, W, rect) : undefined;
    if (p.before) {
      const b = fl.bounds;
      for (let y = 0; y < b.h; y++) {
        for (let x = 0; x < b.w; x++) {
          const o = (b.y + y - rect.y) * rect.w + (b.x + x - rect.x);
          before[o] = p.before[y * b.w + x]!;
          if (beforeIdx && p.beforeIdx) beforeIdx[o] = p.beforeIdx[y * b.w + x]!;
        }
      }
    }
    writeFloat(img, map, dest, px, p.foreign ? undefined : idx);
    if (p.layer.type === 'background') forceOpaque(img, dest);
    if (sp.colorMode === 'grayscale') conformGray(img, dest);
    if (img.indices) conformIndexed(img, dest, pal, d.nearest);
    const after = readRect(img.pixels, W, rect);
    const afterIdx = img.indices ? readMaskRect(img.indices, W, rect) : undefined;
    cmds.push(new PixelDiffCommand(fl.label, img, rect, before, after, beforeIdx, afterIdx));
    d.emitPixels(img, rect);
  }
  if (fl.moveSelection) {
    const cov = fl.coverageMap();
    const m = new Uint8Array(W * H);
    const r = cov.rect;
    for (let y = 0; y < r.h; y++) {
      const Y = r.y + y;
      if (Y < 0 || Y >= H) continue;
      for (let x = 0; x < r.w; x++) {
        const X = r.x + x;
        if (X >= 0 && X < W && cov.pos[y * r.w + x]! >= 0) m[Y * W + X] = 1;
      }
    }
    const next = selectionFromMask(m, W, H);
    const cmd = new SetSelectionCommand(fl.label, d, d.selection, next);
    cmd.do();
    cmds.push(cmd);
  }
  d.setFloating(null);
  if (cmds.length === 0) return false;
  d.pushApplied(new CompoundCommand(fl.label, cmds));
  return true;
}

/** Source-over of the floating pixels onto `img` inside `dest` (indices copied where opaque). */
function writeFloat(
  img: PixelImage,
  map: TransformMap,
  dest: Rect,
  px: Uint32Array,
  idx: Uint8Array | undefined,
): void {
  const W = img.width;
  const bytes = new Uint8Array(img.pixels.buffer, img.pixels.byteOffset, img.pixels.byteLength);
  const mw = map.rect.w;
  for (let y = dest.y; y < dest.y + dest.h; y++) {
    for (let x = dest.x; x < dest.x + dest.w; x++) {
      const s = (y - map.rect.y) * mw + (x - map.rect.x);
      if (map.pos[s]! < 0) continue;
      const c = px[s]!;
      const a = c >>> 24;
      if (a === 0) continue;
      const i = y * W + x;
      if (a === 255) {
        img.pixels[i] = c;
        if (idx && img.indices) img.indices[i] = idx[s]!;
        continue;
      }
      blendPixel(bytes, i * 4, c & 0xff, (c >>> 8) & 0xff, (c >>> 16) & 0xff, a, 255, 0);
    }
  }
}

function forceOpaque(img: PixelImage, r: Rect): void {
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let i = y * img.width + r.x, end = i + r.w; i < end; i++) {
      img.pixels[i] = (img.pixels[i]! | 0xff000000) >>> 0;
    }
  }
}

export interface TransformStart extends LiftOptions {
  algo: RotateAlgo;
  cleanup: boolean;
  /**
   * Renders the pieces of a large transform off the UI thread (paint worker). `busy` is told
   * when such work starts and ends (the UI blocks input meanwhile).
   */
  renderOffThread?: (jobs: FloatRenderJob[]) => Promise<FloatRender[]>;
  busy?: (on: boolean) => void;
}

/**
 * Opens a transform: lifts the selection (or keeps the floating paste), shows it and holds it as
 * the document's pending edit, so Apply / Enter commit it as one undo step and Cancel / Esc /
 * Undo restore everything. `onDone` runs after either (e.g. to switch back to the last tool).
 */
export function startTransform(
  d: DocumentSession,
  o: TransformStart,
  onDone: () => void,
): Floating | null {
  if (d.recorder.active) return null;
  if (!d.floating) d.pendingEdit?.commit();
  const fl = d.floating ?? liftSelection(d, o);
  if (!fl) return null;
  fl.algo = o.algo;
  fl.cleanup = o.cleanup;
  if (d.floating !== fl) d.setFloating(fl);
  refreshPreview(d);
  const finish = (apply: boolean) => {
    if (d.pendingEdit === pending) d.setPendingEdit(null);
    if (d.floating !== fl) return onDone();
    if (!apply) {
      cancelFloating(d);
      return onDone();
    }
    const off = o.renderOffThread;
    if (!off || fl.workArea <= WORKER_TRANSFORM_AREA) {
      applyFloating(d);
      return onDone();
    }
    // Large: render in the worker, then write the result (the floating stays shown meanwhile).
    const pieces = fl.pieces.filter((p) => p.image || p.frame === d.activeFrame);
    o.busy?.(true);
    void off(pieces.map((p) => fl.job(p)))
      .then(
        (renders) => {
          if (renders.some((r) => r.fallback)) fl.rotspriteFallback = true;
          if (d.floating === fl) applyFloating(d, new Map(pieces.map((p, i) => [p, renders[i]!])));
        },
        () => {
          if (d.floating === fl) applyFloating(d);
        },
      )
      .finally(() => {
        o.busy?.(false);
        onDone();
      });
  };
  const pending = { commit: () => finish(true), cancel: () => finish(false) };
  d.setPendingEdit(pending);
  return fl;
}
