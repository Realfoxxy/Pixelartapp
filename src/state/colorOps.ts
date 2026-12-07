import type { ColorScope } from '../tools/toolOptions';
import {
  captureColorState,
  capturePalettes,
  PaletteCommand,
  SpriteColorCommand,
  type IndexChange,
  type PaletteState,
} from '../commands/paletteCommands';
import { CompoundCommand } from '../commands/command';
import { PixelDiffCommand } from '../commands/pixelDiff';
import { applyAdjustment, type Adjustment } from '../core/adjust';
import { alpha, type Rgba } from '../core/color';
import { conformIndexed, convertImage } from '../core/colorMode';
import { readRect, type PixelImage } from '../core/image';
import { hasCels, isLockedDeep } from '../core/layers';
import {
  clonePalette,
  createPalette,
  indexMapFor,
  MAX_PALETTE_COLORS,
  MAX_PALETTES,
  transparentIndex,
  type Palette,
  type PaletteEdit,
} from '../core/palette';
import type { Rect } from '../core/rect';
import { remapPixels, type DitherMethod, type RemapResult } from '../core/remap';
import { readMaskRect } from '../core/selection';
import { getCel, type ColorMode } from '../core/sprite';
import type { DocumentSession } from './documentSession';

/**
 * Palette and color operations on one document. Every change is one undo step and follows the
 * color-mode rules: in Indexed mode pixels follow their palette index.
 */

function commitPalettes(
  doc: DocumentSession,
  label: string,
  after: PaletteState,
  indexChanges: IndexChange[] = [],
): void {
  if (doc.recorder.active) return;
  doc.execute(
    new PaletteCommand(label, doc.sprite, capturePalettes(doc.sprite), after, indexChanges),
  );
}

/** Applies a structural edit (move/remove/insert/sort) to the active palette. */
export function editActivePalette(doc: DocumentSession, label: string, edit: PaletteEdit): void {
  const sp = doc.sprite;
  const after = capturePalettes(sp);
  const old = sp.palettes[sp.activePalette]!.colors;
  after.palettes[sp.activePalette]!.colors = edit.colors.slice(0, MAX_PALETTE_COLORS);
  const changes: IndexChange[] = [];
  if (sp.colorMode === 'indexed') {
    const map = indexMapFor(old, edit);
    for (const cel of sp.cels.values()) {
      const idx = cel.image.indices;
      if (!idx) continue;
      const next = new Uint8Array(idx.length);
      let changed = false;
      for (let i = 0; i < idx.length; i++) {
        next[i] = map[idx[i]!]!;
        if (next[i] !== idx[i]) changed = true;
      }
      if (changed) changes.push({ image: cel.image, before: idx.slice(), after: next });
    }
  }
  commitPalettes(doc, label, after, changes);
}

/** New colors for the active palette's entries, same order (Indexed pixels follow). */
export function setActiveColors(
  doc: DocumentSession,
  label: string,
  colors: readonly Rgba[],
): void {
  const after = capturePalettes(doc.sprite);
  after.palettes[after.activePalette]!.colors = colors
    .slice(0, MAX_PALETTE_COLORS)
    .map((c) => c >>> 0);
  commitPalettes(doc, label, after);
}

/** Switches the active palette. In Indexed mode the sprite is recolored (palette swap). */
export function switchPalette(doc: DocumentSession, index: number): void {
  const sp = doc.sprite;
  if (index === sp.activePalette || index < 0 || index >= sp.palettes.length) return;
  commitPalettes(doc, 'Switch palette', { ...capturePalettes(sp), activePalette: index });
}

/** Adds a palette after the others (max 64) and makes it active unless `activate` is false. */
export function addPalette(doc: DocumentSession, palette: Palette, activate = true): boolean {
  const sp = doc.sprite;
  if (sp.palettes.length >= MAX_PALETTES) return false;
  const after = capturePalettes(sp);
  after.palettes.push(clonePalette(palette));
  if (activate) after.activePalette = after.palettes.length - 1;
  commitPalettes(doc, 'Add palette', after);
  return true;
}

/** Deletes a palette (never the last one). */
export function removePalette(doc: DocumentSession, index: number): void {
  const sp = doc.sprite;
  if (sp.palettes.length <= 1 || index < 0 || index >= sp.palettes.length) return;
  const after = capturePalettes(sp);
  after.palettes.splice(index, 1);
  if (after.activePalette > index || after.activePalette >= after.palettes.length)
    after.activePalette = Math.max(0, after.activePalette - 1);
  commitPalettes(doc, 'Delete palette', after);
}

export function renamePalette(doc: DocumentSession, index: number, name: string): void {
  const sp = doc.sprite;
  const p = sp.palettes[index];
  if (!p) return;
  const clean = createPalette(name, []).name;
  if (clean === p.name) return;
  const after = capturePalettes(sp);
  after.palettes[index]!.name = clean;
  commitPalettes(doc, 'Rename palette', after);
}

