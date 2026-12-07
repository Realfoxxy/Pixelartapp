import { createPalette } from '../core/palette';
import { selectionFromMask } from '../core/selection';
import type { PixelImage } from '../core/image';
import { celKey, newId, type Cel, type Sprite } from '../core/sprite';
import { layersFromSnapshot, type ProjectSnapshot } from '../storage/projectFormat';
import { DocumentSession } from './documentSession';

/**
 * Cels in layer then frame order. Linked cels (one image shared by several cels) are stored
 * once: later cels point at the first one (`link`) and reuse its copied arrays.
 */
function snapshotCels(
  doc: DocumentSession,
  layerIndex: Map<string, number>,
): ProjectSnapshot['cels'] {
  const { sprite } = doc;
  const indexed = sprite.colorMode === 'indexed';
  const first = new Map<object, number>();
  const out: ProjectSnapshot['cels'] = [];
  const cels = [...sprite.cels.values()].sort(
    (a, b) => layerIndex.get(a.layerId)! - layerIndex.get(b.layerId)! || a.frame - b.frame,
  );
  for (const c of cels) {
    const base = {
      layer: layerIndex.get(c.layerId)!,
      frame: c.frame,
      x: c.x,
      y: c.y,
      width: c.image.width,
      height: c.image.height,
    };
    const link = first.get(c.image);
    if (link !== undefined) {
      const t = out[link]!;
      out.push({ ...base, pixels: t.pixels, ...(t.indices ? { indices: t.indices } : {}), link });
      continue;
    }
    first.set(c.image, out.length);
    out.push({
      ...base,
      pixels: c.image.pixels.slice(),
      ...(indexed && c.image.indices ? { indices: c.image.indices.slice() } : {}),
    });
  }
  return out;
}

/** Copies a document's state into a self-contained snapshot (safe to send to a worker). */
export function snapshotFromSession(doc: DocumentSession): ProjectSnapshot {
  const { sprite } = doc;
  const layerIndex = new Map(sprite.layers.map((l, i) => [l.id, i]));
  return {
    id: doc.id,
    name: doc.name,
    width: sprite.width,
    height: sprite.height,
    colorMode: sprite.colorMode,
    palettes: sprite.palettes.map((p) => ({
      name: p.name,
      colors: p.colors.slice(),
      meta: { ...p.meta },
    })),
    activePalette: sprite.activePalette,
    paletteLock: sprite.paletteLock,
    layers: sprite.layers.map((l) => ({
      name: l.name,
      type: l.type,
      visible: l.visible,
      locked: l.locked,
      opacity: l.opacity,
      blendMode: l.blendMode,
      parent: l.parentId === null ? -1 : layerIndex.get(l.parentId)!,
      collapsed: l.collapsed,
      ...(l.reference
        ? {
            reference: {
              x: l.reference.x,
              y: l.reference.y,
              scale: l.reference.scale,
              smooth: l.reference.smooth,
              width: l.reference.image.width,
              height: l.reference.image.height,
              pixels: l.reference.image.pixels.slice(),
            },
          }
        : {}),
    })),
    frames: sprite.frames.map((f) => ({ duration: f.duration })),
    cels: snapshotCels(doc, layerIndex),
    tags: sprite.tags.map((t) => ({
      name: t.name,
      from: t.from,
      to: t.to,
      color: t.color,
      direction: t.direction,
      repeat: t.repeat,
    })),
    onion: { ...doc.onion },
    selection: doc.selection.mask ? doc.selection.mask.slice() : null,
    selections: sprite.selections.map((n) => ({ name: n.name, mask: n.mask.slice() })),
    view: { zoom: doc.view.zoom, panX: doc.view.panX, panY: doc.view.panY },
    activeLayer: Math.max(0, layerIndex.get(doc.activeLayerId) ?? 0),
    activeFrame: doc.activeFrame,
    fileStatus: { savedAt: doc.fileSavedAt, dirtySince: doc.dirtySince },
  };
}

/**
 * Rebuilds a document from a snapshot. Layer ids are freshly generated (unique in this run).
 * `id` overrides the snapshot's id (an opened file gets a new one, so it never collides with an
 * open tab or its autosave).
 */
export function sessionFromSnapshot(s: ProjectSnapshot, id = s.id): DocumentSession {
  const layers = layersFromSnapshot(
    s.layers,
    s.layers.map(() => newId('layer')),
  );
  s.layers.forEach((l, i) => {
    const r = l.reference;
    if (r) {
      layers[i]!.reference = {
        image: { width: r.width, height: r.height, pixels: r.pixels },
        x: r.x,
        y: r.y,
        scale: r.scale,
        smooth: r.smooth,
      };
    }
  });
  const cels = new Map<string, Cel>();
  const images: PixelImage[] = [];
  for (const c of s.cels) {
    const layerId = layers[c.layer]!.id;
    // A linked cel shares the image object of the cel it links to.
    const linked = c.link !== undefined ? images[c.link] : undefined;
    const image: PixelImage =
      linked ??
      (s.colorMode === 'indexed' && c.indices
        ? { width: c.width, height: c.height, pixels: c.pixels, indices: c.indices }
        : { width: c.width, height: c.height, pixels: c.pixels });
    images.push(image);
    cels.set(celKey(layerId, c.frame), { layerId, frame: c.frame, x: c.x, y: c.y, image });
  }
  const sprite: Sprite = {
    width: s.width,
    height: s.height,
    colorMode: s.colorMode,
    palettes: s.palettes.map((p) => createPalette(p.name, p.colors, p.meta)),
    activePalette: s.activePalette,
    paletteLock: s.paletteLock,
    layers,
    frames: s.frames.map((f) => ({ ...f })),
    tags: s.tags.map((t) => ({ ...t, id: newId('tag') })),
    cels,
    selections: s.selections.map((n) => ({ id: newId('sel'), name: n.name, mask: n.mask.slice() })),
  };
  const doc = new DocumentSession(s.name, sprite, id);
  doc.activeLayerId = layers[s.activeLayer]?.id ?? layers[0]!.id;
  doc.activeFrame = s.activeFrame;
  doc.onion = { ...s.onion };
  if (s.selection) doc.selection = selectionFromMask(s.selection, s.width, s.height);
  Object.assign(doc.view, s.view, { initialized: true });
  doc.fileSavedAt = s.fileStatus.savedAt;
  doc.dirtySince = s.fileStatus.dirtySince;
  return doc;
}
