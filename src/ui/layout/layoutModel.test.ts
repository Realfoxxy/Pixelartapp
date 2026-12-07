import { describe, expect, it } from 'vitest';
import {
  clampFloat,
  clampToWorkspace,
  defaultLayout,
  layoutReducer,
  MAX_FLOATING,
  minCanvasSize,
  resolveLayout,
  sanitizeLayout,
  SNAP,
  STRIP,
  STRIP_DEFAULT,
  STRIP_ICON_MAX,
  STRIP_ICON_MIN,
  STRIP_LABEL_MIN,
  STRIP_MAX,
  STRIP_MIN,
  clampStripWidth,
  sanitizeStripWidth,
  stripMetrics,
  type Layout,
  type LayoutAction,
  type LayoutContext,
} from './layoutModel';
import { PANEL_IDS, PANELS, TOP_BAR, ZONE_IDS } from './registry';

const ctx: LayoutContext = {
  orientation: 'landscape',
  workspace: { w: 1280, h: 700 },
  minCanvas: minCanvasSize(1280, 800),
};
const run = (layout: Layout, ...actions: LayoutAction[]) =>
  actions.reduce((l, a) => layoutReducer(l, a, ctx), layout);

/** Every registered panel appears exactly once (docked or floating). */
function expectEachPanelOnce(l: Layout) {
  const all = [...ZONE_IDS.flatMap((z) => l.zones[z].panels), ...l.floating.map((f) => f.id)];
  expect(all.sort()).toEqual([...PANEL_IDS].sort());
}

describe('default layouts', () => {
  it('landscape: palette + color left, tools right, options on top, layers bottom', () => {
    const l = defaultLayout('landscape');
    expect(l.zones.left.panels).toEqual(['palette', 'color']);
    expect(l.zones.left.size).toBe(288);
    expect(l.zones.right.panels).toEqual(['tools']);
    expect(l.zones.right.size).toBe(56);
    expect(l.zones.top.panels).toEqual(['toolOptions']);
    expect(l.zones.top.size).toBe(TOP_BAR);
    expect(l.zones.bottom.panels).toEqual(['layers', 'preview']);
    expect(l.zones.bottom.size).toBe(240); // 30 % of the (default) 800 px screen
    expect(defaultLayout('landscape', 1600).zones.bottom.size).toBe(480);
    expect(l.collapsed).toEqual(['preview']);
  });
  it('portrait: tools right, palette | layers at the bottom, color collapsed to its icon', () => {
    const p = defaultLayout('portrait', 1280);
    expect(p.zones.right.panels).toEqual(['tools']);
    expect(p.zones.top.panels).toEqual(['toolOptions']);
    expect(p.zones.bottom.panels).toEqual(['palette', 'color', 'layers', 'preview']);
    expect(p.zones.bottom.size).toBe(448); // 35 % of 1280
    expect(p.zones.bottom.active).toBe('palette');
    expect(p.collapsed).toEqual(['color', 'preview']);
  });
  it('only bar panels dock in the top zone (a fixed one-row bar)', () => {
    const l = defaultLayout('landscape');
    expect(run(l, { type: 'dock', id: 'layers', zone: 'top' })).toBe(l);
    const t = run(l, { type: 'dock', id: 'tools', zone: 'top' });
    expect(t.zones.top.panels).toEqual(['toolOptions', 'tools']);
    expect(run(t, { type: 'resizeZone', zone: 'top', size: 300 }).zones.top.size).toBe(TOP_BAR);
    expect(
      sanitizeLayout(
        { zones: { top: { size: 400, panels: ['layers', 'toolOptions'] } } },
        'landscape',
      ).zones.top,
    ).toMatchObject({ panels: ['toolOptions'], size: TOP_BAR });
  });
  it('canvas minimum is half of the shorter screen side', () => {
    expect(minCanvasSize(1280, 800)).toBe(400);
    expect(minCanvasSize(360, 640)).toBe(180);
  });
});

