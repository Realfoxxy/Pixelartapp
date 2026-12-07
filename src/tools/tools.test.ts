import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { rectSelection } from '../core/selection';
import { DocumentSession } from '../state/documentSession';
import { C, fromAscii, toAscii } from '../test/ascii';
import { computeFill } from './bucketTool';
import { createTools } from './index';
import { createOverlay, type Tool, type ToolContext, type ToolId, type ViewControl } from './tool';
import { defaultToolOptions, type ToolOptions } from './toolOptions';
import { mulberry32 } from '../core/spray';

const W = 16;
const BLACK = C['#'];
const blank = () => Array.from({ length: W }, () => '.'.repeat(W));

function doc(rows = blank()) {
  const s = DocumentSession.create('t', W, W);
  s.activeCel.image.pixels.set(fromAscii(rows).pixels);
  return s;
}

function ctx(s: DocumentSession, o: Partial<ToolOptions> = {}, extra: Partial<ToolContext> = {}) {
  return {
    session: s,
    color: BLACK,
    brushSize: 1,
    brushShape: 'square',
    options: { ...defaultToolOptions(), ...o },
    mask: s.selection.mask,
    random: mulberry32(7),
    ...extra,
  } satisfies ToolContext;
}

/** down at the first point, move through the rest, up. */
function drag(tool: Tool, c: ToolContext, ...pts: [number, number][]) {
  tool.down(c, pts[0]![0], pts[0]![1]);
  for (const [x, y] of pts.slice(1)) tool.move(x, y);
  tool.up();
}

const img = (s: DocumentSession) => toAscii(s.activeCel.image);
const pad = (rows: string[]) => [...rows.map((r) => r.padEnd(W, '.')), ...blank()].slice(0, W);

describe('Line tool', () => {
  it('draws a Bresenham line as one undo step with live preview', () => {
    const t = createTools().line;
    const s = doc();
    t.down(ctx(s), 0, 0);
    t.move(15, 15);
    expect(img(s)[15]![15]).toBe('#'); // preview = pixels
    t.move(5, 2);
    t.up();
    expect(img(s)).toEqual(pad(['##', '..##', '....##']));
    expect(s.history.undoCount).toBe(1);
    s.undo();
    expect(img(s)).toEqual(blank());
  });

  it('with batched moves redraws once per flush (and up flushes)', () => {
    const t = createTools().line;
    const s = doc();
    t.down(ctx(s, {}, { batchMoves: true }), 0, 0);
    t.move(3, 0);
    t.move(6, 0);
    expect(img(s)[0]).toBe('#'.padEnd(16, '.'));
    t.flush!();
    expect(img(s)[0]).toBe('#######'.padEnd(16, '.'));
    t.move(9, 0);
    t.up();
    expect(img(s)[0]).toBe('##########'.padEnd(16, '.'));
    expect(s.history.undoCount).toBe(1);
  });

  it('angle snap lands on 2:1 exactly', () => {
    const t = createTools().line;
    const s = doc();
    drag(t, ctx(s, { lineSnap: true }), [0, 0], [9, 4]);
    expect(img(s)).toEqual(pad(['##', '..##', '....##', '......##']));
  });
});

describe('Curve tool', () => {
  it('stays pending, handles bend it, commit makes one undo step', () => {
    const t = createTools().curve;
    const s = doc();
    const c = ctx(s, {}, { handleRadius: 1.5 });
    drag(t, c, [0, 8], [15, 8]);
    expect(t.pending!()).toBe(true);
    expect(s.pendingEdit).not.toBeNull();
    expect(img(s)[8]).toBe('#'.repeat(16));
    // Drag the first control point (at 5,8) up; the second (at 10,8) too.
    drag(t, c, [5, 8], [5, 0]);
    drag(t, c, [10, 8], [10, 0]);
    expect(img(s)[8]![7]).toBe('.');
    expect(img(s).some((r, y) => y < 6 && r.includes('#'))).toBe(true);
    expect(s.history.undoCount).toBe(0);
    t.commit!();
    expect(t.pending!()).toBe(false);
    expect(s.pendingEdit).toBeNull();
    expect(s.history.undoCount).toBe(1);
    s.undo();
    expect(img(s)).toEqual(blank());
  });

  it('undo while pending discards the curve; a cancelled handle drag keeps it', () => {
    const t = createTools().curve;
    const s = doc();
    const c = ctx(s, {}, { handleRadius: 1.5 });
    drag(t, c, [0, 0], [15, 0]);
    const before = img(s);
    t.down(c, 5, 0);
    t.move(5, 9);
    t.cancel();
    expect(img(s)).toEqual(before);
    expect(t.pending!()).toBe(true);
    s.undo();
    expect(img(s)).toEqual(blank());
    expect(t.pending!()).toBe(false);
    expect(s.history.undoCount).toBe(0);
  });
});

