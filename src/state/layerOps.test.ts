import { describe, expect, it } from 'vitest';
import { packRgba, unpackRgba } from '../core/color';
import { compositeFrame } from '../core/composite';
import { createImage } from '../core/image';
import { layersValid } from '../core/layers';
import { createPalette } from '../core/palette';
import { rectSelection } from '../core/selection';
import { getCel } from '../core/sprite';
import { DocumentSession } from './documentSession';
import {
  addLayer,
  addReferenceLayer,
  convertToBackground,
  deleteLayer,
  duplicateLayer,
  flattenLayers,
  groupActiveLayer,
  layerViaCopy,
  mergeDown,
  moveLayer,
  renameLayer,
  setLayerProps,
  stepLayer,
} from './layerOps';

const R = packRgba(255, 0, 0, 255);
const G = packRgba(0, 255, 0, 255);
const B = packRgba(0, 0, 255, 255);

/** 4x4 document: bottom layer all blue, a top layer with red in the left half. */
function twoLayers() {
  const d = DocumentSession.create('t', 4, 4);
  d.activeCel.image.pixels.fill(B);
  const bottom = d.activeLayer;
  addLayer(d);
  const top = d.activeLayer;
  const px = d.activeCel.image.pixels;
  for (let y = 0; y < 4; y++) px.fill(R, y * 4, y * 4 + 2);
  d.history.clear();
  return { d, bottom, top };
}

const pixelsOf = (d: DocumentSession, id: string) => [...getCel(d.sprite, id, 0)!.image.pixels];
const names = (d: DocumentSession) => d.sprite.layers.map((l) => l.name);

