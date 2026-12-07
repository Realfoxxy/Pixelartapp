import { describe, expect, it } from 'vitest';
import { blendModeCode, blendPixel, type BlendMode } from './blend';
import { packRgba, unpackRgba } from './color';
import {
  compositeFrame,
  compositePlan,
  compositeRegion,
  referenceOverlays,
  viewPixel,
} from './composite';
import { createImage } from './image';
import { layersValid, moveLayerTo, panelRows } from './layers';
import { celKey, createLayer, createSprite, type Layer, type Sprite } from './sprite';

function addLayer(s: Sprite, l: Partial<Layer> & { name: string }, px?: number[]): Layer {
  const layer: Layer = { ...createLayer(l.name), ...l };
  s.layers.push(layer);
  if (px) {
    const image = createImage(s.width, s.height);
    image.pixels.set(px);
    s.cels.set(celKey(layer.id, 0), { layerId: layer.id, frame: 0, x: 0, y: 0, image });
  }
  return layer;
}

const red = packRgba(255, 0, 0, 255);
const blue = packRgba(0, 0, 255, 255);
const halfGreen = packRgba(0, 255, 0, 128);

describe('compositeFrame', () => {
  it('copies a single full-opacity layer verbatim (RGB of transparent pixels kept)', () => {
    const s = createSprite(2, 1);
    const base = s.cels.values().next().value!.image;
    base.pixels[0] = packRgba(1, 2, 3, 0);
    base.pixels[1] = packRgba(4, 5, 6, 7);
    expect([...compositeFrame(s, 0).pixels]).toEqual([...base.pixels]);
  });

  it('applies blend mode and opacity per layer, skips hidden layers', () => {
    const s = createSprite(2, 1);
    s.cels
      .values()
      .next()
      .value!.image.pixels.set([packRgba(200, 100, 50, 255), red]);
    const top = addLayer(s, { name: 'top', blendMode: 'multiply' }, [
      packRgba(128, 128, 128, 255),
      0,
    ]);
    const out = compositeFrame(s, 0).pixels;
    expect(unpackRgba(out[0]!)).toEqual([100, 50, 25, 255]);
    expect(out[1]).toBe(red);
    top.visible = false;
    expect(unpackRgba(compositeFrame(s, 0).pixels[0]!)).toEqual([200, 100, 50, 255]);
    top.visible = true;
    top.opacity = 0;
    expect(unpackRgba(compositeFrame(s, 0).pixels[0]!)).toEqual([200, 100, 50, 255]);
  });

  it('matches blendPixel for every mode (one layer over an opaque one)', () => {
    const modes: BlendMode[] = ['screen', 'overlay', 'hue', 'divide', 'softLight'];
    for (const mode of modes) {
      const s = createSprite(1, 1);
      s.cels.values().next().value!.image.pixels[0] = packRgba(90, 160, 30, 255);
      addLayer(s, { name: 'x', blendMode: mode, opacity: 200 }, [packRgba(220, 40, 120, 180)]);
      const d = new Uint8Array([90, 160, 30, 255]);
      blendPixel(d, 0, 220, 40, 120, 180, 200, blendModeCode(mode));
      expect(unpackRgba(compositeFrame(s, 0).pixels[0]!)).toEqual([...d]);
    }
  });

  it('composites a group in isolation, then blends it with the group opacity and mode', () => {
    const s = createSprite(1, 1);
    s.cels.values().next().value!.image.pixels[0] = blue;
    const g = createLayer('g', 'group');
    g.opacity = 128;
    // children first (below the group in the array)
    const a = addLayer(s, { name: 'a', parentId: g.id }, [red]);
    addLayer(s, { name: 'b', parentId: g.id, blendMode: 'difference' }, [red]);
    s.layers.push(g);
    expect(layersValid(s.layers)).toBe(true);
    // Inside the group: red, then red difference red = black (blended against red, not blue).
    const d = new Uint8Array([0, 0, 255, 255]);
    blendPixel(d, 0, 0, 0, 0, 255, 128, 0);
    expect(unpackRgba(compositeFrame(s, 0).pixels[0]!)).toEqual([...d]);
    // A hidden group hides its children.
    g.visible = false;
    expect(compositeFrame(s, 0).pixels[0]).toBe(blue);
    g.visible = true;
    a.visible = false;
    const plan = compositePlan(s, 0);
    expect(plan[1]!.kind).toBe('group');
  });

  it('reference layers never take part in the composite; the view draws them under or over it', () => {
    const s = createSprite(4, 1);
    const ref = createLayer('ref', 'reference');
    const img = createImage(2, 1);
    img.pixels.set([red, blue]);
    ref.reference = { image: img, x: 0, y: 0, scale: 2, smooth: true };
    s.layers.unshift(ref); // below everything: drawn under the image
    expect([...compositeFrame(s, 0).pixels]).toEqual([0, 0, 0, 0]);
    expect([0, 1, 2, 3].map((x) => viewPixel(s, 0, x, 0))).toEqual([red, red, blue, blue]);
    expect(referenceOverlays(s).map((o) => o.below)).toEqual([true]);
  });

  it('a reference layer in the middle never changes how the other layers blend', () => {
    const s = createSprite(2, 1);
    s.cels
      .values()
      .next()
      .value!.image.pixels.set([packRgba(200, 100, 50, 255), 0]);
    addLayer(s, { name: 'top', blendMode: 'multiply' }, [packRgba(128, 128, 128, 255), 0]);
    const exported = [...compositeFrame(s, 0).pixels];
    const ref = createLayer('ref', 'reference');
    const img = createImage(1, 1);
    img.pixels[0] = packRgba(0, 255, 0, 128);
    ref.reference = { image: img, x: 0, y: 0, scale: 2, smooth: false };
    s.layers.splice(1, 0, ref); // between the two layers
    expect([...compositeFrame(s, 0).pixels]).toEqual(exported);
    expect(referenceOverlays(s).map((o) => o.below)).toEqual([false]);
    // On screen it is drawn over the exact composite (opaque pixel: composite blended under it).
    expect(viewPixel(s, 0, 0, 0)).not.toBe(exported[0]);
    expect(viewPixel(s, 0, 1, 0)).toBe(packRgba(0, 255, 0, 128));
  });

  it('semi-transparent layers over transparent keep straight alpha (no premultiply)', () => {
    const s = createSprite(1, 1);
    s.layers[0]!.opacity = 255;
    s.cels.values().next().value!.image.pixels[0] = 0;
    addLayer(s, { name: 't' }, [halfGreen]);
    expect(compositeRegion(s, 0, { x: 0, y: 0, w: 1, h: 1 }).pixels[0]).toBe(halfGreen);
  });

  it('background layers are always opaque normal', () => {
    const s = createSprite(1, 1);
    s.layers[0]!.type = 'background';
    s.layers[0]!.opacity = 10;
    s.layers[0]!.blendMode = 'multiply';
    s.cels.values().next().value!.image.pixels[0] = blue;
    expect(compositeFrame(s, 0).pixels[0]).toBe(blue);
  });
});

