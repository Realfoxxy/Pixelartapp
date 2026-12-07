import { blendModeCode, type BlendMode } from '../core/blend';
import type { Rgba } from '../core/color';
import { conformIndexed } from '../core/colorMode';
import { compositeFrame } from '../core/composite';
import type { PixelImage } from '../core/image';
import {
  blankImage,
  clearMasked,
  cloneImage,
  copyMasked,
  isImageEmpty,
  mergeImages,
  indexedInfoFor,
  overOpaque,
  type IndexedInfo,
} from '../core/layerPixels';
import {
  childrenOf,
  findLayer,
  hasCels,
  isLockedDeep,
  isShown as isShownDeep,
  layerIndex,
  moveLayerTo,
  subtreeStart,
} from '../core/layers';
import { MAX_LAYERS } from '../core/limits';
import {
  celKey,
  cleanLayerName,
  createLayer,
  getCel,
  newId,
  type Layer,
  type LayerType,
  type ReferenceImage,
  type Sprite,
} from '../core/sprite';
import type { DocumentSession } from './documentSession';

/**
 * Layer operations on one document. Each is ONE undo step (DocumentSession.layerEdit) and never
 * edits an existing image in place. Operations that change pixels (merge, layer via copy/cut)
 * respect the selection mask: nothing outside it changes.
 */

/** Why an operation could not run (shown as a short message). */
export type LayerOpError = 'tooManyLayers' | 'noTransparentIndex' | null;
let lastError: LayerOpError = null;
/** Reason the last refused operation gave (cleared by every operation). */
export const layerOpError = (): LayerOpError => lastError;

/** "Layer N" / "Group N" with the next free number. */
function nextName(sprite: Sprite, prefix: string): string {
  let n = 1;
  const re = new RegExp(`^${prefix} (\\d+)$`);
  for (const l of sprite.layers) {
    const m = re.exec(l.name);
    if (m) n = Math.max(n, Number(m[1]) + 1);
  }
  return `${prefix} ${n}`;
}

/**
 * Palette info for new empty pixels in Indexed mode. Adds a transparent entry to the active
 * palette when it has none (and has room); returns null when that is impossible. Must run inside
 * a layerEdit that captures palettes.
 */
function indexedInfo(doc: DocumentSession): IndexedInfo | undefined | null {
  return indexedInfoFor(doc.sprite);
}

const needsPalettes = (doc: DocumentSession) => doc.sprite.colorMode === 'indexed';

/** Snaps an Indexed image (new, not shared) to the palette after blending. */
function conform(doc: DocumentSession, img: PixelImage): PixelImage {
  if (doc.sprite.colorMode !== 'indexed' || !img.indices) return img;
  conformIndexed(img, { x: 0, y: 0, w: img.width, h: img.height }, doc.palette.colors, doc.nearest);
  return img;
}

/** Inserts `layers` (bottom first; first entry decides the parent) directly above `aboveOf`. */
function insertAbove(sprite: Sprite, aboveOf: Layer | undefined, layers: Layer[]): void {
  const at = aboveOf ? layerIndex(sprite.layers, aboveOf.id) + 1 : sprite.layers.length;
  sprite.layers.splice(at, 0, ...layers);
}

/** Gives a cel-holding layer an empty cel in every frame. */
function addBlankCels(sprite: Sprite, layer: Layer, ix: IndexedInfo | undefined): void {
  sprite.frames.forEach((_, f) => {
    sprite.cels.set(celKey(layer.id, f), {
      layerId: layer.id,
      frame: f,
      x: 0,
      y: 0,
      image: blankImage(sprite.width, sprite.height, ix),
    });
  });
}

/** The layer new layers go above: the active one (a background is fine; inside its group). */
const anchorOf = (doc: DocumentSession): Layer => doc.activeLayer;