describe('layer operations', () => {
  it('add, duplicate, rename, delete: one undo step each, undo restores exactly', () => {
    const d = DocumentSession.create('t', 2, 2);
    expect(addLayer(d)).toBe(true);
    expect(names(d)).toEqual(['Layer 1', 'Layer 2']);
    d.activeCel.image.pixels[0] = G;
    expect(duplicateLayer(d)).toBe(true);
    expect(names(d)).toEqual(['Layer 1', 'Layer 2', 'Layer 2 copy']);
    expect(d.activeCel.image.pixels[0]).toBe(G);
    expect(d.activeCel.image).not.toBe(getCel(d.sprite, d.sprite.layers[1]!.id, 0)!.image);
    expect(renameLayer(d, d.activeLayerId, ' \u0007Hero‮ ')).toBe(true);
    expect(d.activeLayer.name).toBe('Hero');
    expect(deleteLayer(d)).toBe(true);
    expect(names(d)).toEqual(['Layer 1', 'Layer 2']);
    expect(d.history.undoCount).toBe(4);
    d.undo();
    d.undo();
    expect(names(d)).toEqual(['Layer 1', 'Layer 2', 'Layer 2 copy']);
    d.undo();
    d.undo();
    expect(names(d)).toEqual(['Layer 1']);
    d.redo();
    expect(names(d)).toEqual(['Layer 1', 'Layer 2']);
    // the last layer with pixels cannot be deleted
    deleteLayer(d);
    expect(deleteLayer(d)).toBe(false);
    expect(d.sprite.layers).toHaveLength(1);
  });

  it('properties and moves are undoable; groups move with their contents', () => {
    const { d, bottom, top } = twoLayers();
    setLayerProps(d, top.id, { opacity: 100, blendMode: 'multiply' });
    setLayerProps(d, top.id, { visible: false });
    expect(top).toMatchObject({ opacity: 100, blendMode: 'multiply', visible: false });
    d.undo();
    d.undo();
    expect(top).toMatchObject({ opacity: 255, blendMode: 'normal', visible: true });
    d.activeLayerId = top.id;
    groupActiveLayer(d);
    const g = d.activeLayer;
    expect(top.parentId).toBe(g.id);
    expect(layersValid(d.sprite.layers)).toBe(true);
    expect(moveLayer(d, g.id, null, null)).toBe(true);
    expect(names(d)).toEqual(['Layer 2', 'Group 1', 'Layer 1']);
    d.activeLayerId = bottom.id;
    stepLayer(d, -1);
    expect(names(d)).toEqual(['Layer 1', 'Layer 2', 'Group 1']);
    d.activeLayerId = top.id;
    stepLayer(d, -1); // out of the group, below it
    expect(top.parentId).toBe(null);
    expect(layersValid(d.sprite.layers)).toBe(true);
    for (let i = 0; i < 4; i++) d.undo();
    expect(names(d)).toEqual(['Layer 1', 'Layer 2']);
    expect(top.parentId).toBe(null);
  });

  it('merge down without a selection blends the layer into the one below and removes it', () => {
    const { d, bottom, top } = twoLayers();
    top.opacity = 128;
    const expected = [...compositeFrame(d.sprite, 0).pixels];
    expect(mergeDown(d)).toBe(true);
    expect(d.sprite.layers).toEqual([bottom]);
    expect(pixelsOf(d, bottom.id)).toEqual(expected);
    d.undo();
    expect(d.sprite.layers).toEqual([bottom, top]);
    expect(pixelsOf(d, bottom.id).every((p) => p === B)).toBe(true);
  });

  it('merge down with a selection changes nothing outside it', () => {
    const { d, bottom, top } = twoLayers();
    d.selection = rectSelection(4, 4, { x: 0, y: 0, w: 1, h: 4 });
    expect(mergeDown(d)).toBe(true);
    const low = pixelsOf(d, bottom.id);
    const up = pixelsOf(d, top.id);
    for (let i = 0; i < 16; i++) {
      const inside = i % 4 === 0;
      expect(low[i]).toBe(inside ? R : B);
      expect(up[i]).toBe(inside ? 0 : i % 4 === 1 ? R : 0);
    }
    expect(d.sprite.layers).toHaveLength(2);
  });

  it('layer via copy and new layer from selection touch only selected pixels', () => {
    const { d, top } = twoLayers();
    d.activeLayerId = top.id;
    d.selection = rectSelection(4, 4, { x: 1, y: 1, w: 2, h: 2 });
    const before = pixelsOf(d, top.id);
    expect(layerViaCopy(d)).toBe(true);
    const copy = d.activeLayer;
    expect(pixelsOf(d, top.id)).toEqual(before); // source untouched
    const c = pixelsOf(d, copy.id);
    for (let i = 0; i < 16; i++) {
      const x = i % 4;
      const y = i >> 2;
      const inside = x >= 1 && x <= 2 && y >= 1 && y <= 2;
      expect(c[i]).toBe(inside ? before[i] : 0);
    }
    d.activeLayerId = top.id;
    expect(layerViaCopy(d, false, true)).toBe(true);
    const cut = pixelsOf(d, top.id);
    for (let i = 0; i < 16; i++) {
      const x = i % 4;
      const y = i >> 2;
      const inside = x >= 1 && x <= 2 && y >= 1 && y <= 2;
      expect(cut[i]).toBe(inside ? 0 : before[i]); // outside the selection: unchanged
    }
    d.undo();
    expect(pixelsOf(d, top.id)).toEqual(before);
  });

  it('flatten keeps the visible result, drops hidden layers, keeps references', () => {
    const { d, top } = twoLayers();
    top.blendMode = 'difference';
    addLayer(d);
    d.activeCel.image.pixels.fill(G);
    d.activeLayer.visible = false;
    const img = createImage(1, 1);
    addReferenceLayer(d, img, 'Photo');
    const expected = [...compositeFrame(d.sprite, 0).pixels];
    expect(flattenLayers(d)).toBe(true);
    expect(names(d)).toEqual(['Flattened', 'Photo']);
    expect(pixelsOf(d, d.sprite.layers[0]!.id)).toEqual(expected);
    d.undo();
    expect(d.sprite.layers).toHaveLength(4);
  });

  it('flatten with a selection flattens only the selected pixels and keeps every layer', () => {
    const { d, top } = twoLayers();
    const bottom = d.sprite.layers[0]!;
    const n = d.sprite.layers.length;
    const visible = [...compositeFrame(d.sprite, 0).pixels];
    const before = { b: pixelsOf(d, bottom.id), t: pixelsOf(d, top.id) };
    d.selection = rectSelection(4, 4, { x: 1, y: 1, w: 2, h: 2 });
    expect(flattenLayers(d)).toBe(true);
    expect(d.sprite.layers).toHaveLength(n);
    const b = pixelsOf(d, bottom.id);
    const t = pixelsOf(d, top.id);
    for (let i = 0; i < 16; i++) {
      const inside = d.selection.mask![i] === 1;
      expect(b[i]).toBe(inside ? visible[i] : before.b[i]);
      expect(t[i]).toBe(inside ? 0 : before.t[i]);
    }
    d.undo();
    expect(pixelsOf(d, top.id)).toEqual(before.t);
  });

  it('convert to background makes the layer opaque and puts it at the bottom', () => {
    const { d, top } = twoLayers();
    d.activeLayerId = top.id;
    expect(convertToBackground(d, packRgba(10, 20, 30, 255))).toBe(true);
    expect(d.sprite.layers[0]).toBe(top);
    expect(top.type).toBe('background');
    const px = pixelsOf(d, top.id);
    expect(px[0]).toBe(R);
    expect(unpackRgba(px[3]!)).toEqual([10, 20, 30, 255]);
    expect(layersValid(d.sprite.layers)).toBe(true);
  });

  it('Indexed: new layers use the transparent index; one is added to the palette if missing', () => {
    const d = DocumentSession.create('t', 2, 1);
    d.sprite.colorMode = 'indexed';
    d.sprite.palettes = [createPalette('p', [R, G])];
    d.activeCel.image = { ...d.activeCel.image, indices: new Uint8Array([0, 1]) };
    d.activeCel.image.pixels.set([R, G]);
    expect(addLayer(d)).toBe(true);
    expect(d.palette.colors).toEqual([R, G, 0]);
    expect([...d.activeCel.image.indices!]).toEqual([2, 2]);
    expect([...d.activeCel.image.pixels]).toEqual([0, 0]);
    d.undo();
    expect(d.palette.colors).toEqual([R, G]);
  });

  it('reference layers fit the canvas, are never exported and survive flatten', () => {
    const d = DocumentSession.create('t', 8, 4);
    const img = createImage(4, 4);
    img.pixels.fill(R);
    addReferenceLayer(d, img, 'Ref');
    const ref = d.activeLayer.reference!;
    expect(ref.scale).toBe(1);
    expect(ref.x).toBe(2);
    expect(d.drawBlock).toBe('reference');
    expect(compositeFrame(d.sprite, 0).pixels.every((p) => p === 0)).toBe(true);
  });

  it('locked and hidden layers block drawing', () => {
    const { d, top } = twoLayers();
    expect(d.drawBlock).toBe(null);
    top.locked = true;
    expect(d.drawBlock).toBe('locked');
    top.locked = false;
    top.visible = false;
    expect(d.drawBlock).toBe('hidden');
  });
});
