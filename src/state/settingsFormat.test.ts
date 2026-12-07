import { defaultToolOptions } from '../tools/toolOptions';
import { defaultToolSettings, migrateSharedToolOptions } from '../tools/toolSettings';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultLayout, STRIP_DEFAULT, STRIP_MAX, STRIP_MIN } from '../ui/layout/layoutModel';
import {
  DEFAULT_SETTINGS,
  defaultSettings,
  parseSettings,
  serializeSettings,
  SETTINGS_SCHEMA_VERSION,
} from './settingsFormat';
import { createSettingsStore, LAYOUT_SAVE_DELAY_MS } from './settingsStore';

/** Frozen copy of a settings file written by 0.2.2 (schema 1). Never edit; add new fixtures. */
const V1_FILE =
  '{"version":1,"language":"tr","gridVisible":false,"holdToStraighten":false,"holdDelayMs":800}';

/** Frozen copy of a settings file written by 0.2.3 (schema 2). Never edit; add new fixtures. */
const V2_FILE =
  '{"version":2,"language":"en","gridVisible":true,"holdToStraighten":true,"holdDelayMs":500,' +
  '"layouts":{"landscape":{"zones":{"left":{"size":60,"panels":["tools","color"],"active":"color"},' +
  '"right":{"size":0,"panels":[],"active":null},"bottom":{"size":0,"panels":[],"active":null}},' +
  '"floating":[],"collapsed":["tools"]},"portrait":{"zones":{"left":{"size":60,"panels":["tools"],' +
  '"active":"tools"},"right":{"size":0,"panels":[],"active":null},"bottom":{"size":0,"panels":[],' +
  '"active":null}},"floating":[{"id":"color","x":10,"y":20,"w":240,"h":300}],"collapsed":[]}},' +
  '"sections":{"color.picker":false}}';

/** Frozen copy of a settings file written by 0.3.3 (schema 7). Never edit; add new fixtures. */
const V7_FILE =
  '{"version":7,"language":"en","gridVisible":true,"holdToStraighten":true,"holdDelayMs":500,' +
  '"sections":{"color.picker":false},"fileReminder":false,"toolOptions":{"ink":"shading",' +
  '"shadeRamp":[4278190080,4294967295]},"theme":"default"}';

