import { LANGUAGES, type Language } from '../i18n';
import { sanitizeToolOptions } from '../tools/toolOptions';
import {
  defaultToolSettings,
  migrateSharedToolOptions,
  sanitizeToolSettings,
  type ToolSettings,
} from '../tools/toolSettings';
import { sanitizeTheme, STARTING_THEME, type Theme } from '../ui/theme';
import {
  defaultLayout,
  DEFAULT_SCREEN_H,
  sanitizeLayout,
  STRIP_DEFAULT,
  type Layout,
  type Size,
} from '../ui/layout/layoutModel';
import { migrateLayout050 } from '../ui/layout/layoutMigration';
import { SECTION_IDS, type Orientation, type SectionId } from '../ui/layout/registry';

/**
 * Persisted app settings (view and input preferences; never undo steps).
 * Schema history: 1 = first persisted version (0.2.2). Before 0.2.2 nothing was saved.
 * 2 = adds `layouts` (one per orientation) and `sections` (open/closed panel sections) (0.2.3).
 * 3 = adds `fileReminder` (banner after 3 days of changes not saved to a project file) (0.2.4).
 * 4 = adds `toolOptions` (ink, shape, bucket, spray, pixel-perfect, ... options) (0.3.0).
 * 5 = each layout gets `stripWidth` (resizable collapsed-icon strip on the side edges) (0.3.1).
 * 6 = adds `theme` ('default' | 'classic') (0.3.2).
 * 7 = Classic becomes the starting theme; every saved file switches to it once (0.3.3).
 * 8 = adds `paletteFavorites`, `recentColors`, `swatchSize`; sections color.sliders and
 *     color.palette; tool options shadeUsePalette / shadePaletteFrom / shadePaletteTo (0.4.0).
 * 9 = `toolOptions` (shared by all tools) becomes `tools` ({ shared, tools: per tool }): each
 *     tool keeps its own size, shape, ink, ... (0.5.1). New default layout: layouts equal to the
 *     0.5.0 default get it, customized ones are kept (+ Palette panel) and `layoutOffer` is set.
 *     Section color.palette is gone (Palette is a panel now).
 * 10 = color-operation scope gets frames: 'layer' -> 'cel' (current cel), 'all' (all layers of
 *      the one frame) -> 'frameLayers'; new values 'layerFrames' and 'all' (everything) (0.6.0).
 * 11 = Select tool with six methods: tools.rectSelect -> tools.selectRect; new per-tool options
 *      (select tolerance / contiguous / sample, move, transform) and shared select mode/method
 *      and edit scope (0.7.0).
 * Every format change bumps SETTINGS_SCHEMA_VERSION and adds MIGRATIONS[old] (old -> old + 1).
 */
export const SETTINGS_SCHEMA_VERSION = 11;

export const MAX_FAVORITES = 100;
export const MAX_RECENT_COLORS = 16;
export const SWATCH_SIZES = ['normal', 'compact'] as const;
export type SwatchSize = (typeof SWATCH_SIZES)[number];

export const HOLD_DELAY_MIN_MS = 300;
export const HOLD_DELAY_MAX_MS = 1000;
export const HOLD_DELAY_DEFAULT_MS = 500;

export interface PersistedSettings {
  /** null = follow the browser language. */
  language: Language | null;
  /** Pixel grid at zoom >= GRID_MIN_ZOOM. */
  gridVisible: boolean;
  /** Pencil/Eraser: holding still after moving turns the stroke into a straight line. */
  holdToStraighten: boolean;
  holdDelayMs: number;
  /** Panel layout per screen orientation (UI LAYOUT RULE). */
  layouts: Record<Orientation, Layout>;
  /** Open (true) or collapsed (false) state of collapsible panel sections. */
  sections: Record<SectionId, boolean>;
  /** Reminder banner for documents with changes not saved to a project file for days. */
  fileReminder: boolean;
  /** Options of every tool, per tool, plus a few shared ones (validated on load). */
  tools: ToolSettings;
  /** UI theme (chrome only; the canvas is never themed). */
  theme: Theme;
  /** Built-in library palette ids marked as favorites. */
  paletteFavorites: string[];
  /** Colors used most recently, newest first (packed RGBA). */
  recentColors: number[];
  /** Palette swatch cells: normal = 44 px touch targets, compact = 32 px. */
  swatchSize: SwatchSize;
  /** A customized layout was kept on update: Settings offers "Use new default layout". */
  layoutOffer: boolean;
}