describe('Rectangle and Ellipse', () => {
  it('outline and filled rectangles, from corner and centre, square', () => {
    const t = createTools().rectangle;
    let s = doc();
    drag(t, ctx(s), [1, 1], [8, 3], [4, 3]);
    expect(img(s)).toEqual(pad(['', '.####', '.#..#', '.####']));
    s = doc();
    drag(t, ctx(s, { shapeFilled: true, shapeFromCenter: true }), [3, 3], [4, 4]);
    expect(img(s)).toEqual(pad(['', '', '..###', '..###', '..###']));
    s = doc();
    drag(t, ctx(s, { shapeSquare: true }), [0, 0], [3, 1]);
    expect(img(s)).toEqual(pad(['####', '#..#', '#..#', '####']));
    expect(s.history.undoCount).toBe(1);
  });

  it('ellipse outline and filled circle', () => {
    const t = createTools().ellipse;
    let s = doc();
    drag(t, ctx(s), [0, 0], [6, 6]);
    expect(img(s)).toEqual(
      pad(['..###', '.#...#', '#.....#', '#.....#', '#.....#', '.#...#', '..###']),
    );
    s = doc();
    drag(t, ctx(s, { shapeFilled: true, shapeSquare: true }), [0, 0], [6, 4]);
    expect(img(s)).toEqual(
      pad(['..###', '.#####', '#######', '#######', '#######', '.#####', '..###']),
    );
  });
});

describe('Contour and Polygon', () => {
  it('contour fills the freehand outline', () => {
    const t = createTools().contour;
    const s = doc();
    drag(t, ctx(s), [0, 0], [6, 0], [6, 4], [0, 4]);
    expect(img(s)).toEqual(pad(Array(5).fill('#######')));
    expect(s.history.undoCount).toBe(1);
  });

  it('polygon: taps add vertices, tapping the first vertex commits', () => {
    const t = createTools().polygon;
    const s = doc();
    const c = ctx(s, { shapeFilled: true }, { handleRadius: 1 });
    drag(t, c, [0, 0]);
    drag(t, c, [6, 0]);
    drag(t, c, [6, 6]);
    expect(t.pending!()).toBe(true);
    drag(t, c, [0, 0]);
    expect(t.pending!()).toBe(false);
    expect(img(s)).toEqual(
      pad(['#######', '.######', '..#####', '...####', '....###', '.....##', '......#']),
    );
    expect(s.history.undoCount).toBe(1);
  });

  it('polygon outline mode commits via commit()', () => {
    const t = createTools().polygon;
    const s = doc();
    const c = ctx(s, { shapeFilled: false });
    drag(t, c, [0, 0], [4, 0]);
    drag(t, c, [4, 4]);
    t.commit!();
    expect(img(s)).toEqual(pad(['#####', '.#..#', '..#.#', '...##', '....#']));
  });
});