describe('layout reducer', () => {
  it('docks a panel in another zone (move) and makes it the active tab', () => {
    const l = run(defaultLayout('landscape'), { type: 'dock', id: 'layers', zone: 'right' });
    expect(l.zones.right.panels).toEqual(['tools', 'layers']);
    expect(l.zones.right.active).toBe('layers');
    expect(l.zones.bottom.panels).toEqual(['preview']);
    // The right zone grows to fit the wider panel.
    expect(l.zones.right.size).toBeGreaterThanOrEqual(PANELS.layers.minW);
    expectEachPanelOnce(l);
  });

  it('docks into another zone and inserts at an index', () => {
    const l = run(
      defaultLayout('landscape'),
      { type: 'dock', id: 'palette', zone: 'bottom' },
      { type: 'dock', id: 'color', zone: 'bottom', index: 0 },
    );
    expect(l.zones.bottom.panels).toEqual(['color', 'layers', 'preview', 'palette']);
    expect(l.zones.left.panels).toEqual([]);
    expectEachPanelOnce(l);
  });

  it('floats a panel, snaps it to an edge and docks it back', () => {
    let l = run(defaultLayout('landscape'), {
      type: 'float',
      id: 'color',
      x: SNAP - 4,
      y: 100,
      w: 240,
      h: 300,
    });
    expect(l.zones.left.panels).toEqual(['palette']);
    expect(l.floating).toEqual([{ id: 'color', x: 0, y: 100, w: 240, h: 300 }]);
    l = run(l, { type: 'float', id: 'color', x: 1280 - 240 - 5, y: 700 - 300 - 3 });
    expect(l.floating[0]).toMatchObject({ x: 1040, y: 400 });
    l = run(l, { type: 'dock', id: 'color', zone: 'left' });
    expect(l.floating).toEqual([]);
    expectEachPanelOnce(l);
  });

  it('clamps zone resizes to panel limits and the canvas minimum', () => {
    let l = run(defaultLayout('landscape'), { type: 'resizeZone', zone: 'left', size: 10 });
    expect(l.zones.left.size).toBe(PANELS.color.minW);
    l = run(l, { type: 'resizeZone', zone: 'left', size: 5000 });
    expect(l.zones.left.size).toBe(PANELS.color.maxW);
    l = run(l, { type: 'resizeZone', zone: 'left', size: Number.NaN });
    expect(l.zones.left.size).toBe(PANELS.color.maxW);
    // A narrow screen: the canvas keeps its minimum before the panel maximum is reached.
    const narrow = { ...ctx, workspace: { w: 800, h: 1180 }, minCanvas: 400 };
    const n = layoutReducer(
      defaultLayout('landscape'),
      { type: 'resizeZone', zone: 'left', size: 420 },
      narrow,
    );
    expect(n.zones.left.size).toBe(800 - 400 - PANELS.tools.defaultW);
    // Double-tap: back to the default size.
    l = run(l, { type: 'resetZoneSize', zone: 'left' });
    expect(l.zones.left.size).toBe(PANELS.palette.defaultW);
    // The bottom zone keeps room for the top bar and the canvas.
    const b = run(defaultLayout('landscape'), { type: 'resizeZone', zone: 'bottom', size: 5000 });
    expect(b.zones.bottom.size).toBe(700 - ctx.minCanvas - TOP_BAR);
  });

  it('collapses and expands a panel, and resets', () => {
    let l = run(defaultLayout('landscape'), { type: 'collapse', id: 'color', collapsed: true });
    expect(l.collapsed).toEqual(['preview', 'color']);
    expect(run(l, { type: 'collapse', id: 'color', collapsed: true })).toBe(l);
    l = run(l, { type: 'collapse', id: 'color', collapsed: false });
    expect(l.collapsed).toEqual(['preview']);
    l = run(l, { type: 'dock', id: 'color', zone: 'bottom' }, { type: 'reset' });
    expect(l).toEqual(defaultLayout('landscape'));
  });

  it('sets the whole collapsed list (collapse/expand all), known ids only', () => {
    const base = run(defaultLayout('landscape'), {
      type: 'collapse',
      id: 'color',
      collapsed: true,
    });
    const all = run(base, { type: 'setCollapsed', ids: PANEL_IDS });
    expect([...all.collapsed].sort()).toEqual([...PANEL_IDS].sort());
    expect(run(all, { type: 'setCollapsed', ids: [...PANEL_IDS].reverse() })).toBe(all);
    const back = run(all, { type: 'setCollapsed', ids: ['color'] });
    expect(back.collapsed).toEqual(['color']);
    expect(back.zones).toEqual(base.zones);
  });

  it('resizes a floating panel within its limits and the workspace', () => {
    const l = run(
      defaultLayout('landscape'),
      { type: 'float', id: 'color', x: 1000, y: 0, w: 240, h: 300 },
      { type: 'resizeFloat', id: 'color', w: 5000, h: 5000 },
    );
    const f = l.floating[0]!;
    expect(f.w).toBe(PANELS.color.maxW);
    expect(f.h).toBeLessThanOrEqual(700);
    expect(f.x + f.w).toBeLessThanOrEqual(1280);
  });
});

