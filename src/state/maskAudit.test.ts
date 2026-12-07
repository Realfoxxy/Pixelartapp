import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { polygonMask } from '../core/selectionOps';
import { selectionFromMask } from '../core/selection';
import { getCel } from '../core/sprite';
import { insertFrame } from '../core/timeline';
import { mulberry32 } from '../core/spray';
import { createTools } from '../tools/index';
import type { ToolContext, ToolId } from '../tools/tool';
import { defaultToolOptions, type ToolOptions } from '../tools/toolOptions';
import { copySelection, clipboardData, pasteClip } from './clipboard';
import { adjustActiveCel, remapSprite } from './colorOps';
import { DocumentSession } from './documentSession';
import { clearSelection } from './editOps';
import { applyFloating, liftSelection, refreshPreview } from './floating';
import { addLayer, flattenLayers, mergeDown } from './layerOps';
import {
  flipFloating,
  patchAffine,
  setBend,
  setTransformMode,
  translateFloating,
} from './transformOps';

/**
 * SELECTION MASK RULE audit: with a (lasso) selection, every pixel operation from phases 2–6
 * leaves every pixel outside the selection untouched, in every cel it may change.
 */
const W = 24;
const RED = packRgba(220, 40, 40, 255);

/** A busy picture, so every operation has something to change everywhere. */
function busy(seed: number): Uint32Array {
  const rnd = mulberry32(seed);
  const px = new Uint32Array(W * W);
  for (let i = 0; i < px.length; i++) {
    px[i] =
      i % 5 === 0 ? 0 : packRgba((rnd() * 256) | 0, (rnd() * 256) | 0, (rnd() * 256) | 0, 255);
  }
  return px;
}

/** Two layers, two frames, a lasso (hexagon) selection. */
function setup() {
  const d = DocumentSession.create('audit', W, W);
  d.activeCel.image.pixels.set(busy(1));
  insertFrame(d.sprite, 1, { copyOf: 0 });
  getCel(d.sprite, d.activeLayerId, 1)!.image = { ...getCel(d.sprite, d.activeLayerId, 1)!.image };
  addLayer(d);
  const top = getCel(d.sprite, d.activeLayerId, 0) ?? d.ensureActiveCel();
  top.image.pixels.set(busy(2));
  const xs = [6, 14, 18, 14, 6, 3];
  const ys = [3, 3, 11, 19, 19, 11];
  const mask = polygonMask(W, W, xs, ys, 6);
  d.setSelection(selectionFromMask(mask, W, W));
  return d;
}

/** Cel images by (layer order, frame): stable across separate setups (layer ids differ). */
function cels(d: DocumentSession): Uint32Array[] {
  const out: Uint32Array[] = [];
  for (const l of d.sprite.layers) {
    for (let f = 0; f < d.sprite.frames.length; f++) {
      const c = getCel(d.sprite, l.id, f);
      if (c) out.push(c.image.pixels);
    }
  }
  return out;
}

/** Every cel's pixels outside the selection, as a fingerprint. */
function outside(d: DocumentSession): string {
  const m = d.selection.mask!;
  const parts: string[] = [];
  for (const [key, cel] of [...d.sprite.cels.entries()].sort()) {
    let h = 0;
    const px = cel.image.pixels;
    for (let i = 0; i < px.length; i++) if (!m[i]) h = Math.imul(h ^ px[i]!, 16777619);
    parts.push(`${key.split(':')[1]}:${h >>> 0}`);
  }
  return parts.join(',');
}

function ctx(d: DocumentSession, o: Partial<ToolOptions> = {}): ToolContext {
  return {
    session: d,
    color: RED,
    brushSize: 3,
    brushShape: 'square',
    options: { ...defaultToolOptions(), ...o },
    mask: d.selection.mask,
    random: mulberry32(3),
    handleRadius: 1,
  };
}

const TOOL_STROKES: [ToolId, Partial<ToolOptions>, number[][]][] = [
  [
    'pencil',
    {},
    [
      [0, 0],
      [23, 23],
      [0, 23],
    ],
  ],
  [
    'eraser',
    {},
    [
      [0, 12],
      [23, 12],
    ],
  ],
  [
    'line',
    {},
    [
      [0, 0],
      [23, 20],
    ],
  ],
  [
    'curve',
    {},
    [
      [0, 10],
      [23, 10],
    ],
  ],
  [
    'rectangle',
    { shapeFilled: true },
    [
      [0, 0],
      [23, 23],
    ],
  ],
  [
    'ellipse',
    { shapeFilled: true },
    [
      [0, 0],
      [23, 23],
    ],
  ],
  [
    'contour',
    {},
    [
      [0, 0],
      [23, 0],
      [23, 23],
      [0, 23],
    ],
  ],
  [
    'spray',
    { sprayRadius: 12, sprayDensity: 100 },
    [
      [12, 12],
      [0, 0],
      [23, 23],
    ],
  ],
];

