import { LANGUAGES, type Language } from '../i18n';

/**
 * Persisted app settings (view and input preferences; never undo steps).
 * Schema history: 1 = first persisted version (0.2.2). Before 0.2.2 nothing was saved.
 * Every format change bumps SETTINGS_SCHEMA_VERSION and adds MIGRATIONS[old] (old -> old + 1).
 */
export const SETTINGS_SCHEMA_VERSION = 1;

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
}

export const DEFAULT_SETTINGS: Readonly<PersistedSettings> = {
  language: null,
  gridVisible: true,
  holdToStraighten: true,
  holdDelayMs: HOLD_DELAY_DEFAULT_MS,
};

type Raw = Record<string, unknown>;

/** MIGRATIONS[n] upgrades a schema-n object to schema n + 1. */
const MIGRATIONS: Record<number, (o: Raw) => Raw> = {};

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
export function parseSettings(text: string | null): LoadedSettings {
  const fallback = (): LoadedSettings => ({ settings: { ...DEFAULT_SETTINGS }, writable: true });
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
  const s: PersistedSettings = { ...DEFAULT_SETTINGS };
  if (typeof o.language === 'string' && (LANGUAGES as readonly string[]).includes(o.language)) {
    s.language = o.language as Language;
  }
  if (typeof o.gridVisible === 'boolean') s.gridVisible = o.gridVisible;
  if (typeof o.holdToStraighten === 'boolean') s.holdToStraighten = o.holdToStraighten;
  if (typeof o.holdDelayMs === 'number') s.holdDelayMs = clampHoldDelay(o.holdDelayMs);
  return { settings: s, writable: version <= SETTINGS_SCHEMA_VERSION };
}

export function serializeSettings(s: PersistedSettings): string {
  return JSON.stringify({
    version: SETTINGS_SCHEMA_VERSION,
    language: s.language,
    gridVisible: s.gridVisible,
    holdToStraighten: s.holdToStraighten,
    holdDelayMs: clampHoldDelay(s.holdDelayMs),
  });
}
