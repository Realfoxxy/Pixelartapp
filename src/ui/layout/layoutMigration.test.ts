import { describe, expect, it } from 'vitest';
import { parseSettings, serializeSettings } from '../../state/settingsFormat';
import { createSettingsStore } from '../../state/settingsStore';
import { defaultLayout } from './layoutModel';
import { DEFAULT_LAYOUT_050, isDefaultLayout050, migrateLayout050 } from './layoutMigration';

/** A settings file as 0.5.0 saved it (schema 8), with the given layouts. */
const v8 = (layouts: unknown) =>
  JSON.stringify({ version: 8, gridVisible: true, layouts, toolOptions: { ink: 'simple' } });

/** The 0.5.0 defaults as saved (with the visible tab, which the comparison ignores). */
const saved050 = {
  landscape: {
    ...DEFAULT_LAYOUT_050.landscape,
    zones: {
      left: { size: 104, panels: ['tools'], active: 'tools' },
      right: { size: 240, panels: ['color', 'layers'], active: 'layers' },
      bottom: { size: 124, panels: ['toolOptions'], active: 'toolOptions' },
    },
  },
  portrait: DEFAULT_LAYOUT_050.portrait,
};

describe('layout migration 0.5.0 -> 0.5.1', () => {
  it('a layout equal to the old default gets the new default (no offer)', () => {
    const screen = { w: 1280, h: 800 };
    const { settings } = parseSettings(v8(saved050), screen);
    expect(settings.layouts.landscape).toEqual(defaultLayout('landscape', 800));
    expect(settings.layouts.portrait).toEqual(defaultLayout('portrait', 1280));
    expect(settings.layoutOffer).toBe(false);
    expect(isDefaultLayout050(saved050.landscape, 'landscape')).toBe(true);
    expect(isDefaultLayout050(undefined, 'portrait')).toBe(true);
  });

  it('a customized layout is kept, gets the Palette panel next to Color, and the offer', () => {
    const custom = {
      ...saved050.landscape,
      zones: {
        ...saved050.landscape.zones,
        left: { size: 260, panels: ['tools', 'color'] },
        right: { size: 240, panels: ['layers'] },
      },
    };
    expect(isDefaultLayout050(custom, 'landscape')).toBe(false);
    const { settings } = parseSettings(v8({ ...saved050, landscape: custom }));
    const l = settings.layouts.landscape;
    expect(l.zones.left.panels).toEqual(['tools', 'palette', 'color']);
    expect(l.zones.left.size).toBe(260);
    expect(l.zones.right.panels).toEqual(['layers']);
    expect(l.zones.bottom.panels).toEqual(['toolOptions', 'preview']); // kept where the user had it
    expect(l.zones.top.panels).toEqual([]);
    expect(settings.layoutOffer).toBe(true);
    // The untouched portrait layout still gets the new default.
    expect(settings.layouts.portrait).toEqual(defaultLayout('portrait'));
    // Saved as schema 9 and stable on reload.
    const again = parseSettings(serializeSettings(settings)).settings;
    expect(again.layouts).toEqual(settings.layouts);
    expect(again.layoutOffer).toBe(true);
  });

  it('collapsed or floating panels count as customized; a floating Color gets Palette docked', () => {
    expect(isDefaultLayout050({ ...saved050.landscape, collapsed: ['color'] }, 'landscape')).toBe(
      false,
    );
    const floating = {
      ...saved050.landscape,
      zones: { ...saved050.landscape.zones, right: { size: 240, panels: ['layers'] } },
      floating: [{ id: 'color', x: 10, y: 10, w: 240, h: 300 }],
    };
    expect(migrateLayout050(floating, 'landscape')).not.toBeNull();
    const { settings } = parseSettings(v8({ landscape: floating }));
    const l = settings.layouts.landscape;
    expect(l.floating.map((f) => f.id)).toEqual(['color']);
    expect(l.zones.left.panels).toContain('palette');
  });

  it('"Use new default layout" (reset) applies the new default and ends the offer', () => {
    const custom = { ...saved050.landscape, collapsed: ['layers'] };
    const saved: string[] = [];
    const store = createSettingsStore({
      load: () => v8({ landscape: custom }),
      save: (t) => saved.push(t),
    });
    expect(store.getState().layoutOffer).toBe(true);
    store.getState().resetLayouts();
    expect(store.getState().layoutOffer).toBe(false);
    expect(store.getState().layouts.landscape.zones.left.panels).toEqual(['palette', 'color']);
    expect(parseSettings(saved.at(-1)!).settings.layoutOffer).toBe(false);
  });
});