function canAdd(doc: DocumentSession, count = 1): boolean {
  if (doc.sprite.layers.length + count > MAX_LAYERS) {
    lastError = 'tooManyLayers';
    return false;
  }
  return true;
}

/** New empty layer above the active one (same group). */
export function addLayer(doc: DocumentSession, type: 'normal' | 'group' = 'normal'): boolean {
  lastError = null;
  if (!canAdd(doc)) return false;
  return doc.layerEdit(
    type === 'group' ? 'New group' : 'New layer',
    () => {
      const sp = doc.sprite;
      const anchor = anchorOf(doc);
      const layer = createLayer(nextName(sp, type === 'group' ? 'Group' : 'Layer'), type);
      layer.parentId = anchor.type === 'reference' ? null : anchor.parentId;
      if (type === 'normal') {
        const ix = indexedInfo(doc);
        if (ix === null) {
          lastError = 'noTransparentIndex';
          return false;
        }
        addBlankCels(sp, layer, ix);
      }
      insertAbove(sp, anchor, [layer]);
      doc.activeLayerId = layer.id;
    },
    needsPalettes(doc),
  );
}

/** Puts the active layer (or a new empty group) into a new group. */
export function groupActiveLayer(doc: DocumentSession): boolean {
  lastError = null;
  const l = doc.activeLayer;
  if (l.type === 'background' || l.type === 'reference') return addLayer(doc, 'group');
  if (!canAdd(doc)) return false;
  return doc.layerEdit('Group layer', () => {
    const sp = doc.sprite;
    const g = createLayer(nextName(sp, 'Group'), 'group');
    g.parentId = l.parentId;
    insertAbove(sp, l, [g]);
    l.parentId = g.id;
    doc.activeLayerId = g.id;
  });
}

/** Duplicates the active layer (a group with everything in it) above itself. */
export function duplicateLayer(doc: DocumentSession): boolean {
  lastError = null;
  const sp = doc.sprite;
  const l = doc.activeLayer;
  if (l.type === 'background') return layerViaCopy(doc, true);
  const i = layerIndex(sp.layers, l.id);
  const block = sp.layers.slice(subtreeStart(sp.layers, i), i + 1);
  if (!canAdd(doc, block.length)) return false;
  return doc.layerEdit('Duplicate layer', () => {
    const ids = new Map<string, string>();
    const copies = block.map((src) => {
      const c: Layer = { ...createLayer(src.name, src.type), ...src, id: newId('layer') };
      ids.set(src.id, c.id);
      if (src === l) c.name = cleanLayerName(`${src.name} copy`);
      if (src.reference) c.reference = { ...src.reference };
      return c;
    });
    for (const c of copies)
      c.parentId = c.parentId !== null ? (ids.get(c.parentId) ?? c.parentId) : null;
    for (const src of block) {
      sp.frames.forEach((_, f) => {
        const cel = getCel(sp, src.id, f);
        const id = ids.get(src.id)!;
        if (cel) sp.cels.set(celKey(id, f), { ...cel, layerId: id, image: cloneImage(cel.image) });
      });
    }
    insertAbove(sp, l, copies);
    doc.activeLayerId = copies[copies.length - 1]!.id;
  });
}

/** True if deleting `l` would leave a layer with pixels to draw on. */
export function canDeleteLayer(doc: DocumentSession, l = doc.activeLayer): boolean {
  const sp = doc.sprite;
  const i = layerIndex(sp.layers, l.id);
  if (i < 0) return false;
  const start = subtreeStart(sp.layers, i);
  return sp.layers.some((x, k) => (k < start || k > i) && hasCels(x));
}