describe('off-screen floating panels', () => {
  it('are pulled back fully on screen after rotation or window resize', () => {
    const l = run(defaultLayout('landscape'), {
      type: 'float',
      id: 'color',
      x: 1000,
      y: 400,
      w: 260,
      h: 300,
    });
    const small = { w: 600, h: 500 };
    const c = clampToWorkspace(l, small).floating[0]!;
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.y).toBeGreaterThanOrEqual(0);
    expect(c.x + c.w).toBeLessThanOrEqual(600);
    expect(c.y + c.h).toBeLessThanOrEqual(500);
    expect(resolveLayout(l, small, 250).floating[0]).toEqual(c);
    // Bigger than the screen: shrunk to it.
    const tiny = clampFloat({ id: 'color', x: -500, y: -500, w: 400, h: 900 }, { w: 300, h: 200 });
    expect(tiny).toEqual({ id: 'color', x: 0, y: 0, w: 300, h: 200 });
  });
});

describe('sanitizeLayout (untrusted input)', () => {
  it('falls back to the default on non-objects', () => {
    for (const raw of [null, undefined, 1, 'x', [], {}, { zones: 3 }, { zones: [] }]) {
      expect(sanitizeLayout(raw, 'landscape')).toEqual(defaultLayout('landscape'));
    }
  });

  it('drops unknown, duplicate and non-string ids; re-adds missing panels', () => {
    const l = sanitizeLayout(
      {
        zones: {
          left: { size: 60, panels: ['tools', 'tools', 'evil', 42, { id: 'color' }], active: 'x' },
          right: { size: 'wide', panels: 'color' },
          bottom: null,
        },
        floating: [{ id: 'tools', x: 0, y: 0, w: 60, h: 100 }, { id: '__proto__' }],
        collapsed: ['color', 'color', 'nope', 7],
      },
      'landscape',
    );
    // tools kept; palette and color re-added (missing) to their default zone.
    expect(l.zones.left.panels).toEqual(['tools', 'palette', 'color']);
    expect(l.floating).toEqual([]);
    expect(l.zones.right.panels).toEqual([]);
    expect(l.zones.top.panels).toEqual(['toolOptions']);
    expect(l.zones.bottom.panels).toEqual(['layers', 'preview']);
    expect(l.collapsed).toEqual(['color', 'preview']);
    expectEachPanelOnce(l);
  });

  it('clamps sizes and positions, and caps list lengths', () => {
    const huge = Array.from({ length: 100_000 }, () => ({ id: 'color', x: 1e300, y: -1e300 }));
    const l = sanitizeLayout(
      {
        zones: {
          left: { size: 1e9, panels: ['tools'] },
          right: { size: -5, panels: Array(100_000).fill('tools') },
          bottom: { size: Infinity, panels: ['palette', 'layers'] },
          top: { size: -1e9, panels: ['toolOptions'] },
        },
        floating: huge,
        collapsed: Array(100_000).fill('tools'),
      },
      'landscape',
    );
    expect(l.zones.left.size).toBe(PANELS.tools.maxW);
    expect(l.zones.right.panels).toEqual([]);
    expect(l.zones.top.size).toBe(TOP_BAR);
    expect(Number.isFinite(l.zones.bottom.size)).toBe(true);
    expect(l.floating.length).toBeLessThanOrEqual(MAX_FLOATING);
    expect(l.floating[0]!.x).toBe(100_000);
    expect(l.collapsed).toEqual(['tools', 'preview']);
    expectEachPanelOnce(l);
    // Pulled fully on screen when resolved.
    const f = resolveLayout(l, { w: 1280, h: 700 }, 400).floating[0]!;
    expect(f.x + f.w).toBeLessThanOrEqual(1280);
    expect(f.y).toBeGreaterThanOrEqual(0);
  });
});

