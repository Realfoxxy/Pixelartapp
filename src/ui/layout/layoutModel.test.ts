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
import { PANEL_IDS, PANELS, ZONE_IDS } from './registry';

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
  it('landscape: tools left, color + layers right; portrait: tools left, the rest bottom', () => {
    const l = defaultLayout('landscape');
    expect(l.zones.left.panels).toEqual(['tools']);
    expect(l.zones.right.panels).toEqual(['color', 'layers']);
    expect(l.zones.bottom.panels).toEqual(['toolOptions']);
    const p = defaultLayout('portrait');
    expect(p.zones.bottom.panels).toEqual(['toolOptions', 'color', 'layers']);
    expect(p.zones.bottom.size).toBe(PANELS.color.defaultH);
  });
  it('canvas minimum is half of the shorter screen side', () => {
    expect(minCanvasSize(1280, 800)).toBe(400);
    expect(minCanvasSize(360, 640)).toBe(180);
  });
});

describe('layout reducer', () => {
  it('docks a panel in another zone (move) and makes it the active tab', () => {
    const l = run(defaultLayout('landscape'), { type: 'dock', id: 'color', zone: 'left' });
    expect(l.zones.left.panels).toEqual(['tools', 'color']);
    expect(l.zones.left.active).toBe('color');
    expect(l.zones.right.panels).toEqual(['layers']);
    // The left zone grows to fit the wider panel.
    expect(l.zones.left.size).toBeGreaterThanOrEqual(PANELS.color.minW);
    expectEachPanelOnce(l);
  });

  it('docks into another zone and inserts at an index', () => {
    const l = run(
      defaultLayout('landscape'),
      { type: 'dock', id: 'tools', zone: 'bottom' },
      { type: 'dock', id: 'color', zone: 'bottom', index: 0 },
    );
    expect(l.zones.bottom.panels).toEqual(['color', 'toolOptions', 'tools']);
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
    expect(l.zones.right.panels).toEqual(['layers']);
    expect(l.floating).toEqual([{ id: 'color', x: 0, y: 100, w: 240, h: 300 }]);
    l = run(l, { type: 'float', id: 'color', x: 1280 - 240 - 5, y: 700 - 300 - 3 });
    expect(l.floating[0]).toMatchObject({ x: 1040, y: 400 });
    l = run(l, { type: 'dock', id: 'color', zone: 'right' });
    expect(l.floating).toEqual([]);
    expectEachPanelOnce(l);
  });

  it('clamps zone resizes to panel limits and the canvas minimum', () => {
    let l = run(defaultLayout('landscape'), { type: 'resizeZone', zone: 'right', size: 10 });
    expect(l.zones.right.size).toBe(PANELS.color.minW);
    l = run(l, { type: 'resizeZone', zone: 'right', size: 5000 });
    expect(l.zones.right.size).toBe(PANELS.color.maxW);
    l = run(l, { type: 'resizeZone', zone: 'right', size: Number.NaN });
    expect(l.zones.right.size).toBe(PANELS.color.maxW);
    // A narrow screen: the canvas keeps its minimum before the panel maximum is reached.
    const narrow = { ...ctx, workspace: { w: 800, h: 1180 }, minCanvas: 400 };
    const n = layoutReducer(
      defaultLayout('landscape'),
      { type: 'resizeZone', zone: 'right', size: 420 },
      narrow,
    );
    expect(n.zones.right.size).toBe(800 - 400 - PANELS.tools.defaultW);
    // Double-tap: back to the default size.
    l = run(l, { type: 'resetZoneSize', zone: 'right' });
    expect(l.zones.right.size).toBe(PANELS.color.defaultW);
  });

  it('collapses and expands a panel, and resets', () => {
    let l = run(defaultLayout('landscape'), { type: 'collapse', id: 'color', collapsed: true });
    expect(l.collapsed).toEqual(['color']);
    expect(run(l, { type: 'collapse', id: 'color', collapsed: true })).toBe(l);
    l = run(l, { type: 'collapse', id: 'color', collapsed: false });
    expect(l.collapsed).toEqual([]);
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
    expect(l.zones.left.panels).toEqual(['tools']);
    expect(l.zones.left.active).toBe('tools');
    expect(l.floating).toEqual([]);
    expect(l.zones.right.panels).toEqual(['color', 'layers']); // layers re-added (missing)
    expect(l.collapsed).toEqual(['color']);
    expectEachPanelOnce(l);
  });

  it('clamps sizes and positions, and caps list lengths', () => {
    const huge = Array.from({ length: 100_000 }, () => ({ id: 'color', x: 1e300, y: -1e300 }));
    const l = sanitizeLayout(
      {
        zones: {
          left: { size: 1e9, panels: ['tools'] },
          right: { size: -5, panels: Array(100_000).fill('tools') },
          bottom: { size: Infinity, panels: [] },
        },
        floating: huge,
        collapsed: Array(100_000).fill('tools'),
      },
      'landscape',
    );
    expect(l.zones.left.size).toBe(PANELS.tools.maxW);
    expect(l.zones.right.panels).toEqual(['layers']); // only the re-added missing panel
    expect(l.floating.length).toBeLessThanOrEqual(MAX_FLOATING);
    expect(l.floating[0]!.x).toBe(100_000);
    expect(l.collapsed).toEqual(['tools']);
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
    expect(r.zones.left.size).toBe(PANELS.tools.defaultW);
    expect(r.zones.right.size).toBe(240);
    expect(r.autoCollapsed).toEqual([]);
  });

  it('shrinks zones to their minimum first, then auto-collapses the lowest priority', () => {
    const l = run(defaultLayout('landscape'), { type: 'resizeZone', zone: 'right', size: 400 });
    // 700 wide, canvas min 300: tools + 400 does not fit; color shrinks only as far as needed.
    let r = resolveLayout(l, { w: 700, h: 600 }, 300);
    expect(r.zones.right.size).toBe(700 - PANELS.tools.defaultW - 300);
    expect(r.autoCollapsed).toEqual([]);
    // 500 wide, canvas min 300: color (priority 50) and layers (60) collapse to icons, tools
    // (100) stays.
    r = resolveLayout(l, { w: 500, h: 600 }, 300);
    expect(r.autoCollapsed).toEqual(['color', 'layers']);
    expect(r.zones.right.size).toBe(STRIP);
    expect(r.zones.right.collapsed).toEqual(['color', 'layers']);
    expect(r.zones.left.expanded).toEqual(['tools']);
    expect(500 - r.zones.left.size - r.zones.right.size).toBeGreaterThanOrEqual(300);
    // The saved layout is unchanged: the panel comes back when space returns.
    expect(l.collapsed).toEqual([]);
  });

  it('auto-collapses the bottom zone in a short portrait screen; panels stay reachable', () => {
    // 400 high: color shrinks to its minimum height (160) and stays open.
    expect(
      resolveLayout(defaultLayout('portrait'), { w: 360, h: 400 }, 180).zones.bottom.size,
    ).toBe(220);
    // 300 high: color's minimum does not leave 180 for the canvas, so it collapses; the
    // smaller, more important tool options stay open.
    const r = resolveLayout(defaultLayout('portrait'), { w: 360, h: 300 }, 180);
    expect(r.autoCollapsed).toEqual(['color', 'layers']);
    expect(r.zones.bottom.expanded).toEqual(['toolOptions']);
    expect(r.zones.bottom.size).toBe(300 - 180);
    // 250 high: both collapse to icons.
    const r2 = resolveLayout(defaultLayout('portrait'), { w: 360, h: 250 }, 180);
    expect(r2.zones.bottom.size).toBe(STRIP);
    expect(300 - r.zones.bottom.size).toBeGreaterThanOrEqual(180);
    for (const id of PANEL_IDS) {
      const inZone = ZONE_IDS.some(
        (z) => r.zones[z].expanded.includes(id) || r.zones[z].collapsed.includes(id),
      );
      expect(inZone).toBe(true);
    }
  });

  it('shows panels as tabs when they do not fit next to each other', () => {
    const l = run(defaultLayout('landscape'), { type: 'dock', id: 'color', zone: 'left' });
    expect(resolveLayout(l, { w: 1280, h: 1200 }, 400).zones.left.tabs).toBe(false);
    const r = resolveLayout(l, { w: 1280, h: 300 }, 400);
    expect(r.zones.left.tabs).toBe(true);
    expect(r.zones.left.active).toBe('color');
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