describe('Paint bucket', () => {
  const ring = pad(['', '.######', '.#....#', '.#....#', '.######']);
  it('fills the enclosed area, 4/8-connected, global and with tolerance', () => {
    const t = createTools().bucket;
    let s = doc(ring);
    drag(t, ctx(s, {}, { color: C.r }), [3, 2]);
    expect(img(s)).toEqual(pad(['', '.######', '.#rrrr#', '.#rrrr#', '.######']));
    expect(s.history.undoCount).toBe(1);
    s = doc(ring);
    drag(t, ctx(s, { bucketContiguous: false }, { color: C.r }), [1, 1]);
    expect(img(s).join('').split('r').length - 1).toBe(16);
    const solid = () => doc(Array(W).fill('#'.repeat(W)));
    const shades = solid();
    shades.activeCel.image.pixels[1] = packRgba(5, 0, 0, 255);
    drag(t, ctx(shades, { bucketTolerance: 4 }, { color: C.g }), [0, 0]);
    expect(img(shades)[0]!.slice(0, 3)).toBe('g?g');
    expect(img(shades)[15]).toBe('g'.repeat(16));
    const shades2 = solid();
    shades2.activeCel.image.pixels[1] = packRgba(5, 0, 0, 255);
    drag(t, ctx(shades2, { bucketTolerance: 5 }, { color: C.b }), [0, 0]);
    expect(img(shades2)[0]!.slice(0, 3)).toBe('bbb');
  });

  it('sample all layers matches on the merged image', () => {
    const t = createTools().bucket;
    const s = doc(ring);
    drag(t, ctx(s, { bucketSampleAll: true }, { color: C.r }), [3, 2]);
    expect(img(s)[2]).toBe('.#rrrr#.........');
  });

  it('applies an async (worker) result unless the document changed', async () => {
    const t = createTools().bucket;
    const s = doc(ring);
    const run = (req: Parameters<typeof computeFill>[0]) => Promise.resolve(computeFill(req));
    drag(t, ctx(s, {}, { color: C.r, runFill: run }), [3, 2]);
    expect(img(s)[2]).toBe('.#....#.........');
    await Promise.resolve();
    await Promise.resolve();
    expect(img(s)[2]).toBe('.#rrrr#.........');
    // A stale result (document edited meanwhile) is dropped.
    drag(t, ctx(s, {}, { color: C.g, runFill: run }), [0, 0]);
    drag(createTools().pencil, ctx(s), [15, 15]);
    await Promise.resolve();
    await Promise.resolve();
    expect(img(s)[0]).toBe('.'.repeat(16));
  });
});

describe('Spray', () => {
  it('sprays inside the radius while held, one undo step', () => {
    const t = createTools().spray;
    const s = doc();
    t.down(ctx(s, { sprayRadius: 3, sprayDensity: 100 }), 8, 8);
    for (let i = 0; i < 30; i++) t.tick!(16);
    t.up();
    const px = s.activeCel.image.pixels;
    let n = 0;
    px.forEach((p, i) => {
      if (!p) return;
      n++;
      const x = i % W;
      const y = (i / W) | 0;
      expect((x - 8) ** 2 + (y - 8) ** 2).toBeLessThanOrEqual(9);
    });
    expect(n).toBeGreaterThan(15);
    expect(s.history.undoCount).toBe(1);
  });
});

describe('Eyedropper', () => {
  it('samples the current layer or the merged image', () => {
    const t = createTools().eyedropper;
    const s = doc(pad(['h']));
    const got: number[] = [];
    drag(t, ctx(s, { eyedropperSample: 'layer' }, { onPickColor: (c) => got.push(c) }), [0, 0]);
    drag(t, ctx(s, { eyedropperSample: 'merged' }, { onPickColor: (c) => got.push(c) }), [0, 0]);
    expect(got).toEqual([C.h, C.h]);
    expect(s.history.canUndo).toBe(false);
  });
});

describe('Hand and Zoom', () => {
  const fakeView = () => {
    const v = { zoom: 4, panX: 10, panY: 20 };
    const ctl: ViewControl = {
      dpr: 1,
      getView: () => v,
      setView: (z, x, y) => Object.assign(v, { zoom: z, panX: x, panY: y }),
      zoomAt: (z) => {
        v.zoom = z;
      },
    };
    return { v, ctl };
  };
  it('hand pans by the drag distance', () => {
    const t = createTools().hand;
    const { v, ctl } = fakeView();
    t.down(ctx(doc(), {}, { view: ctl }), 0, 0, 100, 100);
    t.move(0, 0, 130, 90);
    t.up();
    expect(v).toEqual({ zoom: 4, panX: 40, panY: 10 });
  });
  it('zoom: tap in, secondary out, drag up zooms in', () => {
    const t = createTools().zoom;
    const { v, ctl } = fakeView();
    t.down(ctx(doc(), {}, { view: ctl }), 0, 0, 50, 50);
    t.up();
    expect(v.zoom).toBeGreaterThan(4);
    const z = v.zoom;
    t.down(ctx(doc(), {}, { view: ctl, variant: 'secondary' }), 0, 0, 50, 50);
    t.up();
    expect(v.zoom).toBeLessThan(z);
    const z2 = v.zoom;
    t.down(ctx(doc(), {}, { view: ctl }), 0, 0, 50, 300);
    t.move(0, 0, 50, 100);
    t.up();
    expect(v.zoom).toBeGreaterThan(z2);
  });
});