/** Deletes the active layer (a group with everything in it). */
export function deleteLayer(doc: DocumentSession): boolean {
  lastError = null;
  const l = doc.activeLayer;
  if (!canDeleteLayer(doc, l)) return false;
  return doc.layerEdit('Delete layer', () => {
    const sp = doc.sprite;
    const i = layerIndex(sp.layers, l.id);
    const start = subtreeStart(sp.layers, i);
    const removed = sp.layers.splice(start, i - start + 1);
    for (const r of removed)
      for (let f = 0; f < sp.frames.length; f++) sp.cels.delete(celKey(r.id, f));
    // The layer that was below takes over (else the one above).
    const next = sp.layers[Math.max(0, start - 1)] ?? sp.layers[0]!;
    doc.activeLayerId = next.id;
  });
}

/** Renames a layer (user text is cleaned: control characters, max length). */
export function renameLayer(doc: DocumentSession, id: string, name: string): boolean {
  const l = findLayer(doc.sprite.layers, id);
  if (!l) return false;
  const clean = cleanLayerName(name, l.name);
  return doc.layerEdit('Rename layer', () => {
    l.name = clean;
  });
}

export interface LayerPatch {
  visible?: boolean;
  locked?: boolean;
  opacity?: number;
  blendMode?: BlendMode;
}

/** Changes layer properties as one undo step. Backgrounds keep opacity 255 and Normal mode. */
export function setLayerProps(doc: DocumentSession, id: string, patch: LayerPatch): boolean {
  const l = findLayer(doc.sprite.layers, id);
  if (!l) return false;
  const label =
    patch.visible !== undefined
      ? patch.visible
        ? 'Show layer'
        : 'Hide layer'
      : patch.locked !== undefined
        ? patch.locked
          ? 'Lock layer'
          : 'Unlock layer'
        : patch.opacity !== undefined
          ? 'Layer opacity'
          : 'Blend mode';
  return doc.layerEdit(label, () => applyPatch(l, patch));
}

/** Applies a patch without recording (live slider preview; commit with doc.commitLayers). */
export function applyPatch(l: Layer, patch: LayerPatch): void {
  if (patch.visible !== undefined) l.visible = patch.visible;
  if (patch.locked !== undefined) l.locked = patch.locked;
  if (l.type === 'background') return;
  if (patch.opacity !== undefined)
    l.opacity = Math.max(0, Math.min(255, Math.round(patch.opacity)));
  if (patch.blendMode !== undefined) l.blendMode = patch.blendMode;
}

/** Group collapse in the panel: view state, saved with the project, not an undo step. */
export function setCollapsed(doc: DocumentSession, id: string, collapsed: boolean): void {
  const l = findLayer(doc.sprite.layers, id);
  if (!l || l.type !== 'group' || l.collapsed === collapsed) return;
  l.collapsed = collapsed;
  doc.persistVersion++;
  doc.emitLayers();
}

/** Moves a layer (with its group contents) into `parentId`, directly above `belowId`. */
export function moveLayer(
  doc: DocumentSession,
  id: string,
  parentId: string | null,
  belowId: string | null,
): boolean {
  const next = moveLayerTo(doc.sprite.layers, id, parentId, belowId);
  if (!next) return false;
  return doc.layerEdit('Move layer', () => {
    doc.sprite.layers = next;
    findLayer(next, id)!.parentId = parentId;
  });
}

/**
 * One step up (dir 1) or down (-1) among its siblings; at the end of a group it leaves the group.
 */
export function stepLayer(doc: DocumentSession, dir: 1 | -1): boolean {
  const sp = doc.sprite;
  const l = doc.activeLayer;
  const sibs = childrenOf(sp.layers, l.parentId);
  const k = sibs.indexOf(l);
  if (dir === 1) {
    const above = sibs[k + 1];
    if (above) return moveLayer(doc, l.id, l.parentId, above.id);
    const parent = findLayer(sp.layers, l.parentId);
    if (!parent) return false;
    return moveLayer(doc, l.id, parent.parentId, parent.id);
  }
  if (k >= 2) return moveLayer(doc, l.id, l.parentId, sibs[k - 2]!.id);
  if (k === 1) return moveLayer(doc, l.id, l.parentId, null);
  const parent = findLayer(sp.layers, l.parentId);
  if (!parent) return false;
  // Out of the group, below it: above the group's lower sibling, or at the parent's bottom.
  const psibs = childrenOf(sp.layers, parent.parentId);
  const pk = psibs.indexOf(parent);
  return moveLayer(doc, l.id, parent.parentId, pk > 0 ? psibs[pk - 1]!.id : null);
}