/** Copies a palette (new id) right after the original and activates it. */
export function duplicatePalette(doc: DocumentSession, index: number, name: string): void {
  const p = doc.sprite.palettes[index];
  if (!p) return;
  addPalette(doc, createPalette(name, p.colors, p.meta));
}

/** Palette lock is a document preference (saved in the project, not an undo step). */
export function setPaletteLock(doc: DocumentSession, on: boolean): void {
  if (doc.sprite.paletteLock === on) return;
  doc.sprite.paletteLock = on;
  doc.markChanged();
  doc.emitChange();
}

/** True if any cel has fully transparent pixels. */
function hasTransparency(doc: DocumentSession): boolean {
  for (const cel of doc.sprite.cels.values()) {
    const px = cel.image.pixels;
    for (let i = 0; i < px.length; i++) if (alpha(px[i]!) === 0) return true;
  }
  return false;
}

/** Computes a remap (nearest/dithered palette colors) of one image; may run in a worker. */
export type RemapRunner = (req: {
  pixels: Uint32Array;
  width: number;
  height: number;
  colors: number[];
  method: DitherMethod;
  mask: Uint8Array | null;
}) => RemapResult | Promise<RemapResult>;

const syncRemap: RemapRunner = (r) =>
  remapPixels(r.pixels, r.width, r.height, r.colors, r.method, r.mask);

/**
 * Converts the whole sprite to another color mode as one undo step. To Indexed: every cel is
 * mapped to the active palette (nearest, Bayer or Floyd–Steinberg); a transparent entry is
 * appended when the sprite has transparent pixels and the palette has none and has room.
 * Resolves false (nothing changed) if the document was edited meanwhile.
 */
export async function convertColorMode(
  doc: DocumentSession,
  to: ColorMode,
  dither: DitherMethod,
  run: RemapRunner = syncRemap,
): Promise<boolean> {
  const sp = doc.sprite;
  if (doc.recorder.active || to === sp.colorMode) return false;
  if (to === 'indexed' && doc.palette.colors.length === 0) return false;
  const version = doc.contentVersion;
  const before = captureColorState(sp);
  const after = captureColorState(sp);
  after.colorMode = to;
  if (to === 'indexed') {
    const pal = after.palettes.palettes[after.palettes.activePalette]!;
    if (
      transparentIndex(pal.colors) < 0 &&
      pal.colors.length < MAX_PALETTE_COLORS &&
      hasTransparency(doc)
    ) {
      pal.colors = [...pal.colors, 0];
    }
    // Linked cels share one image: convert it once so they stay linked.
    const done = new Map<PixelImage, PixelImage>();
    for (const [k, cel] of after.cels) {
      let image = done.get(cel.image);
      if (!image) {
        const { width, height } = cel.image;
        const r = await run({
          pixels: cel.image.pixels,
          width,
          height,
          colors: pal.colors.slice(),
          method: dither,
          mask: null,
        });
        image = { width, height, pixels: r.pixels, indices: r.indices };
        done.set(cel.image, image);
      }
      after.cels.set(k, { ...cel, image });
    }
  } else {
    const done = new Map<PixelImage, PixelImage>();
    for (const [k, cel] of after.cels) {
      let image = done.get(cel.image);
      if (!image) {
        image = convertImage(cel.image, to, [], 'none');
        done.set(cel.image, image);
      }
      after.cels.set(k, { ...cel, image });
    }
  }
  if (doc.contentVersion !== version || doc.recorder.active) return false;
  doc.execute(new SpriteColorCommand(`Color mode: ${to}`, sp, before, after));
  return true;
}

/**
 * "Remap sprite to palette" (RGBA mode): every cel's colors become the nearest active-palette
 * colors (optionally dithered), clipped to the selection; one undo step.
 */
export async function remapSprite(
  doc: DocumentSession,
  dither: DitherMethod,
  run: RemapRunner = syncRemap,
  scope: ColorScope = 'all',
): Promise<boolean> {
  const sp = doc.sprite;
  const colors = doc.palette.colors.slice();
  if (doc.recorder.active || sp.colorMode !== 'rgba' || colors.length === 0) return false;
  const version = doc.contentVersion;
  const before = captureColorState(sp);
  const after = captureColorState(sp);
  const mask = doc.selection.mask;
  const targets = new Set(scopeImages(doc, scope));
  if (targets.size === 0) return false;
  const done = new Map<PixelImage, PixelImage>();
  for (const [k, cel] of after.cels) {
    if (!targets.has(cel.image)) continue;
    let image = done.get(cel.image);
    if (!image) {
      const { width, height } = cel.image;
      // Cels are sprite-sized and at (0, 0).
      const m = mask && mask.length === width * height ? mask : null;
      const { pixels } = await run({
        pixels: cel.image.pixels,
        width,
        height,
        colors,
        method: dither,
        mask: m,
      });
      image = { width, height, pixels };
      done.set(cel.image, image);
    }
    after.cels.set(k, { ...cel, image });
  }
  if (doc.contentVersion !== version || doc.recorder.active) return false;
  doc.execute(new SpriteColorCommand('Remap to palette', sp, before, after));
  return true;
}

