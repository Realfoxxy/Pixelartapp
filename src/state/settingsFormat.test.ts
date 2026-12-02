import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  SETTINGS_SCHEMA_VERSION,
} from './settingsFormat';
import { createSettingsStore } from './settingsStore';

/** Frozen copy of a settings file written by 0.2.2 (schema 1). Never edit; add new fixtures. */
const V1_FILE =
  '{"version":1,"language":"tr","gridVisible":false,"holdToStraighten":false,"holdDelayMs":800}';

describe('settings format', () => {
  it('opens a schema-1 file saved by 0.2.2', () => {
    const { settings, writable } = parseSettings(V1_FILE);
    expect(settings).toEqual({
      language: 'tr',
      gridVisible: false,
      holdToStraighten: false,
      holdDelayMs: 800,
    });
    expect(writable).toBe(true);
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