/** The layer Merge Down merges into: the sibling directly below, if it holds pixels. */
export function mergeTarget(doc: DocumentSession): Layer | null {
  const sp = doc.sprite;
  const l = doc.activeLayer;
  if (l.type !== 'normal') return null;
  const sibs = childrenOf(sp.layers, l.parentId);
  const below = sibs[sibs.indexOf(l) - 1];
  if (!below || !hasCels(below)) return null;
  if (isLockedDeep(sp.layers, l) || isLockedDeep(sp.layers, below)) return null;
  return below;
}

/**
 * Merge Down: the active layer is blended (its opacity and blend mode) into the layer below.
 * With a selection only the selected pixels move down (cleared from the upper layer, which
 * stays); without one the upper layer is removed.
 */
export function mergeDown(doc: DocumentSession): boolean {
  lastError = null;
  const below = mergeTarget(doc);
  if (!below) return false;
  const l = doc.activeLayer;
  const mask = doc.selection.mask;
  return doc.layerEdit(
    'Merge down',
    () => {
      const sp = doc.sprite;
      const ix = indexedInfo(doc);
      if (ix === null) {
        lastError = 'noTransparentIndex';
        return false;
      }
      const mode = blendModeCode(l.blendMode);
      for (let f = 0; f < sp.frames.length; f++) {
        const up = getCel(sp, l.id, f);
        if (!up || !l.visible) continue;
        const low = getCel(sp, below.id, f);
        const lowImg = low?.image ?? blankImage(sp.width, sp.height, ix);
        const merged = conform(doc, mergeImages(lowImg, up.image, l.opacity, mode, mask));
        sp.cels.set(celKey(below.id, f), {
          layerId: below.id,
          frame: f,
          x: 0,
          y: 0,
          image: merged,
        });
        if (mask) sp.cels.set(celKey(l.id, f), { ...up, image: clearMasked(up.image, mask, ix) });
      }
      if (!mask) {
        sp.layers.splice(layerIndex(sp.layers, l.id), 1);
        for (let f = 0; f < sp.frames.length; f++) sp.cels.delete(celKey(l.id, f));
        doc.activeLayerId = below.id;
      }
    },
    needsPalettes(doc),
  );
}

/**
 * Flatten: every visible layer (blend modes, opacity, groups) into one layer; hidden layers are
 * dropped, reference layers kept. The result is a background if there was one. Whole image: the
 * selection does not apply.
 */
export function flattenLayers(doc: DocumentSession): boolean {
  lastError = null;
  const sp = doc.sprite;
  if (!sp.layers.some((l) => l.type !== 'reference')) return false;
  if (doc.selection.mask) return flattenSelection(doc, doc.selection.mask);
  return doc.layerEdit(
    'Flatten',
    () => {
      const ix = indexedInfo(doc);
      if (ix === null) {
        lastError = 'noTransparentIndex';
        return false;
      }
      const hadBg = sp.layers[0]?.type === 'background';
      const flat = createLayer(hadBg ? 'Background' : 'Flattened', hadBg ? 'background' : 'normal');
      const images = sp.frames.map((_, f) => compositeFrame(sp, f));
      for (const l of sp.layers)
        if (l.type !== 'reference')
          for (let f = 0; f < sp.frames.length; f++) sp.cels.delete(celKey(l.id, f));
      images.forEach((img, f) => {
        let image: PixelImage = img;
        if (ix) {
          image = { ...img, indices: new Uint8Array(img.pixels.length).fill(ix.transparent) };
          // Every pixel is checked against the palette (indices start as transparent).
          conformIndexed(
            image,
            { x: 0, y: 0, w: img.width, h: img.height },
            ix.colors,
            doc.nearest,
          );
        }
        sp.cels.set(celKey(flat.id, f), { layerId: flat.id, frame: f, x: 0, y: 0, image });
      });
      const refs = sp.layers.filter((l) => l.type === 'reference');
      sp.layers = [flat, ...refs];
      doc.activeLayerId = flat.id;
    },
    needsPalettes(doc),
  );
}