/** Screen heights (CSS px) for the screen-relative default layout sizes, per orientation. */
export function screenHeights(screen?: Size): Record<Orientation, number> {
  if (!screen) return { landscape: DEFAULT_SCREEN_H, portrait: DEFAULT_SCREEN_H };
  return {
    landscape: Math.min(screen.w, screen.h),
    portrait: Math.max(screen.w, screen.h),
  };
}

export const defaultLayouts = (screen?: Size): Record<Orientation, Layout> => {
  const h = screenHeights(screen);
  return {
    landscape: defaultLayout('landscape', h.landscape),
    portrait: defaultLayout('portrait', h.portrait),
  };
};

export const defaultSections = (): Record<SectionId, boolean> => ({
  'color.picker': true,
  'color.sliders': false,
});

export const defaultSettings = (screen?: Size): PersistedSettings => ({
  language: null,
  gridVisible: true,
  holdToStraighten: true,
  holdDelayMs: HOLD_DELAY_DEFAULT_MS,
  layouts: defaultLayouts(screen),
  sections: defaultSections(),
  fileReminder: true,
  tools: defaultToolSettings(),
  theme: STARTING_THEME,
  paletteFavorites: [],
  recentColors: [],
  swatchSize: 'normal',
  layoutOffer: false,
});

/** Default values (a fresh copy for each use comes from defaultSettings()). */
export const DEFAULT_SETTINGS: Readonly<PersistedSettings> = defaultSettings();

type Raw = Record<string, unknown>;

/** MIGRATIONS[n] upgrades a schema-n object to schema n + 1. */
const MIGRATIONS: Record<number, (o: Raw) => Raw> = {
  // 1 -> 2: layouts and sections did not exist; start from the default layout.
  1: (o) => ({ ...o, layouts: {}, sections: {} }),
  // 2 -> 3: the project-file reminder did not exist; it starts on.
  2: (o) => ({ ...o, fileReminder: true }),
  // 3 -> 4: tool options did not exist (only the brush was set per session); use defaults.
  3: (o) => ({ ...o, toolOptions: {} }),
  // 4 -> 5: side strips had a fixed width; every saved layout starts at the default width.
  4: (o) => {
    const layouts = o.layouts;
    if (typeof layouts !== 'object' || layouts === null || Array.isArray(layouts)) return o;
    const out: Raw = {};
    for (const [k, v] of Object.entries(layouts as Raw)) {
      out[k] =
        typeof v === 'object' && v !== null && !Array.isArray(v)
          ? { ...(v as Raw), stripWidth: STRIP_DEFAULT }
          : v;
    }
    return { ...o, layouts: out };
  },
  // 5 -> 6: there was only one theme; keep the look the user had.
  5: (o) => ({ ...o, theme: 'default' }),
  // 6 -> 7: Classic is now the starting theme; switch everyone to it once (Settings can undo).
  6: (o) => ({ ...o, theme: 'classic' }),
  // 7 -> 8: palettes arrive; nothing to carry over (new fields start at their defaults).
  7: (o) => ({ ...o, paletteFavorites: [], recentColors: [], swatchSize: 'normal' }),
  // 8 -> 9: the shared tool options become every tool's starting values (per-tool options);
  // layouts still equal to the 0.5.0 default get the new default, customized ones are kept.
  8: (o) => {
    const { toolOptions, ...rest } = o;
    const raw = o.layouts;
    const layouts: Raw = {};
    let layoutOffer = false;
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      for (const orientation of ['landscape', 'portrait'] as const) {
        const m = migrateLayout050((raw as Raw)[orientation], orientation);
        if (m) {
          layouts[orientation] = m;
          layoutOffer = true;
        }
      }
    }
    return {
      ...rest,
      layouts,
      layoutOffer,
      tools: migrateSharedToolOptions(sanitizeToolOptions(toolOptions)),
    };
  },
  // 9 -> 10: scopes gain frames. "Current layer" was the current cel, "All layers" all layers
  // of the (only) frame.
  9: (o) => {
    const tools = o.tools;
    if (typeof tools !== 'object' || tools === null || Array.isArray(tools)) return o;
    const t = tools as Raw;
    const shared = typeof t.shared === 'object' && t.shared !== null ? (t.shared as Raw) : {};
    const old = shared.colorScope;
    const colorScope = old === 'all' ? 'frameLayers' : old === 'layer' ? 'cel' : old;
    return { ...o, tools: { ...t, shared: { ...shared, colorScope } } };
  },
  // 10 -> 11: Rectangle select becomes the Select tool's rectangle method (its options move).
  10: (o) => {
    const tools = o.tools;
    if (typeof tools !== 'object' || tools === null || Array.isArray(tools)) return o;
    const t = tools as Raw;
    const per = typeof t.tools === 'object' && t.tools !== null ? (t.tools as Raw) : {};
    const { rectSelect, ...rest } = per;
    return {
      ...o,
      tools: { ...t, tools: rectSelect === undefined ? rest : { ...rest, selectRect: rectSelect } },
    };
  },
};