describe('resolveLayout (space runs out)', () => {
  it('keeps the saved sizes when everything fits', () => {
    const r = resolveLayout(defaultLayout('landscape'), { w: 1280, h: 700 }, 400);
    expect(r.zones.left.size).toBe(PANELS.palette.defaultW);
    expect(r.zones.right.size).toBe(PANELS.tools.defaultW);
    expect(r.zones.bottom.size).toBe(240);
    expect(r.zones.top.size).toBe(TOP_BAR);
    expect(r.autoCollapsed).toEqual([]);
  });

  it('shrinks zones to their minimum first, then auto-collapses the lowest priority', () => {
    const l = run(defaultLayout('landscape'), { type: 'resizeZone', zone: 'left', size: 400 });
    // 700 wide, canvas min 300: tools + 400 does not fit; the left dock shrinks only as needed.
    let r = resolveLayout(l, { w: 700, h: 600 }, 300);
    expect(r.zones.left.size).toBe(700 - PANELS.tools.defaultW - 300);
    expect(r.autoCollapsed).toEqual([]);
    // 500 wide, canvas min 300: color (priority 50) and palette (70) collapse to icons, tools
    // (100) stays.
    r = resolveLayout(l, { w: 500, h: 600 }, 300);
    expect(r.autoCollapsed).toEqual(['color', 'palette']);
    expect(r.zones.left.size).toBe(STRIP);
    expect(r.zones.left.collapsed).toEqual(['palette', 'color']);
    expect(r.zones.right.expanded).toEqual(['tools']);
    expect(500 - r.zones.left.size - r.zones.right.size).toBeGreaterThanOrEqual(300);
    // The saved layout is unchanged: the panel comes back when space returns.
    expect(l.collapsed).toEqual(['preview']);
  });

  it('auto-collapses the bottom zone in a short portrait screen; panels stay reachable', () => {
    const p = defaultLayout('portrait');
    // 400 high, canvas min 180: palette + layers need 196 but only 168 is left: layers (60)
    // collapses, the palette shrinks to fit.
    let r = resolveLayout(p, { w: 360, h: 400 }, 180);
    expect(r.autoCollapsed).toEqual(['layers']);
    expect(r.zones.bottom.size).toBe(400 - TOP_BAR - 180);
    // 300 high: the palette collapses too; the tool options bar stays.
    r = resolveLayout(p, { w: 360, h: 300 }, 180);
    expect(r.autoCollapsed).toEqual(expect.arrayContaining(['layers', 'palette']));
    expect(r.zones.bottom.expanded).toEqual([]);
    expect(r.zones.bottom.size).toBe(STRIP);
    expect(r.zones.top.expanded).toEqual(['toolOptions']);
    for (const id of PANEL_IDS) {
      const inZone = ZONE_IDS.some(
        (z) => r.zones[z].expanded.includes(id) || r.zones[z].collapsed.includes(id),
      );
      expect(inZone).toBe(true);
    }
  });

  it('shows panels as tabs when they do not fit next to each other', () => {
    const l = run(defaultLayout('landscape'), { type: 'dock', id: 'layers', zone: 'left' });
    expect(resolveLayout(l, { w: 1280, h: 1200 }, 400).zones.left.tabs).toBe(false);
    const r = resolveLayout(l, { w: 1280, h: 300 }, 400);
    expect(r.zones.left.tabs).toBe(true);
    expect(r.zones.left.active).toBe('layers');
  });
});