/**
 * Flatten with a selection (SELECTION MASK RULE): only the selected pixels are flattened. In
 * every frame, the visible image inside the selection goes into the lowest visible pixel layer
 * and is cleared from every other visible pixel layer; outside the selection nothing changes
 * and every layer stays. Hidden and reference layers are left alone. One undo step. Cels are
 * replaced by new images (a linked cel that changes becomes its own image).
 */
function flattenSelection(doc: DocumentSession, mask: Uint8Array): boolean {
  const sp = doc.sprite;
  const visible = sp.layers.filter((l) => hasCels(l) && isShownDeep(sp.layers, l));
  const target = visible[0];
  if (!target) return false;
  return doc.layerEdit(
    'Flatten',
    () => {
      const ix = indexedInfo(doc);
      if (ix === null) {
        lastError = 'noTransparentIndex';
        return false;
      }
      for (let f = 0; f < sp.frames.length; f++) {
        const flat = compositeFrame(sp, f);
        for (const l of visible) {
          const cel = getCel(sp, l.id, f);
          if (l !== target && !cel) continue;
          let image: PixelImage;
          if (l === target) {
            image = cel ? cloneImage(cel.image) : blankImage(sp.width, sp.height, ix ?? undefined);
            for (let i = 0; i < mask.length; i++) if (mask[i]) image.pixels[i] = flat.pixels[i]!;
            if (l.type === 'background') {
              for (let i = 0; i < mask.length; i++) {
                if (mask[i]) image.pixels[i] = (image.pixels[i]! | 0xff000000) >>> 0;
              }
            }
            if (image.indices && ix) {
              conformIndexed(image, doc.selection.bounds, ix.colors, doc.nearest);
            }
          } else {
            image = clearMasked(cel!.image, mask, ix ?? undefined);
          }
          sp.cels.set(celKey(l.id, f), { layerId: l.id, frame: f, x: 0, y: 0, image });
        }
      }
    },
    needsPalettes(doc),
  );
}

/**
 * Layer via copy (cut = false): the selected pixels of the active layer (all of them without a
 * selection) on a new layer above it. New layer from selection (cut = true): the same, but the
 * pixels are removed from the source layer. Only pixels inside the selection are touched.
 */
export function layerViaCopy(doc: DocumentSession, fromBackground = false, cut = false): boolean {
  lastError = null;
  const sp = doc.sprite;
  const l = doc.activeLayer;
  if (!hasCels(l)) return false;
  if (cut && (l.type === 'background' || isLockedDeep(sp.layers, l) || !doc.selection.mask))
    return false;
  if (!canAdd(doc)) return false;
  const mask = doc.selection.mask;
  return doc.layerEdit(
    cut ? 'New layer from selection' : fromBackground ? 'Duplicate layer' : 'Layer via copy',
    () => {
      const ix = indexedInfo(doc);
      if (ix === null) {
        lastError = 'noTransparentIndex';
        return false;
      }
      const name = fromBackground ? `${l.name} copy` : nextName(sp, 'Layer');
      const layer = createLayer(cleanLayerName(name));
      layer.parentId = l.parentId;
      for (let f = 0; f < sp.frames.length; f++) {
        const cel = getCel(sp, l.id, f);
        const image = cel ? copyMasked(cel.image, mask, ix) : blankImage(sp.width, sp.height, ix);
        sp.cels.set(celKey(layer.id, f), { layerId: layer.id, frame: f, x: 0, y: 0, image });
        if (cut && cel)
          sp.cels.set(celKey(l.id, f), { ...cel, image: clearMasked(cel.image, mask, ix) });
      }
      insertAbove(sp, l, [layer]);
      doc.activeLayerId = layer.id;
    },
    needsPalettes(doc),
  );
}