/** Which cels a color operation changes (see COLOR_SCOPES). */
export type LayerScope = ColorScope;

/**
 * Images a color operation may change: the current cel, every frame of the active layer, every
 * layer of the active frame, or everything. Locked layers (or layers in a locked group) are never
 * changed; empty cels have nothing to change; a linked image counts once.
 */
export function scopeImages(doc: DocumentSession, scope: ColorScope): PixelImage[] {
  const sp = doc.sprite;
  const oneLayer = scope === 'cel' || scope === 'layerFrames';
  const oneFrame = scope === 'cel' || scope === 'frameLayers';
  const layers = oneLayer ? [doc.activeLayer] : sp.layers;
  const out = new Set<PixelImage>();
  for (const l of layers) {
    if (!hasCels(l) || isLockedDeep(sp.layers, l)) continue;
    for (let f = 0; f < sp.frames.length; f++) {
      if (oneFrame && f !== doc.activeFrame) continue;
      const cel = getCel(sp, l.id, f);
      if (cel) out.add(cel.image);
    }
  }
  return [...out];
}

interface PreviewTarget {
  image: PixelImage;
  orig: Uint32Array;
  origIdx: Uint8Array | undefined;
}

/**
 * Live preview of a pixel operation (adjustments) on the active layer or on all layers:
 * update() recomputes from the original pixels and shows the result, commit() records ONE undo
 * step, cancel() restores. Only pixels inside the selection (or the whole cel) change.
 */
export class CelPreview {
  private readonly targets: PreviewTarget[];
  readonly rect: Rect;
  private done = false;

  constructor(
    private readonly doc: DocumentSession,
    private readonly label: string,
    scope: ColorScope = 'cel',
  ) {
    this.targets = scopeImages(doc, scope).map((image) => ({
      image,
      orig: image.pixels.slice(),
      origIdx: image.indices?.slice(),
    }));
    const b = doc.selection.bounds;
    const { width, height } = doc.sprite;
    this.rect = doc.selection.mask ? { ...b } : { x: 0, y: 0, w: width, h: height };
  }

  /** Number of layers the preview changes (0 = nothing to do, e.g. the layer is locked). */
  get layerCount(): number {
    return this.targets.length;
  }

  /** Recomputes the preview with an adjustment. */
  update(adj: Adjustment): void {
    if (this.done) return;
    const mask = this.doc.selection.mask;
    for (const t of this.targets) {
      const img = t.image;
      const { width } = img;
      // Back to the original inside the rect, then apply.
      for (let y = this.rect.y; y < this.rect.y + this.rect.h; y++) {
        const s = y * width + this.rect.x;
        img.pixels.set(t.orig.subarray(s, s + this.rect.w), s);
        if (img.indices && t.origIdx) img.indices.set(t.origIdx.subarray(s, s + this.rect.w), s);
      }
      applyAdjustment(t.orig, img.pixels, width, this.rect, mask, adj);
      if (img.indices) conformIndexed(img, this.rect, this.doc.palette.colors, this.doc.nearest);
      else if (this.doc.sprite.colorMode === 'grayscale') this.doc.conform?.(img, this.rect);
      this.doc.emitPixels(img, this.rect);
    }
  }

  commit(): void {
    if (this.done) return;
    this.done = true;
    const steps: PixelDiffCommand[] = [];
    for (const t of this.targets) {
      const img = t.image;
      const before = readRect(t.orig, img.width, this.rect);
      const after = readRect(img.pixels, img.width, this.rect);
      const ib = t.origIdx ? readMaskRect(t.origIdx, img.width, this.rect) : undefined;
      const ia = img.indices ? readMaskRect(img.indices, img.width, this.rect) : undefined;
      let changed = false;
      for (let i = 0; i < before.length && !changed; i++) {
        changed = before[i] !== after[i] || (ib !== undefined && ib[i] !== ia![i]);
      }
      if (changed)
        steps.push(new PixelDiffCommand(this.label, img, this.rect, before, after, ib, ia));
    }
    if (steps.length === 1) this.doc.pushApplied(steps[0]!);
    else if (steps.length > 1) this.doc.pushApplied(new CompoundCommand(this.label, steps));
  }

  cancel(): void {
    if (this.done) return;
    this.done = true;
    for (const t of this.targets) {
      t.image.pixels.set(t.orig);
      if (t.image.indices && t.origIdx) t.image.indices.set(t.origIdx);
      this.doc.emitPixels(t.image, this.rect);
    }
  }
}

/** Applies an adjustment at once (no preview) as one undo step. */
export function adjustActiveCel(
  doc: DocumentSession,
  label: string,
  adj: Adjustment,
  scope: ColorScope = 'cel',
): void {
  if (doc.recorder.active) return;
  const p = new CelPreview(doc, label, scope);
  p.update(adj);
  p.commit();
}
