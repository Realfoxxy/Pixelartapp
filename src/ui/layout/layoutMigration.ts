import type { Orientation } from './registry';

/**
 * Layout migration to the 0.5.1 default layout (settings 8 -> 9). Pure, no DOM.
 *
 * A saved layout that still equals the 0.5.0 default is replaced by the new default. A layout
 * the user customized is kept; the new Palette panel (split from the Color panel) is placed
 * right before Color, and Settings offers "Use new default layout".
 */

type Raw = Record<string, unknown>;

/** The 0.5.0 default layouts, frozen (the live default changed; this must not). */
export const DEFAULT_LAYOUT_050: Readonly<Record<Orientation, Raw>> = {
  landscape: {
    zones: {
      left: { size: 104, panels: ['tools'] },
      right: { size: 240, panels: ['color', 'layers'] },
      bottom: { size: 124, panels: ['toolOptions'] },
    },
    floating: [],
    collapsed: [],
    stripWidth: 52,
  },
  portrait: {
    zones: {
      left: { size: 104, panels: ['tools'] },
      right: { size: 0, panels: [] },
      bottom: { size: 320, panels: ['toolOptions', 'color', 'layers'] },
    },
    floating: [],
    collapsed: [],
    stripWidth: 52,
  },
};

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

const sameList = (a: unknown, b: readonly unknown[]) =>
  Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * True if `raw` is the unchanged 0.5.0 default (the visible tab of a zone is ignored: tapping a
 * tab is not customizing). Missing or unreadable layouts count as default.
 */
export function isDefaultLayout050(raw: unknown, orientation: Orientation): boolean {
  if (!isObject(raw) || !isObject(raw.zones)) return true;
  const def = DEFAULT_LAYOUT_050[orientation];
  const defZones = def.zones as Record<string, { size: number; panels: string[] }>;
  for (const [z, dz] of Object.entries(defZones)) {
    const rz = raw.zones[z];
    if (!isObject(rz)) return false;
    if (!sameList(rz.panels, dz.panels)) return false;
    if (dz.panels.length > 0 && rz.size !== dz.size) return false;
  }
  if (Object.keys(raw.zones).some((z) => !(z in defZones))) return false;
  if (!sameList(raw.floating ?? [], [])) return false;
  if (!sameList(raw.collapsed ?? [], [])) return false;
  return (raw.stripWidth ?? 52) === 52;
}

/**
 * Migrates one saved layout. Returns `null` for "use the new default" (it was the old default),
 * else the customized layout with the Palette panel inserted before Color (still untrusted:
 * sanitizeLayout validates it afterwards).
 */
export function migrateLayout050(raw: unknown, orientation: Orientation): Raw | null {
  if (isDefaultLayout050(raw, orientation)) return null;
  const layout = raw as Raw;
  const zones = { ...(layout.zones as Raw) };
  for (const [z, rz] of Object.entries(zones)) {
    if (!isObject(rz) || !Array.isArray(rz.panels)) continue;
    const i = rz.panels.indexOf('color');
    if (i < 0 || rz.panels.includes('palette')) continue;
    const panels = [...rz.panels];
    panels.splice(i, 0, 'palette');
    zones[z] = { ...rz, panels };
  }
  // A floating Color panel: Palette goes to its default zone (sanitizeLayout re-adds it).
  return { ...layout, zones };
}