/** Background: the active top-level normal layer over `color`, opaque, moved to the bottom. */
export function convertToBackground(doc: DocumentSession, color: Rgba): boolean {
  const sp = doc.sprite;
  const l = doc.activeLayer;
  if (l.type !== 'normal' || l.parentId !== null || sp.layers[0]?.type === 'background')
    return false;
  if (isLockedDeep(sp.layers, l)) return false;
  return doc.layerEdit('Convert to background', () => {
    const solid = doc.constrainColor((color | 0xff000000) >>> 0);
    for (let f = 0; f < sp.frames.length; f++) {
      const cel = getCel(sp, l.id, f);
      let image = overOpaque(cel?.image ?? blankImage(sp.width, sp.height), solid);
      if (sp.colorMode === 'indexed') {
        image = { ...image, indices: new Uint8Array(image.pixels.length) };
        conformIndexed(
          image,
          { x: 0, y: 0, w: image.width, h: image.height },
          doc.palette.colors,
          doc.nearest,
        );
      }
      sp.cels.set(celKey(l.id, f), { layerId: l.id, frame: f, x: 0, y: 0, image });
    }
    sp.layers.splice(layerIndex(sp.layers, l.id), 1);
    sp.layers.unshift(l);
    l.type = 'background';
    l.opacity = 255;
    l.blendMode = 'normal';
    if (l.name.startsWith('Layer ')) l.name = 'Background';
  });
}

/** The background becomes a normal layer (pixels unchanged). */
export function convertToLayer(doc: DocumentSession): boolean {
  const l = doc.activeLayer;
  if (l.type !== 'background') return false;
  return doc.layerEdit('Convert to layer', () => {
    l.type = 'normal';
  });
}

/**
 * Adds a reference layer with `image` (RGBA) fitted and centred on the canvas, at the bottom
 * (above the background) and makes it active.
 */
export function addReferenceLayer(doc: DocumentSession, image: PixelImage, name: string): boolean {
  lastError = null;
  if (!canAdd(doc)) return false;
  return doc.layerEdit('New reference layer', () => {
    const sp = doc.sprite;
    const layer = createLayer(cleanLayerName(name, 'Reference'), 'reference');
    const scale = Math.min(sp.width / image.width, sp.height / image.height);
    layer.reference = {
      image: { width: image.width, height: image.height, pixels: image.pixels },
      scale,
      x: (sp.width - image.width * scale) / 2,
      y: (sp.height - image.height * scale) / 2,
      smooth: true,
    };
    const at = sp.layers[0]?.type === 'background' ? 1 : 0;
    sp.layers.splice(at, 0, layer);
    doc.activeLayerId = layer.id;
  });
}

/** Changes a reference layer's placement as one undo step. */
export function setReference(
  doc: DocumentSession,
  id: string,
  patch: Partial<Omit<ReferenceImage, 'image'>>,
): boolean {
  const l = findLayer(doc.sprite.layers, id);
  if (!l?.reference) return false;
  return doc.layerEdit('Reference layer', () => {
    l.reference = { ...l.reference!, ...patch };
  });
}

/** True if the active layer's cels are all empty (nothing to merge or copy). */
export const isLayerEmpty = (doc: DocumentSession, l: Layer): boolean =>
  doc.sprite.frames.every((_, f) => {
    const c = getCel(doc.sprite, l.id, f);
    return !c || isImageEmpty(c.image);
  });

export type { LayerType };