describe('side strip width', () => {
  it('clamps to the range; NaN and Infinity give the default', () => {
    expect(clampStripWidth(10)).toBe(STRIP_MIN);
    expect(clampStripWidth(9999)).toBe(STRIP_MAX);
    expect(clampStripWidth(80.6)).toBe(81);
    expect(clampStripWidth(Number.NaN)).toBe(STRIP_DEFAULT);
    expect(clampStripWidth(Number.POSITIVE_INFINITY)).toBe(STRIP_DEFAULT);
    expect(STRIP_MIN).toBeGreaterThanOrEqual(44 + 8); // one touch target + padding
  });

  it('maps width to icon size: small when narrow, large with labels at the widest', () => {
    const narrow = stripMetrics(STRIP_MIN);
    const wide = stripMetrics(STRIP_MAX);
    expect(narrow).toEqual({ button: 44, icon: STRIP_ICON_MIN, label: false });
    expect(wide).toEqual({ button: STRIP_MAX - 8, icon: STRIP_ICON_MAX, label: true });
    let prev = 0;
    for (let w = STRIP_MIN; w <= STRIP_MAX; w++) {
      const m = stripMetrics(w);
      expect(m.icon).toBeGreaterThanOrEqual(prev); // monotonic
      expect(m.button).toBeGreaterThanOrEqual(44); // touch target kept
      expect(m.icon).toBeLessThanOrEqual(m.button);
      expect(m.label).toBe(w >= STRIP_LABEL_MIN);
      prev = m.icon;
    }
    expect(stripMetrics(-50)).toEqual(narrow);
    expect(stripMetrics(Number.NaN)).toEqual(stripMetrics(STRIP_DEFAULT));
  });

  it('untrusted stored values: numbers are clamped, anything else is the default', () => {
    expect(sanitizeStripWidth(90)).toBe(90);
    expect(sanitizeStripWidth(5)).toBe(STRIP_MIN);
    expect(sanitizeStripWidth(1e9)).toBe(STRIP_MAX);
    for (const bad of [undefined, null, '90', [], {}, Number.NaN, true]) {
      expect(sanitizeStripWidth(bad)).toBe(STRIP_DEFAULT);
    }
    expect(sanitizeLayout({ zones: {}, stripWidth: 'wide' }, 'landscape').stripWidth).toBe(
      STRIP_DEFAULT,
    );
    expect(sanitizeLayout({ zones: {}, stripWidth: 300 }, 'landscape').stripWidth).toBe(STRIP_MAX);
    expect(defaultLayout('portrait').stripWidth).toBe(STRIP_DEFAULT);
  });

  it('resize and double-tap reset are layout actions; reset layout restores the default', () => {
    let l = run(defaultLayout('landscape'), { type: 'resizeStrip', size: 100 });
    expect(l.stripWidth).toBe(100);
    expect(run(l, { type: 'resizeStrip', size: Number.NaN })).toBe(l);
    expect(run(l, { type: 'resizeStrip', size: 500 }).stripWidth).toBe(STRIP_MAX);
    l = run(l, { type: 'resetStrip' });
    expect(l.stripWidth).toBe(STRIP_DEFAULT);
    expect(run(l, { type: 'resetStrip' })).toBe(l);
    l = run(l, { type: 'resizeStrip', size: 90 }, { type: 'reset' });
    expect(l.stripWidth).toBe(STRIP_DEFAULT);
  });

  it('a fully collapsed side zone takes the strip width and shrinks for the canvas', () => {
    const l = run(
      defaultLayout('landscape'),
      { type: 'setCollapsed', ids: PANEL_IDS },
      { type: 'resizeStrip', size: 110 },
    );
    const r = resolveLayout(l, { w: 1280, h: 700 }, 400);
    expect(r.zones.left.size).toBe(110);
    expect(r.zones.right.size).toBe(110);
    expect(r.zones.bottom.size).toBe(STRIP); // the bottom strip keeps its height
    // Narrow screen: strips give way down to STRIP_MIN so the canvas keeps its minimum.
    const n = resolveLayout(l, { w: 520, h: 700 }, 400);
    expect(n.zones.left.size + n.zones.right.size).toBeLessThanOrEqual(120);
    expect(n.zones.left.size).toBeGreaterThanOrEqual(STRIP_MIN);
  });
});
