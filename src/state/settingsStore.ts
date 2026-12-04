import { create } from 'zustand';
import { detectLanguage, translate, type Language, type StringKey } from '../i18n';
import { localSettingsStorage, type SettingsStorage } from '../storage/settingsStorage';
import {
  MAX_RECENT_COLORS,
  type SwatchSize,
  clampHoldDelay,
  defaultLayouts,
  parseSettings,
  serializeSettings,
  type PersistedSettings,
} from './settingsFormat';
import {
  layoutReducer,
  type LayoutAction,
  type LayoutContext,
  type Size,
} from '../ui/layout/layoutModel';
import type { SectionId } from '../ui/layout/registry';
import type { ToolId } from '../tools/tool';
import {
  patchShared,
  patchTool,
  resetTool,
  setToolSize,
  stepToolSize,
  type PerToolOptions,
  type SharedToolOptions,
} from '../tools/toolSettings';
import { applyTheme, sanitizeTheme, type Theme } from '../ui/theme';

/** Layout, section and tool-option changes are saved this long after the last change (never mid-drag). */
export const LAYOUT_SAVE_DELAY_MS = 300;

interface SettingsState extends PersistedSettings {
  /** Effective UI language (stored choice, else the browser's). */
  uiLanguage: Language;
  setLanguage: (language: Language) => void;
  setGridVisible: (on: boolean) => void;
  toggleGrid: () => void;
  setHoldToStraighten: (on: boolean) => void;
  setHoldDelayMs: (ms: number) => void;
  setFileReminder: (on: boolean) => void;
  setTheme: (theme: Theme) => void;
  /** Changes some options of one tool (validated). */
  setToolOptions: (tool: ToolId, patch: Partial<PerToolOptions>) => void;
  /** Changes options shared by all tools (shading ramp, color-operation scope). */
  setSharedToolOptions: (patch: Partial<SharedToolOptions>) => void;
  /** Size step of one tool (brush size or spray radius). */
  stepToolSize: (tool: ToolId, delta: number) => void;
  setToolSize: (tool: ToolId, size: number) => void;
  /** One tool back to its factory options. */
  resetToolOptions: (tool: ToolId) => void;
  /** Applies a layout action to the layout of ctx.orientation. */
  dispatchLayout: (action: LayoutAction, ctx: LayoutContext) => void;
  /** Both orientations back to the default layout (also ends the "new layout" offer). */
  resetLayouts: () => void;
  setSection: (id: SectionId, open: boolean) => void;
  toggleFavorite: (paletteId: string) => void;
  /** Moves a color to the front of the recent colors (no-op if it is already first). */
  addRecentColor: (c: number) => void;
  setSwatchSize: (size: SwatchSize) => void;
  /** Writes a pending (debounced) save now, e.g. when the page is hidden. */
  flushSave: () => void;
}

const browserLanguage = () =>
  detectLanguage(typeof navigator === 'undefined' ? [] : navigator.languages);

/** Window size now (screen-relative default sizes); undefined outside a browser. */
const screenSize = (): Size | undefined =>
  typeof window === 'undefined' ? undefined : { w: window.innerWidth, h: window.innerHeight };

