import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { createImage } from '../core/image';
import { rectSelection } from '../core/selection';
import { getCel } from '../core/sprite';
import { createBrushTool } from '../tools/brushTool';
import { sampleColor } from '../tools/eyedropperTool';
import { adjustActiveCel, CelPreview, remapSprite } from './colorOps';
import { DocumentSession } from './documentSession';
import { addLayer, addReferenceLayer } from './layerOps';
import { duplicateFrames, linkCels, setActiveFrame } from './timelineOps';

const RED = packRgba(200, 10, 10, 255);
const BLUE = packRgba(10, 10, 200, 255);

function threeLayers() {
  const d = DocumentSession.create('t', 2, 2);
  d.activeCel.image.pixels.fill(RED);
  const a = d.activeLayer;
  addLayer(d);
  d.activeCel.image.pixels.fill(BLUE);
  const b = d.activeLayer;
  addLayer(d);
  d.activeCel.image.pixels.fill(RED);
  const c = d.activeLayer;
  d.history.clear();
  return { d, a, b, c };
}
const px = (d: DocumentSession, id: string) => [...getCel(d.sprite, id, 0)!.image.pixels];

describe('color operations: layer scope', () => {
  it('current layer: other layers stay untouched', () => {
    const { d, a, b, c } = threeLayers();
    const before = [px(d, a.id), px(d, b.id)];
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'cel');
    expect([px(d, a.id), px(d, b.id)]).toEqual(before);
    expect(px(d, c.id)[0]).not.toBe(RED);
  });

  it('all layers: one undo step; locked layers and pixels outside the selection unchanged', () => {
    const { d, a, b, c } = threeLayers();
    b.locked = true;
    d.selection = rectSelection(2, 2, { x: 0, y: 0, w: 1, h: 1 });
    const lockedBefore = px(d, b.id);
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'frameLayers');
    expect(px(d, b.id)).toEqual(lockedBefore);
    for (const l of [a, c]) {
      const p = px(d, l.id);
      expect(p[0]).not.toBe(RED);
      expect(p.slice(1)).toEqual([RED, RED, RED]);
    }
    expect(d.history.undoCount).toBe(1);
    d.undo();
    expect(px(d, a.id)[0]).toBe(RED);
    expect(px(d, c.id)[0]).toBe(RED);
  });

  it('a locked current layer gives an empty preview', () => {
    const { d, c } = threeLayers();
    c.locked = true;
    expect(new CelPreview(d, 'x', 'cel').layerCount).toBe(0);
  });

  it('remap with scope current layer changes only that layer', async () => {
    const { d, a, c } = threeLayers();
    const before = px(d, a.id);
    expect(await remapSprite(d, 'none', undefined, 'cel')).toBe(true);
    expect(px(d, a.id)).toEqual(before);
    expect(px(d, c.id)[0]).not.toBe(RED);
  });
});

describe('eyedropper and eraser with layers', () => {
  it('samples the current layer, the merged image, or merged + reference', () => {
    const d = DocumentSession.create('t', 2, 1);
    d.activeCel.image.pixels.fill(RED);
    const img = createImage(1, 1);
    img.pixels[0] = BLUE;
    addReferenceLayer(d, img, 'Ref'); // fitted: scale 1
    const ref = d.activeLayer;
    ref.reference!.x = 1;
    ref.reference!.y = 0;
    // Move the reference above the drawing so it shows in the merged result.
    d.sprite.layers = [d.sprite.layers[1]!, ref];
    expect(sampleColor(d, 1, 0, 'merged')).toBe(RED);
    expect(sampleColor(d, 1, 0, 'reference')).toBe(BLUE);
    expect(sampleColor(d, 1, 0, 'layer')).toBe(BLUE); // the reference image itself
    expect(sampleColor(d, 0, 0, 'layer')).toBe(0);
  });

  it('the eraser paints the background color on a background layer', () => {
    const d = DocumentSession.create('t', 2, 1);
    d.activeLayer.type = 'background';
    d.activeCel.image.pixels.fill(RED);
    const eraser = createBrushTool('eraser');
    const ctx = {
      session: d,
      color: 0,
      brushSize: 1,
      brushShape: 'square' as const,
      mask: null,
      backgroundColor: packRgba(1, 2, 3, 0),
    };
    eraser.down(ctx, 0, 0);
    eraser.up();
    expect(d.activeCel.image.pixels[0]).toBe(packRgba(1, 2, 3, 255));
  });

  it('four scopes over frames: cel, all frames of a layer, all layers of a frame, everything', () => {
    const { d, a, b, c } = threeLayers();
    duplicateFrames(d); // frame 1 copies frame 0 (every layer)
    duplicateFrames(d); // frame 2
    setActiveFrame(d, 1);
    const at = (id: string, f: number) => getCel(d.sprite, id, f)!.image.pixels[0];
    const changed = () =>
      [a, b, c].map((l) => [0, 1, 2].map((f) => at(l.id, f) !== (l === b ? BLUE : RED)));
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'cel');
    expect(changed()).toEqual([
      [false, false, false],
      [false, false, false],
      [false, true, false],
    ]);
    d.undo();
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'layerFrames');
    expect(changed()[2]).toEqual([true, true, true]);
    expect(changed()[0]).toEqual([false, false, false]);
    d.undo();
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'frameLayers');
    expect(changed().map((r) => r[1])).toEqual([true, true, true]);
    expect(changed().map((r) => r[0])).toEqual([false, false, false]);
    d.undo();
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'all');
    expect(changed().flat().every(Boolean)).toBe(true);
    expect(d.history.undoCount).toBeGreaterThan(0);
    d.undo();
    expect(changed().flat().some(Boolean)).toBe(false);
  });

  it('an adjustment over all frames changes nothing outside the selection (kept across frames)', () => {
    const { d, a, b, c } = threeLayers();
    duplicateFrames(d);
    duplicateFrames(d);
    d.setSelection(rectSelection(2, 2, { x: 1, y: 1, w: 1, h: 1 }));
    setActiveFrame(d, 2); // the selection stays when switching frames
    expect(d.selection.mask).not.toBeNull();
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'all');
    for (const l of [a, b, c]) {
      for (let f = 0; f < 3; f++) {
        const p = [...getCel(d.sprite, l.id, f)!.image.pixels];
        const orig = l === b ? BLUE : RED;
        expect(p.slice(0, 3)).toEqual([orig, orig, orig]); // outside: untouched
        expect(p[3]).not.toBe(orig); // inside: inverted
      }
    }
  });

  it('a linked image is changed once (it shows on every linked frame)', () => {
    const { d, c } = threeLayers();
    duplicateFrames(d, true);
    d.frameSelection = { from: 0, to: 1 };
    linkCels(d);
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'layerFrames');
    const once = getCel(d.sprite, c.id, 0)!.image.pixels[0];
    expect(once).toBe(getCel(d.sprite, c.id, 1)!.image.pixels[0]);
    adjustActiveCel(d, 'Invert', { kind: 'invert' }, 'cel');
    expect(getCel(d.sprite, c.id, 0)!.image.pixels[0]).toBe(RED); // inverted twice in total
  });
});