describe('SELECTION MASK RULE audit (nothing outside the selection changes)', () => {
  for (const [id, o, pts] of TOOL_STROKES) {
    it(`tool: ${id}`, () => {
      const d = setup();
      const before = outside(d);
      const t = createTools()[id];
      const c = ctx(d, o);
      t.down(c, pts[0]![0]!, pts[0]![1]!);
      for (const p of pts.slice(1)) {
        t.move(p[0]!, p[1]!);
        t.tick?.(100);
      }
      t.up();
      if (t.pending?.()) t.commit?.();
      expect(outside(d)).toBe(before);
    });
  }

  it('tool: polygon (filled) and bucket (contiguous + global)', () => {
    const d = setup();
    const before = outside(d);
    const tools = createTools();
    const c = ctx(d, { shapeFilled: true });
    for (const [x, y] of [
      [0, 0],
      [23, 0],
      [12, 23],
    ]) {
      tools.polygon.down(c, x!, y!);
      tools.polygon.up();
    }
    tools.polygon.commit!();
    for (const contiguous of [true, false]) {
      const b = ctx(d, { bucketContiguous: contiguous, bucketTolerance: 255 });
      tools.bucket.down(b, 10, 10);
      tools.bucket.up();
    }
    expect(outside(d)).toBe(before);
  });

  const adjustments: [string, Parameters<typeof adjustActiveCel>[2]][] = [
    ['invert', { kind: 'invert' }],
    ['replace color', { kind: 'replace', from: 0, to: RED, tolerance: 255 }],
    ['hue/saturation', { kind: 'hsl', hue: 90, saturation: 50, lightness: 20 }],
    ['brightness/contrast', { kind: 'brightnessContrast', brightness: 40, contrast: 40 }],
    [
      'curve',
      {
        kind: 'curve',
        channel: 'rgb',
        points: [
          [0, 255],
          [255, 0],
        ],
      },
    ],
  ];
  for (const [name, adj] of adjustments) {
    it(`adjustment: ${name} (every scope)`, () => {
      for (const scope of ['cel', 'layerFrames', 'frameLayers', 'all'] as const) {
        const d = setup();
        const before = outside(d);
        adjustActiveCel(d, name, adj, scope);
        expect(outside(d)).toBe(before);
      }
    });
  }

  it('palette remap', async () => {
    const d = setup();
    const before = outside(d);
    expect(await remapSprite(d, 'none')).toBe(true);
    expect(outside(d)).toBe(before);
  });

  it('merge down and flatten', () => {
    const d = setup();
    const before = outside(d);
    expect(mergeDown(d)).toBe(true);
    expect(outside(d)).toBe(before);
    const e = setup();
    const before2 = outside(e);
    expect(flattenLayers(e)).toBe(true);
    expect(outside(e)).toBe(before2);
    // Inside, the flattened layer shows the visible image; the upper layer is cleared there.
    expect(e.sprite.layers.length).toBe(2);
  });

  it('clear and cut (every scope)', () => {
    for (const scope of ['cel', 'layerFrames', 'frameLayers', 'all'] as const) {
      const d = setup();
      const before = outside(d);
      expect(clearSelection(d, scope, RED)).toBe(true);
      expect(outside(d)).toBe(before);
    }
  });

  it('flip, transform, warp, bend and paste write only inside the moved selection', () => {
    const ops: ((fl: NonNullable<ReturnType<typeof liftSelection>>) => void)[] = [
      (fl) => flipFloating(fl, 'h'),
      (fl) => flipFloating(fl, 'v'),
      (fl) => patchAffine(fl, { angle: 30 }),
      (fl) => patchAffine(fl, { skewX: 20, sx: 0.5 }),
      (fl) => setTransformMode(fl, 'perspective'),
      (fl) => {
        setTransformMode(fl, 'warp');
        if (fl.params.kind === 'mesh') fl.params.pts[4] = { x: 14, y: 14 };
      },
      (fl) => {
        setTransformMode(fl, 'bend');
        setBend(fl, 60);
      },
      (fl) => translateFloating(fl, 2, -1),
    ];
    for (const op of ops) {
      for (const scope of ['cel', 'all'] as const) {
        const d = setup();
        const fl = liftSelection(d, { scope, label: 'T', holeColor: 0 })!;
        d.setFloating(fl);
        op(fl);
        refreshPreview(d);
        const oldMask = d.selection.mask!.slice();
        applyFloating(d);
        // Pixels outside both the old and the new selection never change.
        const newMask = d.selection.mask ?? new Uint8Array(W * W);
        const union = oldMask.map((v, i) => v | newMask[i]!);
        const orig = cels(setup());
        cels(d).forEach((px, k) => {
          for (let i = 0; i < union.length; i++) if (!union[i]) expect(px[i]).toBe(orig[k]![i]);
        });
      }
    }
  });

  it('paste writes only inside the pasted selection', () => {
    const d = setup();
    copySelection(d);
    const e = setup();
    pasteClip(e, clipboardData()!);
    applyFloating(e);
    const m = e.selection.mask!;
    const orig = cels(setup());
    cels(e).forEach((px, k) => {
      for (let i = 0; i < m.length; i++) if (!m[i]) expect(px[i]).toBe(orig[k]![i]);
    });
  });

  it('the selection stays when switching frames and layers', () => {
    const d = setup();
    const b = { ...d.selection.bounds };
    d.activeFrame = 1;
    d.activeLayerId = d.sprite.layers[0]!.id;
    expect(d.selection.bounds).toEqual(b);
  });
});