export function clampHoldDelay(ms: number): number {
  if (!Number.isFinite(ms)) return HOLD_DELAY_DEFAULT_MS;
  return Math.min(HOLD_DELAY_MAX_MS, Math.max(HOLD_DELAY_MIN_MS, Math.round(ms)));
}

export interface LoadedSettings {
  settings: PersistedSettings;
  /**
   * False when the stored file comes from a newer app version: its values are used where
   * understood, but it is never overwritten (an older app must not destroy newer data).
   */
  writable: boolean;
}

/** Parses stored settings. Missing, corrupt or invalid values fall back to their defaults. */
export function parseSettings(text: string | null, screen?: Size): LoadedSettings {
  const fallback = (): LoadedSettings => ({ settings: defaultSettings(screen), writable: true });
  if (text === null || text.length > 64 * 1024) return fallback();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fallback();
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fallback();
  let o = raw as Raw;
  const version = o.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return fallback();
  for (let v = version; v < SETTINGS_SCHEMA_VERSION; v++) {
    const migrate = MIGRATIONS[v];
    if (!migrate) return fallback();
    o = { ...migrate(o), version: v + 1 };
  }
  const s: PersistedSettings = defaultSettings(screen);
  if (typeof o.language === 'string' && (LANGUAGES as readonly string[]).includes(o.language)) {
    s.language = o.language as Language;
  }
  if (typeof o.gridVisible === 'boolean') s.gridVisible = o.gridVisible;
  if (typeof o.holdToStraighten === 'boolean') s.holdToStraighten = o.holdToStraighten;
  if (typeof o.holdDelayMs === 'number') s.holdDelayMs = clampHoldDelay(o.holdDelayMs);
  if (typeof o.fileReminder === 'boolean') s.fileReminder = o.fileReminder;
  s.tools = sanitizeToolSettings(o.tools);
  s.theme = sanitizeTheme(o.theme);
  if (Array.isArray(o.paletteFavorites)) {
    s.paletteFavorites = [
      ...new Set(
        o.paletteFavorites.filter(
          (v): v is string => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v),
        ),
      ),
    ].slice(0, MAX_FAVORITES);
  }
  if (Array.isArray(o.recentColors)) {
    s.recentColors = o.recentColors
      .filter((c): c is number => typeof c === 'number' && Number.isInteger(c))
      .map((c) => c >>> 0)
      .slice(0, MAX_RECENT_COLORS);
  }
  if (typeof o.layoutOffer === 'boolean') s.layoutOffer = o.layoutOffer;
  if ((SWATCH_SIZES as readonly unknown[]).includes(o.swatchSize))
    s.swatchSize = o.swatchSize as SwatchSize;
  const layouts = o.layouts;
  if (typeof layouts === 'object' && layouts !== null && !Array.isArray(layouts)) {
    const l = layouts as Raw;
    const h = screenHeights(screen);
    s.layouts = {
      landscape: sanitizeLayout(l.landscape, 'landscape', h.landscape),
      portrait: sanitizeLayout(l.portrait, 'portrait', h.portrait),
    };
  }
  const sections = o.sections;
  if (typeof sections === 'object' && sections !== null && !Array.isArray(sections)) {
    for (const id of SECTION_IDS) {
      const v = (sections as Raw)[id];
      if (typeof v === 'boolean') s.sections[id] = v;
    }
  }
  return { settings: s, writable: version <= SETTINGS_SCHEMA_VERSION };
}

export function serializeSettings(s: PersistedSettings): string {
  return JSON.stringify({
    version: SETTINGS_SCHEMA_VERSION,
    language: s.language,
    gridVisible: s.gridVisible,
    holdToStraighten: s.holdToStraighten,
    holdDelayMs: clampHoldDelay(s.holdDelayMs),
    layouts: s.layouts,
    sections: s.sections,
    fileReminder: s.fileReminder,
    tools: s.tools,
    theme: s.theme,
    paletteFavorites: s.paletteFavorites,
    recentColors: s.recentColors,
    swatchSize: s.swatchSize,
    layoutOffer: s.layoutOffer,
  });
}