describe('layer tree', () => {
  function tree() {
    const s = createSprite(1, 1);
    const bottom = s.layers[0]!;
    const g = createLayer('g', 'group');
    const c1 = { ...createLayer('c1'), parentId: g.id };
    const c2 = { ...createLayer('c2'), parentId: g.id };
    const top = createLayer('top');
    s.layers.push(c1, c2, g, top);
    return { s, bottom, g, c1, c2, top };
  }

  it('lists panel rows top first with depth, hiding collapsed children', () => {
    const { s, g } = tree();
    expect(panelRows(s.layers).map((r) => `${r.layer.name}:${r.depth}`)).toEqual([
      'top:0',
      'g:0',
      'c2:1',
      'c1:1',
      'Layer 1:0',
    ]);
    g.collapsed = true;
    expect(panelRows(s.layers).map((r) => r.layer.name)).toEqual(['top', 'g', 'Layer 1']);
  });

  it('moves layers and whole groups, rejects invalid moves', () => {
    const { s, bottom, g, c1, top } = tree();
    // top into the group, above c1
    const a = moveLayerTo(s.layers, top.id, g.id, c1.id)!;
    expect(a.map((l) => l.name)).toEqual(['Layer 1', 'c1', 'top', 'c2', 'g']);
    expect(top.parentId).toBe(null); // caller applies the parent
    // group (with children) to the bottom
    const b = moveLayerTo(s.layers, g.id, null, null)!;
    expect(b.map((l) => l.name)).toEqual(['c1', 'c2', 'g', 'Layer 1', 'top']);
    // group into itself / its child: refused
    expect(moveLayerTo(s.layers, g.id, g.id, null)).toBeNull();
    bottom.type = 'background';
    // nothing goes below the background, and the background never moves
    expect(moveLayerTo(s.layers, top.id, null, null)!.map((l) => l.name)[0]).toBe('Layer 1');
    expect(moveLayerTo(s.layers, bottom.id, null, top.id)).toBeNull();
    const ref = createLayer('r', 'reference');
    s.layers.push(ref);
    expect(moveLayerTo(s.layers, ref.id, g.id, null)).toBeNull();
  });

  it('validates the structure', () => {
    const { s, g, c1 } = tree();
    expect(layersValid(s.layers)).toBe(true);
    const [l0, l1, l2, l3, l4] = s.layers as [Layer, Layer, Layer, Layer, Layer];
    expect(layersValid([l0, l2, l1, l3, l4])).toBe(true); // children swapped
    expect(layersValid([l1, l0, l2, l3, l4])).toBe(false); // a non-member inside the group
    expect(layersValid([l0, l1, l2, l4, l3])).toBe(false); // group not above its children
    c1.parentId = 'missing';
    expect(layersValid(s.layers)).toBe(false);
    c1.parentId = g.id;
    s.layers[4]!.type = 'background';
    expect(layersValid(s.layers)).toBe(false);
  });
});