describe('Select tool methods', () => {
  it('rectangle: drag selects (undoable), a tap deselects', () => {
    const t = createTools().selectRect;
    const s = doc();
    drag(t, ctx(s), [2, 3], [5, 4]);
    expect(s.selection.bounds).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    drag(t, ctx(s), [9, 9]);
    expect(s.selection.mask).toBeNull();
    s.undo();
    expect(s.selection.bounds).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    s.undo();
    expect(s.selection.mask).toBeNull();
  });

  it('modes combine with the selection, each one undo step; a tap in Add mode keeps it', () => {
    const tools = createTools();
    const s = doc();
    drag(tools.selectRect, ctx(s), [0, 0], [3, 3]);
    drag(tools.selectEllipse, ctx(s, { selectMode: 'add' }), [8, 8], [12, 12]);
    expect(s.selection.bounds).toEqual({ x: 0, y: 0, w: 13, h: 13 });
    drag(tools.selectRect, ctx(s, { selectMode: 'subtract' }), [0, 0], [15, 3]);
    expect(s.selection.bounds).toEqual({ x: 8, y: 8, w: 5, h: 5 });
    drag(tools.selectRect, ctx(s, { selectMode: 'intersect' }), [10, 0], [15, 15]);
    expect(s.selection.bounds).toEqual({ x: 10, y: 8, w: 3, h: 5 });
    drag(tools.selectRect, ctx(s, { selectMode: 'add' }), [1, 1]);
    expect(s.selection.mask).not.toBeNull();
    expect(s.history.undoCount).toBe(4);
  });

  it('lasso closes the freehand outline; preview shows the shape while dragging', () => {
    const t = createTools().selectLasso;
    const s = doc();
    t.down(ctx(s), 2, 2);
    t.move(10, 2);
    t.move(10, 10);
    const o = { ...createOverlay() };
    t.overlay!(o);
    expect(o.selPreview![10 * W + 10]).toBe(1);
    t.move(2, 10);
    t.up();
    expect(s.selection.bounds).toEqual({ x: 2, y: 2, w: 9, h: 9 });
    expect(s.selection.mask![6 * W + 6]).toBe(1);
  });

  it('polygon stays pending until closed on the first vertex or committed', () => {
    const t = createTools().selectPolygon;
    const s = doc();
    const c = ctx(s, {}, { handleRadius: 1 });
    for (const [x, y] of [
      [1, 1],
      [8, 1],
      [8, 8],
    ] as const)
      drag(t, c, [x, y]);
    expect(t.pending!()).toBe(true);
    expect(s.selection.mask).toBeNull();
    drag(t, c, [1, 2]); // near the first vertex: closes
    expect(t.pending!()).toBe(false);
    expect(s.selection.bounds).toEqual({ x: 1, y: 1, w: 8, h: 8 });
    expect(s.selection.mask![8 * W + 1]).toBe(0);
    expect(s.history.undoCount).toBe(1);
    drag(t, c, [0, 0]);
    drag(t, c, [4, 0]);
    s.undo(); // undo while pending discards the polygon
    expect(t.pending!()).toBe(false);
    expect(s.selection.bounds.w).toBe(8);
  });

  it('magic wand and select by color (exact and tolerance, layer / merged / frames)', () => {
    const tools = createTools();
    const s = doc(pad(['rr.r', 'r...']));
    drag(tools.selectWand, ctx(s), [0, 0]);
    expect(s.selection.bounds).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    drag(tools.selectColor, ctx(s, { selectContiguous: false }), [0, 0]);
    expect(s.selection.bounds).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    // All frames: the same color in another frame of the layer joins the selection.
    s.layerEdit('f', () => {
      s.sprite.frames.push({ duration: 100 });
      const img2 = fromAscii(blank());
      img2.pixels[15 * W + 15] = C.r;
      s.sprite.cels.set(`${s.activeLayerId}:1`, {
        layerId: s.activeLayerId,
        frame: 1,
        x: 0,
        y: 0,
        image: img2,
      });
    });
    drag(tools.selectColor, ctx(s, { selectSample: 'frames' }), [0, 0]);
    expect(s.selection.bounds).toEqual({ x: 0, y: 0, w: 16, h: 16 });
    // Async runner: the result applies when it arrives.
  });

  it('applies a worker result only if nothing changed meanwhile', async () => {
    const t = createTools().selectWand;
    const s = doc(pad(['rr']));
    let resolve!: (m: Uint8Array | null) => void;
    const runSelectMask = () => new Promise<Uint8Array | null>((r) => (resolve = r));
    drag(t, ctx(s, {}, { runSelectMask }), [0, 0]);
    const m = new Uint8Array(W * W);
    m[0] = 1;
    resolve(m);
    await Promise.resolve();
    await Promise.resolve();
    expect(s.selection.bounds).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    drag(t, ctx(s, {}, { runSelectMask }), [0, 0]);
    s.setSelection(rectSelection(W, W, { x: 5, y: 5, w: 1, h: 1 }));
    resolve(m);
    await Promise.resolve();
    await Promise.resolve();
    expect(s.selection.bounds).toEqual({ x: 5, y: 5, w: 1, h: 1 });
  });
});