describe('settings format', () => {
  it('opens a schema-7 file saved by 0.3.3 (7 -> 8: palette settings start at defaults)', () => {
    const { settings } = parseSettings(V7_FILE);
    expect(settings.sections).toEqual({
      'color.picker': false,
      'color.sliders': false,
    });
    expect(settings.tools.shared.shadeRamp).toEqual([4278190080, 4294967295]);
    expect(settings.tools.shared.shadeUsePalette).toBe(false);
    // 8 -> 9: the shared ink became every tool's own ink.
    expect(settings.tools.tools.pencil.ink).toBe('shading');
    expect(settings.tools.tools.bucket.ink).toBe('shading');
    expect(settings.theme).toBe('default');
    expect(settings.fileReminder).toBe(false);
    expect(settings.paletteFavorites).toEqual([]);
    expect(settings.recentColors).toEqual([]);
    expect(settings.swatchSize).toBe('normal');
  });

  it('palette settings are validated (hostile values dropped)', () => {
    const raw = JSON.stringify({
      version: 8,
      paletteFavorites: ['pico-8', '<img>', 5, 'pico-8'],
      recentColors: [1, 'x', 2.5, 4294967295],
      swatchSize: 'huge',
    });
    const { settings } = parseSettings(raw);
    expect(settings.paletteFavorites).toEqual(['pico-8']);
    expect(settings.recentColors).toEqual([1, 4294967295]);
    expect(settings.swatchSize).toBe('normal');
  });

  it('opens a schema-1 file saved by 0.2.2', () => {
    const { settings, writable } = parseSettings(V1_FILE);
    // Migration 1 -> 2: default layouts and sections are added, nothing else changes.
    expect(settings).toEqual({
      language: 'tr',
      gridVisible: false,
      holdToStraighten: false,
      holdDelayMs: 800,
      layouts: { landscape: defaultLayout('landscape'), portrait: defaultLayout('portrait') },
      sections: { 'color.picker': true, 'color.sliders': false },
      fileReminder: true,
      tools: defaultToolSettings(),
      theme: 'classic',
      paletteFavorites: [],
      recentColors: [],
      swatchSize: 'normal',
      layoutOffer: false,
    });
    expect(writable).toBe(true);
  });

  it('opens a schema-2 file saved by 0.2.3 (layouts per orientation, sections)', () => {
    const { settings, writable } = parseSettings(V2_FILE);
    expect(writable).toBe(true);
    expect(settings.sections['color.picker']).toBe(false);
    // A customized layout is kept (8 -> 9): the new Palette panel goes right before Color.
    expect(settings.layouts.landscape.zones.left.panels).toEqual(['tools', 'palette', 'color']);
    expect(settings.layoutOffer).toBe(true);
    // Left zone size is clamped to what its widest panel needs.
    expect(settings.layouts.landscape.zones.left.size).toBe(200);
    expect(settings.layouts.landscape.collapsed).toEqual(['tools', 'preview']);
    expect(settings.layouts.portrait.floating).toEqual([
      { id: 'color', x: 10, y: 20, w: 240, h: 300 },
    ]);
    // Migration 2 -> 3: the project-file reminder starts on.
    expect(settings.fileReminder).toBe(true);
    expect(JSON.parse(serializeSettings(settings))).toMatchObject({
      version: SETTINGS_SCHEMA_VERSION,
    });
  });

  it('schema 3 (0.2.4) keeps the project-file reminder choice', () => {
    const { settings } = parseSettings('{"version":3,"fileReminder":false}');
    expect(settings.fileReminder).toBe(false);
    expect(parseSettings('{"version":3,"fileReminder":"no"}').settings.fileReminder).toBe(true);
    expect(JSON.parse(serializeSettings(settings))).toMatchObject({
      version: SETTINGS_SCHEMA_VERSION,
      fileReminder: false,
    });
  });

  it('opens a schema-3 file saved by 0.2.6: tool options start at their defaults', () => {
    const { settings } = parseSettings('{"version":3,"gridVisible":false,"fileReminder":false}');
    expect(settings.gridVisible).toBe(false);
    expect(settings.fileReminder).toBe(false);
    expect(settings.tools).toEqual(defaultToolSettings());
  });

  it('opens a schema-4 file saved by 0.3.0: side strips start at the default width', () => {
    const landscape = { ...defaultLayout('landscape'), collapsed: ['color'] } as Record<
      string,
      unknown
    >;
    delete landscape.stripWidth; // 0.3.0 layouts had no strip width
    const { settings } = parseSettings(
      JSON.stringify({ version: 4, layouts: { landscape, portrait: 'junk' } }),
    );
    expect(settings.layouts.landscape.stripWidth).toBe(STRIP_DEFAULT);
    expect(settings.layouts.landscape.collapsed).toEqual(['color']);
    expect(settings.layouts.portrait).toEqual(defaultLayout('portrait'));
  });

  it('schema 5 (0.3.1) keeps the strip width per orientation; hostile values are safe', () => {
    const layouts = {
      landscape: { ...defaultLayout('landscape'), stripWidth: 96 },
      portrait: { ...defaultLayout('portrait'), stripWidth: 70 },
    };
    const { settings } = parseSettings(JSON.stringify({ version: 5, layouts }));
    expect(settings.layouts.landscape.stripWidth).toBe(96);
    expect(settings.layouts.portrait.stripWidth).toBe(70);
    expect(parseSettings(serializeSettings(settings)).settings.layouts).toEqual(settings.layouts);
    const hostile = (v: unknown) =>
      parseSettings(
        JSON.stringify({
          version: 5,
          layouts: { landscape: { ...defaultLayout('landscape'), stripWidth: v } },
        }),
      ).settings.layouts.landscape.stripWidth;
    expect(hostile(-1e9)).toBe(STRIP_MIN);
    expect(hostile(1e9)).toBe(STRIP_MAX);
    for (const bad of ['120', null, [], { w: 90 }, true]) expect(hostile(bad)).toBe(STRIP_DEFAULT);
    // Missing value (not written) falls back too.
    const { stripWidth: _omit, ...noWidth } = defaultLayout('landscape');
    void _omit;
    expect(
      parseSettings(JSON.stringify({ version: 5, layouts: { landscape: noWidth } })).settings
        .layouts.landscape.stripWidth,
    ).toBe(STRIP_DEFAULT);
  });

  it('opens a schema-5 file saved by 0.3.1: it ends in Classic (5 -> 6 -> 7)', () => {
    const { settings } = parseSettings('{"version":5,"gridVisible":false}');
    expect(settings.theme).toBe('classic');
    expect(settings.gridVisible).toBe(false);
  });

  it('opens a schema-6 file saved by 0.3.2: everyone switches to Classic once', () => {
    for (const theme of ['default', 'classic']) {
      const { settings } = parseSettings(`{"version":6,"theme":"${theme}","fileReminder":false}`);
      expect(settings.theme).toBe('classic');
      expect(settings.fileReminder).toBe(false);
    }
  });

  it('schema 7 (0.3.3): Classic is the starting theme; a later choice of Dark is kept', () => {
    expect(defaultSettings().theme).toBe('classic');
    expect(parseSettings(null).settings.theme).toBe('classic');
    const dark = parseSettings('{"version":7,"theme":"default"}').settings;
    expect(dark.theme).toBe('default'); // migrated once only, never again
    expect(JSON.parse(serializeSettings(dark))).toMatchObject({
      version: SETTINGS_SCHEMA_VERSION,
      theme: 'default',
    });
    for (const bad of ['"windows"', '"CLASSIC"', '7', 'null', '["default"]', '{}']) {
      expect(parseSettings(`{"version":7,"theme":${bad}}`).settings.theme).toBe('classic');
    }
  });

  it('schema 4 (0.3.0) tool options migrate to per-tool options; hostile values validated', () => {
    const { settings } = parseSettings(
      JSON.stringify({
        version: 4,
        toolOptions: {
          ink: 'shading',
          bucketTolerance: 999,
          bucketConnectivity: 6,
          sprayRadius: -3,
          shapeFilled: true,
          eyedropperSample: 'layer',
          pixelPerfectStrength: 'evil',
          pixelPerfectTools: { pencil: false, curve: 'x' },
          shadeRamp: [1, 'red', 4294967295, 2.5, ...Array(40).fill(7)],
        },
      }),
    );
    const { shared, tools } = settings.tools;
    for (const o of Object.values(tools)) {
      expect(o.ink).toBe('shading');
      expect(o.bucketTolerance).toBe(255);
      expect(o.bucketConnectivity).toBe(4);
      expect(o.sprayRadius).toBe(1);
      expect(o.shapeFilled).toBe(true);
      expect(o.eyedropperSample).toBe('layer');
      expect(o.pixelPerfectStrength).toBe('corners');
    }
    // Pixel-perfect was on but disabled for the pencil: now per tool.
    expect(tools.pencil.pixelPerfect).toBe(false);
    expect(tools.eraser.pixelPerfect).toBe(true);
    expect(tools.curve.pixelPerfect).toBe(true);
    // Brush sizes were never saved: factory brushes.
    expect([tools.pencil.brushSize, tools.pencil.brushShape]).toEqual([1, 'square']);
    expect([tools.eraser.brushSize, tools.eraser.brushShape]).toEqual([4, 'circle']);
    expect(shared.shadeRamp.slice(0, 3)).toEqual([1, 4294967295, 7]);
    expect(shared.shadeRamp).toHaveLength(32);
    expect(parseSettings(serializeSettings(settings)).settings.tools).toEqual(settings.tools);
    expect(parseSettings('{"version":4,"toolOptions":"x"}').settings.tools).toEqual(
      migrateSharedToolOptions(defaultToolOptions()),
    );
  });

  it('opens a schema-8 file saved by 0.5.0: shared options become per-tool options', () => {
    const { settings } = parseSettings(
      JSON.stringify({
        version: 8,
        toolOptions: {
          ink: 'alpha',
          pixelPerfect: false,
          bucketTolerance: 12,
          sprayDensity: 55,
          colorScope: 'all',
          shadeUsePalette: true,
        },
      }),
    );
    const { shared, tools } = settings.tools;
    expect(tools.pencil.ink).toBe('alpha');
    expect(tools.line.pixelPerfect).toBe(false);
    expect(tools.bucket.bucketTolerance).toBe(12);
    expect(tools.spray.sprayDensity).toBe(55);
    // 9 -> 10: "All layers" (of the only frame) became "all layers of this frame".
    expect(shared.colorScope).toBe('frameLayers');
    expect(shared.shadeUsePalette).toBe(true);
    expect(JSON.parse(serializeSettings(settings))).not.toHaveProperty('toolOptions');
  });

  it('opens a schema-9 file saved by 0.5.1: color scopes gain frames (9 -> 10)', () => {
    const scope = (v: string) =>
      parseSettings(JSON.stringify({ version: 9, tools: { shared: { colorScope: v }, tools: {} } }))
        .settings.tools.shared.colorScope;
    expect(scope('layer')).toBe('cel');
    expect(scope('all')).toBe('frameLayers');
    expect(scope('evil')).toBe('cel');
    // Schema 10 keeps every new value, 'all' = everything.
    for (const v of ['cel', 'layerFrames', 'frameLayers', 'all'] as const) {
      const text = JSON.stringify({ version: 10, tools: { shared: { colorScope: v }, tools: {} } });
      expect(parseSettings(text).settings.tools.shared.colorScope).toBe(v);
    }
  });

  it('opens a schema-10 file saved by 0.6.0: Rectangle select options move to the Select tool (10 -> 11)', () => {
    const text = JSON.stringify({
      version: 10,
      tools: { shared: {}, tools: { rectSelect: { shapeSquare: true }, pencil: { brushSize: 7 } } },
    });
    const { tools } = parseSettings(text).settings;
    expect(tools.tools.selectRect.shapeSquare).toBe(true);
    expect(tools.tools.pencil.brushSize).toBe(7);
    expect(tools.tools.selectColor.selectContiguous).toBe(false);
    expect(tools.shared.selectMode).toBe('replace');
    expect(tools.shared.selectMethod).toBe('rect');
    expect(
      JSON.parse(serializeSettings(parseSettings(text).settings)).tools.tools,
    ).not.toHaveProperty('rectSelect');
    // Hostile values fall back.
    const bad = JSON.stringify({
      version: 11,
      tools: {
        shared: { selectMode: 'evil', editScope: 3 },
        tools: { selectWand: { selectTolerance: 1e9, selectSample: 'x' } },
      },
    });
    const t2 = parseSettings(bad).settings.tools;
    expect(t2.shared.selectMode).toBe('replace');
    expect(t2.shared.editScope).toBe('cel');
    expect(t2.tools.selectWand.selectTolerance).toBe(255);
    expect(t2.tools.selectWand.selectSample).toBe('layer');
  });

  it('schema 9 per-tool options: hostile values fall back to that tool’s defaults', () => {
    const { settings } = parseSettings(
      JSON.stringify({
        version: 10,
        tools: {
          shared: { shadeRamp: 'x', colorScope: 'evil' },
          tools: {
            eraser: { brushSize: 1e9, brushShape: 'star', ink: 'lockAlpha' },
            pencil: 'x',
            __proto__: { brushSize: 3 },
            evil: { brushSize: 9 },
          },
        },
      }),
    );
    const { shared, tools } = settings.tools;
    expect(tools.eraser.brushSize).toBe(64);
    expect(tools.eraser.brushShape).toBe('circle');
    expect(tools.eraser.ink).toBe('lockAlpha');
    expect(tools.pencil).toEqual(defaultToolSettings().tools.pencil);
    expect(shared).toEqual(defaultToolSettings().shared);
    expect(Object.keys(tools)).not.toContain('evil');
  });

  it('hostile layout values fall back to safe defaults', () => {
    for (const layouts of ['"x"', '[]', 'null', '{"landscape":5}', '{"landscape":{"zones":[]}}']) {
      const { settings } = parseSettings(`{"version":2,"layouts":${layouts}}`);
      expect(settings.layouts.landscape).toEqual(defaultLayout('landscape'));
    }
    const { settings } = parseSettings(
      '{"version":2,"sections":{"color.picker":"no","evil":true}}',
    );
    expect(settings.sections).toEqual({
      'color.picker': true,
      'color.sliders': false,
    });
  });
  it('uses defaults when nothing was saved (pre-0.2.2) or the file is corrupt', () => {
    for (const text of [null, '', 'garbage', '[]', '{"gridVisible":false}', '{"version":0}']) {
      expect(parseSettings(text)).toEqual({ settings: DEFAULT_SETTINGS, writable: true });
    }
    expect(DEFAULT_SETTINGS.gridVisible).toBe(true);
    expect(DEFAULT_SETTINGS.holdDelayMs).toBe(500);
  });

  it('fills missing fields with defaults and clamps invalid values', () => {
    const { settings } = parseSettings('{"version":1,"holdDelayMs":5000,"language":"de"}');
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, holdDelayMs: 1000 });
    expect(parseSettings('{"version":1,"holdDelayMs":10}').settings.holdDelayMs).toBe(300);
    expect(parseSettings('{"version":1,"gridVisible":"no"}').settings.gridVisible).toBe(true);
  });

  it('reads a file from a newer version but never overwrites it', () => {
    const newer = `{"version":${SETTINGS_SCHEMA_VERSION + 1},"gridVisible":false,"future":1}`;
    const { settings, writable } = parseSettings(newer);
    expect(settings.gridVisible).toBe(false);
    expect(writable).toBe(false);
    const saved: string[] = [];
    const store = createSettingsStore({ load: () => newer, save: (t) => saved.push(t) });
    store.getState().toggleGrid();
    expect(store.getState().gridVisible).toBe(true);
    expect(saved).toEqual([]);
  });

  afterEach(() => vi.useRealTimers());

  it('saves layout changes debounced, once, after the last change', () => {
    vi.useFakeTimers();
    const saved: string[] = [];
    const store = createSettingsStore({ load: () => null, save: (t) => saved.push(t) });
    const ctx = {
      orientation: 'landscape' as const,
      workspace: { w: 1280, h: 700 },
      minCanvas: 400,
    };
    store.getState().dispatchLayout({ type: 'resizeZone', zone: 'left', size: 300 }, ctx);
    vi.advanceTimersByTime(LAYOUT_SAVE_DELAY_MS - 50);
    store.getState().dispatchLayout({ type: 'resizeZone', zone: 'left', size: 320 }, ctx);
    store.getState().setSection('color.picker', false);
    vi.advanceTimersByTime(LAYOUT_SAVE_DELAY_MS - 50);
    expect(saved).toEqual([]);
    vi.advanceTimersByTime(60);
    expect(saved.length).toBe(1);
    const { settings } = parseSettings(saved[0]!);
    expect(settings.layouts.landscape.zones.left.size).toBe(320);
    expect(settings.sections['color.picker']).toBe(false);
    // flushSave writes a pending change at once.
    store.getState().dispatchLayout({ type: 'collapse', id: 'color', collapsed: true }, ctx);
    store.getState().flushSave();
    expect(saved.length).toBe(2);
    vi.advanceTimersByTime(1000);
    expect(saved.length).toBe(2);
  });

  it('round-trips through the store; the grid toggle is saved', () => {
    let file: string | null = null;
    const storage = { load: () => file, save: (t: string) => (file = t) };
    const a = createSettingsStore(storage);
    expect(a.getState().gridVisible).toBe(true);
    a.getState().toggleGrid();
    a.getState().setHoldDelayMs(650);
    expect(JSON.parse(file!)).toMatchObject({
      version: SETTINGS_SCHEMA_VERSION,
      gridVisible: false,
    });
    const b = createSettingsStore(storage);
    expect(b.getState().gridVisible).toBe(false);
    expect(b.getState().holdDelayMs).toBe(650);
    expect(parseSettings(serializeSettings(b.getState())).settings).toEqual({
      ...DEFAULT_SETTINGS,
      gridVisible: false,
      holdDelayMs: 650,
    });
  });
});