/** Creates a settings store backed by `storage` (exported for tests). */
export function createSettingsStore(storage: SettingsStorage) {
  const loaded = parseSettings(storage.load(), screenSize());
  let timer: ReturnType<typeof setTimeout> | null = null;
  const saveNow = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (loaded.writable) storage.save(serializeSettings(store.getState()));
  };
  const store = create<SettingsState>((set) => ({
    ...loaded.settings,
    uiLanguage: loaded.settings.language ?? browserLanguage(),
    setLanguage: (language) => set({ language, uiLanguage: language }),
    setGridVisible: (gridVisible) => set({ gridVisible }),
    toggleGrid: () => set((s) => ({ gridVisible: !s.gridVisible })),
    setHoldToStraighten: (holdToStraighten) => set({ holdToStraighten }),
    setHoldDelayMs: (ms) => set({ holdDelayMs: clampHoldDelay(ms) }),
    setFileReminder: (fileReminder) => set({ fileReminder }),
    setTheme: (theme) => set({ theme: sanitizeTheme(theme) }),
    setToolOptions: (tool, patch) => set((s) => ({ tools: patchTool(s.tools, tool, patch) })),
    setSharedToolOptions: (patch) => set((s) => ({ tools: patchShared(s.tools, patch) })),
    stepToolSize: (tool, delta) => set((s) => ({ tools: stepToolSize(s.tools, tool, delta) })),
    setToolSize: (tool, size) => set((s) => ({ tools: setToolSize(s.tools, tool, size) })),
    resetToolOptions: (tool) => set((s) => ({ tools: resetTool(s.tools, tool) })),
    dispatchLayout: (action, ctx) =>
      set((s) => {
        const next = layoutReducer(s.layouts[ctx.orientation], action, ctx);
        return next === s.layouts[ctx.orientation]
          ? s
          : { layouts: { ...s.layouts, [ctx.orientation]: next } };
      }),
    resetLayouts: () => set({ layouts: defaultLayouts(screenSize()), layoutOffer: false }),
    setSection: (id, open) =>
      set((s) => (s.sections[id] === open ? s : { sections: { ...s.sections, [id]: open } })),
    toggleFavorite: (id) =>
      set((s) => ({
        paletteFavorites: s.paletteFavorites.includes(id)
          ? s.paletteFavorites.filter((f) => f !== id)
          : [...s.paletteFavorites, id].slice(-100),
      })),
    addRecentColor: (c) =>
      set((s) =>
        s.recentColors[0] === c >>> 0
          ? s
          : {
              recentColors: [c >>> 0, ...s.recentColors.filter((r) => r !== c >>> 0)].slice(
                0,
                MAX_RECENT_COLORS,
              ),
            },
      ),
    setSwatchSize: (swatchSize) => set({ swatchSize }),
    flushSave: () => {
      if (timer !== null) saveNow();
    },
  }));
  if (loaded.writable) {
    store.subscribe((s, prev) => {
      if (
        s.language !== prev.language ||
        s.gridVisible !== prev.gridVisible ||
        s.holdToStraighten !== prev.holdToStraighten ||
        s.holdDelayMs !== prev.holdDelayMs ||
        s.fileReminder !== prev.fileReminder ||
        s.theme !== prev.theme ||
        s.paletteFavorites !== prev.paletteFavorites ||
        s.swatchSize !== prev.swatchSize ||
        s.layoutOffer !== prev.layoutOffer
      ) {
        saveNow();
      } else if (
        s.layouts !== prev.layouts ||
        s.sections !== prev.sections ||
        s.tools !== prev.tools ||
        s.recentColors !== prev.recentColors
      ) {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(saveNow, LAYOUT_SAVE_DELAY_MS);
      }
    });
  }
  return store;
}

export const useSettings = createSettingsStore(localSettingsStorage);

if (typeof document !== 'undefined') {
  // Theme: set before the first render and on every change (no reload, layout untouched).
  applyTheme(useSettings.getState().theme, document.documentElement);
  useSettings.subscribe((s, prev) => {
    if (s.theme !== prev.theme) applyTheme(s.theme, document.documentElement);
  });
}

if (typeof window !== 'undefined') {
  // A layout change made just before closing or backgrounding the app is not lost.
  window.addEventListener('pagehide', () => useSettings.getState().flushSave());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') useSettings.getState().flushSave();
  });
}

/** React hook returning a translate function for the current UI language. */
export function useT(): (key: StringKey, params?: Record<string, string | number>) => string {
  const language = useSettings((s) => s.uiLanguage);
  return (key, params) => translate(language, key, params);
}