describe('ink modes through tools', () => {
  it('alpha compositing blends once per stroke, lock alpha skips transparent pixels', () => {
    const half = packRgba(0, 0, 255, 128);
    const t = createTools().pencil;
    let s = doc(pad(['rrrr']));
    // Back-and-forth over the same pixels: still blended once.
    drag(t, ctx(s, { ink: 'alpha' }, { color: half }), [0, 0], [5, 0], [0, 0]);
    const px = s.activeCel.image.pixels;
    expect(px[0]).toBe(packRgba(127, 0, 128, 255));
    expect(px[5]).toBe(half);
    s = doc(pad(['rr..']));
    drag(t, ctx(s, { ink: 'lockAlpha' }, { color: C.b }), [0, 0], [3, 0]);
    expect(img(s)[0]!.slice(0, 4)).toBe('bb..');
  });

  it('shading steps each pixel once along the ramp (secondary steps back)', () => {
    const ramp = [C['#'], C.r, C.w];
    const rect = createTools().rectangle;
    const s = doc(pad(['#r#r', 'w#.r']));
    drag(rect, ctx(s, { ink: 'shading', shadeRamp: ramp, shapeFilled: true }), [0, 0], [3, 1]);
    expect(img(s).slice(0, 2)).toEqual([pad(['rwrw'])[0], pad(['wr.w'])[0]]);
    drag(
      rect,
      ctx(s, { ink: 'shading', shadeRamp: ramp, shapeFilled: true }, { variant: 'secondary' }),
      [0, 0],
      [3, 0],
    );
    expect(img(s)[0]!.slice(0, 4)).toBe('#r#r');
  });
});

describe('pixel-perfect', () => {
  it('removes L-corners from 1 px pencil strokes while drawing (on by default)', () => {
    const t = createTools().pencil;
    const s = doc();
    drag(t, ctx(s), [0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]);
    expect(img(s).slice(0, 3)).toEqual(pad(['#', '.#', '..##']).slice(0, 3));
    const off = doc();
    drag(t, ctx(off, { pixelPerfect: false }), [0, 0], [1, 0], [1, 1], [2, 1]);
    expect(img(off).slice(0, 2)).toEqual(pad(['##', '.##']).slice(0, 2));
  });

  it('is off for larger brushes and for tools not selected', () => {
    const t = createTools().pencil;
    const s = doc();
    const o = { pixelPerfectTools: { pencil: false, eraser: true, line: true, curve: true } };
    drag(t, ctx(s, o), [0, 0], [1, 0], [1, 1]);
    expect(img(s)[0]!.slice(0, 2)).toBe('##');
  });

  it('staircase strength evens out the steps when the stroke ends', () => {
    const t = createTools().pencil;
    const s = doc();
    const pts: [number, number][] = [];
    let x = 0;
    for (const [y, run] of [3, 2, 4, 3].entries()) for (let i = 0; i < run; i++) pts.push([x++, y]);
    drag(t, ctx(s, { pixelPerfectStrength: 'staircase' }), ...pts);
    expect(img(s).slice(0, 4)).toEqual(
      pad(['###', '...###', '......###', '.........###']).slice(0, 4),
    );
    expect(s.history.undoCount).toBe(1);
  });

  it('removes L-corners from curves', () => {
    const t = createTools().curve;
    const s = doc();
    drag(t, ctx(s), [0, 15], [15, 0]);
    t.commit!();
    const g = img(s);
    for (let y = 0; y < W - 1; y++) {
      for (let x = 0; x < W - 1; x++) {
        const quad = [g[y]![x], g[y]![x + 1], g[y + 1]![x], g[y + 1]![x + 1]].join('');
        expect(quad.split('#').length - 1, `${x},${y}`).toBeLessThan(3);
      }
    }
  });
});

describe('every pixel tool is clipped to a rectangular selection', () => {
  const sel = { x: 4, y: 4, w: 8, h: 8 };
  const inside = (i: number) => {
    const x = i % W;
    const y = (i / W) | 0;
    return x >= sel.x && y >= sel.y && x < sel.x + sel.w && y < sel.y + sel.h;
  };
  const cases: [ToolId, Partial<ToolOptions>, (t: Tool, c: ToolContext) => void][] = [
    ['pencil', {}, (t, c) => drag(t, c, [0, 0], [15, 15], [0, 15], [15, 0])],
    ['eraser', {}, (t, c) => drag(t, c, [0, 0], [15, 15], [0, 15], [15, 0])],
    ['line', {}, (t, c) => drag(t, c, [0, 2], [15, 13])],
    ['curve', {}, (t, c) => (drag(t, c, [0, 0], [15, 15]), t.commit!())],
    ['rectangle', { shapeFilled: true }, (t, c) => drag(t, c, [0, 0], [15, 15])],
    ['rectangle', {}, (t, c) => drag(t, c, [3, 3], [12, 12])],
    ['ellipse', { shapeFilled: true }, (t, c) => drag(t, c, [0, 0], [15, 15])],
    ['contour', {}, (t, c) => drag(t, c, [0, 0], [15, 0], [15, 15], [0, 15])],
    [
      'polygon',
      { shapeFilled: true },
      (t, c) => (drag(t, c, [0, 0], [15, 0]), drag(t, c, [8, 15]), t.commit!()),
    ],
    ['bucket', {}, (t, c) => drag(t, c, [5, 5])],
    ['bucket', { bucketContiguous: false }, (t, c) => drag(t, c, [6, 6])],
    [
      'spray',
      { sprayRadius: 12, sprayDensity: 100 },
      (t, c) => {
        t.down(c, 8, 8);
        for (let i = 0; i < 60; i++) t.tick!(16);
        t.up();
      },
    ],
    ['pencil', { ink: 'alpha' }, (t, c) => drag(t, c, [0, 8], [15, 8])],
    ['pencil', { ink: 'lockAlpha' }, (t, c) => drag(t, c, [0, 8], [15, 8])],
  ];
  it.each(cases)('%s %j', (id, o, run) => {
    const tools = createTools();
    const s = doc(Array(W).fill('g'.repeat(W)));
    s.setSelection(rectSelection(W, W, sel));
    const before = s.activeCel.image.pixels.slice();
    run(tools[id], ctx(s, { ...o, brushAngle: 0 }, { brushSize: 3, color: C.h }));
    const px = s.activeCel.image.pixels;
    let changedInside = 0;
    for (let i = 0; i < W * W; i++) {
      if (!inside(i)) expect(px[i], `pixel ${i % W},${(i / W) | 0}`).toBe(before[i]);
      else if (px[i] !== before[i]) changedInside++;
    }
    expect(changedInside).toBeGreaterThan(0);
    expect(s.history.undoCount).toBe(2); // selection + the tool's ONE step
    s.undo();
    expect([...px]).toEqual([...before]);
  });
});
