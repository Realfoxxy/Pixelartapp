import {
  isPanelId,
  PANEL_IDS,
  PANELS,
  TOP_BAR,
  ZONE_IDS,
  type Orientation,
  type PanelId,
  type ZoneId,
} from './registry';

/**
 * Layout model: pure functions, no DOM. A Layout is what the user arranged (and what is saved);
 * resolveLayout() turns it into what fits on the current screen without changing it.
 */

export interface ZoneState {
  /** Width (left/right) or height (bottom) in CSS px. */
  size: number;
  panels: PanelId[];
  /** Visible tab when the zone shows its panels as tabs. */
  active: PanelId | null;
}

export interface FloatState {
  id: PanelId;
  /** Position and size in CSS px, relative to the workspace. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  zones: Record<ZoneId, ZoneState>;
  floating: FloatState[];
  /** Panels the user collapsed to their icon. */
  collapsed: PanelId[];
  /** Width (CSS px) of the collapsed-icon strip on the left/right edges; icons scale with it. */
  stripWidth: number;
}

export interface Size {
  w: number;
  h: number;
}

/** Width (side, default) or height (bottom) of a zone whose panels are all collapsed to icons. */
export const STRIP = 52;
/** Side strip width range: the narrowest still fits one 44 px touch target plus padding. */
export const STRIP_MIN = STRIP;
export const STRIP_MAX = 120;
export const STRIP_DEFAULT = STRIP;
/** From this width on, each strip icon shows its panel name under it. */
export const STRIP_LABEL_MIN = 100;
/** Icon glyph size range (CSS px) across the strip width range. */
export const STRIP_ICON_MIN = 20;
export const STRIP_ICON_MAX = 44;
/** Padding between the strip edge and its buttons (each side). */
const STRIP_PAD = 4;

/** Strip width clamped to [STRIP_MIN, STRIP_MAX], whole px; NaN/Infinity give the default. */
export function clampStripWidth(w: number): number {
  if (!Number.isFinite(w)) return STRIP_DEFAULT;
  return Math.round(clamp(w, STRIP_MIN, STRIP_MAX));
}

/** Untrusted stored value: a finite number is clamped, anything else is the default. */
export function sanitizeStripWidth(v: unknown): number {
  return typeof v === 'number' ? clampStripWidth(v) : STRIP_DEFAULT;
}

export interface StripMetrics {
  /** Button width (CSS px); never below the 44 px touch target. */
  button: number;
  /** Icon glyph size (CSS px), linear from STRIP_ICON_MIN to STRIP_ICON_MAX. */
  icon: number;
  /** Show the panel name under the icon. */
  label: boolean;
}

/** How a strip of `width` shows its icons (narrow = small icons, widest = icons with labels). */
export function stripMetrics(width: number): StripMetrics {
  const w = clampStripWidth(width);
  const t = (w - STRIP_MIN) / (STRIP_MAX - STRIP_MIN);
  return {
    button: Math.max(44, w - 2 * STRIP_PAD),
    icon: Math.round(STRIP_ICON_MIN + t * (STRIP_ICON_MAX - STRIP_ICON_MIN)),
    label: w >= STRIP_LABEL_MIN,
  };
}
/** Height of a panel header (one touch target). */
export const HEADER = 44;
/** Floating panels closer than this to a workspace edge snap to it. */
export const SNAP = 16;
/** Hard caps for untrusted input. */
export const MAX_FLOATING = PANEL_IDS.length;
const MAX_LIST = 64;
const MAX_COORD = 100_000;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isSide = (z: ZoneId) => z === 'left' || z === 'right';

/** Only bar panels (one row of controls) may dock in the top zone. */
export const canDock = (id: PanelId, zone: ZoneId): boolean => zone !== 'top' || !!PANELS[id].bar;

/** Screen height assumed when none is known (tests, first parse before measuring). */
export const DEFAULT_SCREEN_H = 800;

/** The canvas always keeps at least half of the shorter screen side in both directions. */
export function minCanvasSize(screenW: number, screenH: number): number {
  return Math.round(0.5 * Math.min(screenW, screenH));
}

/**
 * Allowed size range of a zone holding `panels` (along the zone's axis): at least what the
 * largest minimum needs, at most the most generous maximum (narrow panels just get room).
 */
export function zoneLimits(zone: ZoneId, panels: readonly PanelId[]): { min: number; max: number } {
  if (panels.length === 0) return { min: 0, max: 0 };
  // The top zone is one fixed-height row (a bar), never resized.
  if (zone === 'top') return { min: TOP_BAR, max: TOP_BAR };
  let min = 0;
  let max = 0;
  for (const id of panels) {
    const p = PANELS[id];
    min = Math.max(min, isSide(zone) ? p.minW : p.minH);
    max = Math.max(max, isSide(zone) ? p.maxW : p.maxH);
  }
  return { min, max: Math.max(min, max) };
}

/** Limits from the zone's open panels (all panels if every one is collapsed). */
export function openZoneLimits(
  zone: ZoneId,
  panels: readonly PanelId[],
  collapsed: readonly PanelId[],
): { min: number; max: number } {
  const open = panels.filter((id) => !collapsed.includes(id));
  return zoneLimits(zone, open.length ? open : panels);
}

export function defaultZoneSize(
  zone: ZoneId,
  panels: readonly PanelId[],
  orientation: Orientation = 'landscape',
  screenH: number = DEFAULT_SCREEN_H,
): number {
  let size = 0;
  for (const id of panels) {
    const p = PANELS[id];
    const share = p.defaultHShare?.[orientation];
    const h = share !== undefined && zone === 'bottom' ? Math.round(share * screenH) : p.defaultH;
    size = Math.max(size, isSide(zone) ? p.defaultW : h);
  }
  const lim = zoneLimits(zone, panels);
  return clamp(size, lim.min, lim.max);
}

/**
 * The default layout (0.5.1). Landscape: palette + color left, slim tools column right, tool
 * options bar on top, Layers (later Layers + Timeline) at the bottom, about a quarter of the
 * screen (`screenH`) high. Portrait: the same, with palette | layers side by side at the bottom
 * and the color picker collapsed to its icon.
 */
export function defaultLayout(orientation: Orientation, screenH = DEFAULT_SCREEN_H): Layout {
  const zones = {} as Record<ZoneId, ZoneState>;
  for (const z of ZONE_IDS) {
    const panels = PANEL_IDS.filter((id) => PANELS[id].defaultZone[orientation] === z);
    const open = panels.filter((id) => !PANELS[id].defaultCollapsed?.includes(orientation));
    zones[z] = {
      size: defaultZoneSize(z, open.length ? open : panels, orientation, screenH),
      panels,
      active: open[0] ?? panels[0] ?? null,
    };
  }
  const collapsed = PANEL_IDS.filter((id) => PANELS[id].defaultCollapsed?.includes(orientation));
  return { zones, floating: [], collapsed, stripWidth: STRIP_DEFAULT };
}

/** Default floating panel height: tall enough to show a panel's main content. */
const FLOAT_DEFAULT_H = 480;

/** Default floating rectangle for a panel: its default size, centred in the workspace. */
export function defaultFloat(id: PanelId, ws: Size): FloatState {
  const p = PANELS[id];
  const w = Math.min(p.defaultW, ws.w);
  const h = Math.min(Math.max(p.defaultH, FLOAT_DEFAULT_H), ws.h);
  return { id, x: Math.round((ws.w - w) / 2), y: Math.round((ws.h - h) / 2), w, h };
}

/** Keeps a floating panel fully inside the workspace (pulls it back after rotation/resize). */
export function clampFloat(f: FloatState, ws: Size): FloatState {
  const p = PANELS[f.id];
  const w = Math.max(1, Math.min(clamp(f.w, p.minW, p.maxW), ws.w));
  const h = Math.max(1, Math.min(clamp(f.h, HEADER, Math.max(p.maxH, 640)), ws.h));
  const x = clamp(f.x, 0, Math.max(0, ws.w - w));
  const y = clamp(f.y, 0, Math.max(0, ws.h - h));
  if (x === f.x && y === f.y && w === f.w && h === f.h) return f;
  return { id: f.id, x, y, w, h };
}

/** Snaps a floating panel to workspace edges within SNAP px, then keeps it on screen. */
export function snapFloat(f: FloatState, ws: Size): FloatState {
  let { x, y } = f;
  if (x < SNAP) x = 0;
  else if (ws.w - (x + f.w) < SNAP) x = ws.w - f.w;
  if (y < SNAP) y = 0;
  else if (ws.h - (y + f.h) < SNAP) y = ws.h - f.h;
  return clampFloat({ ...f, x: Math.round(x), y: Math.round(y) }, ws);
}

export function clampToWorkspace(layout: Layout, ws: Size): Layout {
  let changed = false;
  const floating = layout.floating.map((f) => {
    const c = clampFloat(f, ws);
    if (c !== f) changed = true;
    return c;
  });
  return changed ? { ...layout, floating } : layout;
}

export type PanelPlace = { kind: 'zone'; zone: ZoneId } | { kind: 'float'; float: FloatState };

export function findPanel(layout: Layout, id: PanelId): PanelPlace | null {
  for (const z of ZONE_IDS)
    if (layout.zones[z].panels.includes(id)) return { kind: 'zone', zone: z };
  const f = layout.floating.find((x) => x.id === id);
  return f ? { kind: 'float', float: f } : null;
}

function withoutPanel(layout: Layout, id: PanelId): Layout {
  const zones = { ...layout.zones };
  for (const z of ZONE_IDS) {
    const zs = zones[z];
    if (!zs.panels.includes(id)) continue;
    const panels = zs.panels.filter((p) => p !== id);
    zones[z] = { ...zs, panels, active: zs.active === id ? (panels[0] ?? null) : zs.active };
  }
  return { ...layout, zones, floating: layout.floating.filter((f) => f.id !== id) };
}

export interface LayoutContext {
  orientation: Orientation;
  /** Workspace size (area below the top bars) in CSS px. */
  workspace: Size;
  minCanvas: number;
  /** Screen height (CSS px) for screen-relative default sizes; DEFAULT_SCREEN_H if unknown. */
  screenH?: number;
}

export type LayoutAction =
  | { type: 'dock'; id: PanelId; zone: ZoneId; index?: number }
  | { type: 'float'; id: PanelId; x?: number; y?: number; w?: number; h?: number }
  | { type: 'resizeZone'; zone: ZoneId; size: number }
  | { type: 'resetZoneSize'; zone: ZoneId }
  | { type: 'resizeFloat'; id: PanelId; w: number; h: number }
  | { type: 'collapse'; id: PanelId; collapsed: boolean }
  /** Replaces the whole collapsed list (collapse/expand all). */
  | { type: 'setCollapsed'; ids: readonly PanelId[] }
  | { type: 'activate'; id: PanelId }
  /** Width of the collapsed-icon strip on the left/right edges (clamped). */
  | { type: 'resizeStrip'; size: number }
  | { type: 'resetStrip' }
  | { type: 'reset'; screenH?: number };

/** Largest size a zone may take so the canvas keeps its minimum area. */
export function maxZoneSize(layout: Layout, zone: ZoneId, ctx: LayoutContext): number {
  const r = resolveLayout(layout, ctx.workspace, ctx.minCanvas);
  if (zone === 'top') return TOP_BAR;
  if (zone === 'bottom') return ctx.workspace.h - ctx.minCanvas - r.zones.top.size;
  const other = zone === 'left' ? 'right' : 'left';
  return ctx.workspace.w - ctx.minCanvas - r.zones[other].size;
}

export function layoutReducer(layout: Layout, action: LayoutAction, ctx: LayoutContext): Layout {
  switch (action.type) {
    case 'dock': {
      if (!canDock(action.id, action.zone)) return layout;
      const place = findPanel(layout, action.id);
      if (place?.kind === 'zone' && place.zone === action.zone && action.index === undefined) {
        return layout;
      }
      const base = withoutPanel(layout, action.id);
      const zs = base.zones[action.zone];
      const panels = [...zs.panels];
      const index = clamp(action.index ?? panels.length, 0, panels.length);
      panels.splice(index, 0, action.id);
      const lim = openZoneLimits(action.zone, panels, base.collapsed);
      const size =
        zs.panels.length === 0
          ? defaultZoneSize(action.zone, panels, ctx.orientation, ctx.screenH)
          : clamp(zs.size, lim.min, lim.max);
      return {
        ...base,
        zones: { ...base.zones, [action.zone]: { size, panels, active: action.id } },
      };
    }
    case 'float': {
      const place = findPanel(layout, action.id);
      const prev = place?.kind === 'float' ? place.float : defaultFloat(action.id, ctx.workspace);
      const f = snapFloat(
        {
          id: action.id,
          x: action.x ?? prev.x,
          y: action.y ?? prev.y,
          w: action.w ?? prev.w,
          h: action.h ?? prev.h,
        },
        ctx.workspace,
      );
      const base = withoutPanel(layout, action.id);
      return { ...base, floating: [...base.floating, f] };
    }
    case 'resizeZone': {
      const zs = layout.zones[action.zone];
      if (zs.panels.length === 0 || !Number.isFinite(action.size)) return layout;
      const lim = openZoneLimits(action.zone, zs.panels, layout.collapsed);
      const max = Math.max(lim.min, Math.min(lim.max, maxZoneSize(layout, action.zone, ctx)));
      const size = Math.round(clamp(action.size, lim.min, max));
      if (size === zs.size) return layout;
      return { ...layout, zones: { ...layout.zones, [action.zone]: { ...zs, size } } };
    }
    case 'resetZoneSize': {
      const zs = layout.zones[action.zone];
      const size = defaultZoneSize(action.zone, zs.panels, ctx.orientation, ctx.screenH);
      return { ...layout, zones: { ...layout.zones, [action.zone]: { ...zs, size } } };
    }
    case 'resizeFloat': {
      const floating = layout.floating.map((f) =>
        f.id === action.id ? clampFloat({ ...f, w: action.w, h: action.h }, ctx.workspace) : f,
      );
      return { ...layout, floating };
    }
    case 'collapse': {
      const has = layout.collapsed.includes(action.id);
      if (has === action.collapsed) return layout;
      const collapsed = action.collapsed
        ? [...layout.collapsed, action.id]
        : layout.collapsed.filter((id) => id !== action.id);
      return { ...layout, collapsed };
    }
    case 'setCollapsed': {
      const collapsed = PANEL_IDS.filter((id) => action.ids.includes(id));
      const same =
        collapsed.length === layout.collapsed.length &&
        collapsed.every((id) => layout.collapsed.includes(id));
      return same ? layout : { ...layout, collapsed };
    }
    case 'activate': {
      const place = findPanel(layout, action.id);
      if (place?.kind !== 'zone') return layout;
      const zs = layout.zones[place.zone];
      if (zs.active === action.id) return layout;
      return {
        ...layout,
        zones: { ...layout.zones, [place.zone]: { ...zs, active: action.id } },
      };
    }
    case 'resizeStrip': {
      if (!Number.isFinite(action.size)) return layout;
      const stripWidth = clampStripWidth(action.size);
      return stripWidth === layout.stripWidth ? layout : { ...layout, stripWidth };
    }
    case 'resetStrip':
      return layout.stripWidth === STRIP_DEFAULT
        ? layout
        : { ...layout, stripWidth: STRIP_DEFAULT };
    case 'reset':
      return defaultLayout(ctx.orientation, action.screenH ?? ctx.screenH);
  }
}

const finite = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, -MAX_COORD, MAX_COORD) : fallback;

/** Reads at most MAX_LIST known, unique panel ids from an untrusted value. */
function readIds(v: unknown, seen: Set<PanelId>): PanelId[] {
  if (!Array.isArray(v)) return [];
  const out: PanelId[] = [];
  for (const item of v.slice(0, MAX_LIST)) {
    if (isPanelId(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Turns an untrusted stored value into a valid Layout: unknown or duplicate ids are dropped,
 * lists are capped, numbers are checked and clamped, and missing panels go back to their
 * default place. Anything unusable gives the default layout.
 */
export function sanitizeLayout(
  raw: unknown,
  orientation: Orientation,
  screenH = DEFAULT_SCREEN_H,
): Layout {
  const def = defaultLayout(orientation, screenH);
  if (!isObject(raw) || !isObject(raw.zones)) return def;
  const collapsed = readIds(raw.collapsed, new Set());
  const seen = new Set<PanelId>();
  const zones = {} as Record<ZoneId, ZoneState>;
  for (const z of ZONE_IDS) {
    const rz = raw.zones[z];
    const panels = isObject(rz)
      ? readIds(
          Array.isArray(rz.panels)
            ? rz.panels.filter((id) => !isPanelId(id) || canDock(id, z))
            : [],
          seen,
        )
      : [];
    const lim = openZoneLimits(z, panels, collapsed);
    const size = isObject(rz)
      ? clamp(Math.round(finite(rz.size, def.zones[z].size)), lim.min, lim.max)
      : 0;
    const active = isObject(rz) && isPanelId(rz.active) && panels.includes(rz.active);
    zones[z] = {
      size: panels.length ? size : 0,
      panels,
      active: active ? (rz.active as PanelId) : (panels[0] ?? null),
    };
  }
  const floating: FloatState[] = [];
  if (Array.isArray(raw.floating)) {
    for (const f of raw.floating.slice(0, MAX_FLOATING)) {
      if (!isObject(f) || !isPanelId(f.id) || seen.has(f.id)) continue;
      seen.add(f.id);
      const p = PANELS[f.id];
      floating.push({
        id: f.id,
        x: Math.round(finite(f.x, 0)),
        y: Math.round(finite(f.y, 0)),
        w: Math.round(clamp(finite(f.w, p.defaultW), p.minW, p.maxW)),
        h: Math.round(clamp(finite(f.h, p.defaultH), HEADER, Math.max(p.maxH, 640))),
      });
    }
  }
  const layout: Layout = {
    zones,
    floating,
    collapsed,
    stripWidth: sanitizeStripWidth(raw.stripWidth),
  };
  // Re-add panels that are missing (new in this version, or dropped as invalid).
  let out = layout;
  for (const id of PANEL_IDS) {
    if (!seen.has(id)) {
      out = layoutReducer(
        out,
        { type: 'dock', id, zone: PANELS[id].defaultZone[orientation] },
        { orientation, workspace: { w: 0, h: 0 }, minCanvas: 0, screenH },
      );
      // A new panel that starts as an icon also arrives as one (e.g. Preview in 0.6.0).
      if (PANELS[id].defaultCollapsed?.includes(orientation) && !out.collapsed.includes(id)) {
        out = { ...out, collapsed: [...out.collapsed, id] };
      }
    }
  }
  return out;
}

export interface ResolvedZone {
  id: ZoneId;
  /** Size on screen now (may be smaller than the saved size). */
  size: number;
  expanded: PanelId[];
  collapsed: PanelId[];
  active: PanelId | null;
  /** Panels shown as tabs because they do not fit next to each other. */
  tabs: boolean;
}

export interface ResolvedLayout {
  zones: Record<ZoneId, ResolvedZone>;
  /** Floating panels, kept fully inside the workspace. */
  floating: FloatState[];
  /** Panels collapsed only because the screen is too small (not saved). */
  autoCollapsed: PanelId[];
  isCollapsed: (id: PanelId) => boolean;
}

/**
 * Fits a layout to the workspace. The canvas minimum area wins: zones shrink to their minimum,
 * then the lowest-priority panels collapse to icons. Collapsed panels stay reachable through
 * their icon (zone strip or floating icon). The saved layout is not changed.
 */
export function resolveLayout(layout: Layout, ws: Size, minCanvas: number): ResolvedLayout {
  const userCollapsed = new Set(layout.collapsed);
  const auto = new Set<PanelId>();
  const isCollapsed = (id: PanelId) => userCollapsed.has(id) || auto.has(id);
  const sizes = { left: 0, right: 0, bottom: 0, top: 0 } as Record<ZoneId, number>;
  const mins = { left: 0, right: 0, bottom: 0, top: 0 } as Record<ZoneId, number>;

  const sizeZones = () => {
    for (const z of ZONE_IDS) {
      const zs = layout.zones[z];
      const expanded = zs.panels.filter((id) => !isCollapsed(id));
      if (expanded.length === 0) {
        // Left/right edge strips have the user's width; they shrink to STRIP_MIN if space runs out.
        const strip = isSide(z) ? clampStripWidth(layout.stripWidth) : STRIP;
        sizes[z] = zs.panels.length ? strip : 0;
        mins[z] = zs.panels.length ? STRIP : 0;
        continue;
      }
      const lim = zoneLimits(z, expanded);
      sizes[z] = clamp(zs.size, lim.min, lim.max);
      mins[z] = lim.min;
    }
  };

  const fit = (zones: readonly ZoneId[], room: number) => {
    for (let guard = 0; guard <= PANEL_IDS.length; guard++) {
      sizeZones();
      let need = minCanvas - (room - zones.reduce((s, z) => s + sizes[z], 0));
      if (need <= 0) return;
      for (const z of zones) {
        const take = Math.min(sizes[z] - mins[z], need);
        sizes[z] -= take;
        need -= take;
      }
      if (need <= 0) return;
      let victim: PanelId | null = null;
      for (const z of zones) {
        for (const id of layout.zones[z].panels) {
          if (isCollapsed(id)) continue;
          if (victim === null || PANELS[id].priority < PANELS[victim].priority) victim = id;
        }
      }
      if (victim === null) return;
      auto.add(victim);
    }
  };

  fit(['right', 'left'], ws.w);
  fit(['bottom', 'top'], ws.h);
  // Re-apply shrinking with the final collapse set.
  const shrink = (zones: readonly ZoneId[], room: number) => {
    let need = minCanvas - (room - zones.reduce((s, z) => s + sizes[z], 0));
    for (const z of zones) {
      if (need <= 0) break;
      const take = Math.min(sizes[z] - mins[z], need);
      sizes[z] -= take;
      need -= take;
    }
  };
  sizeZones();
  shrink(['right', 'left'], ws.w);
  shrink(['bottom', 'top'], ws.h);

  const zones = {} as Record<ZoneId, ResolvedZone>;
  for (const z of ZONE_IDS) {
    const zs = layout.zones[z];
    const expanded = zs.panels.filter((id) => !isCollapsed(id));
    const collapsed = zs.panels.filter((id) => isCollapsed(id));
    let tabs = false;
    if (expanded.length > 1) {
      if (isSide(z)) {
        const need = expanded.reduce((s, id) => s + PANELS[id].minH + HEADER, 0);
        tabs = need + (collapsed.length ? STRIP : 0) > ws.h;
      } else if (z === 'bottom') {
        const room = ws.w - sizes.left - sizes.right - (collapsed.length ? STRIP : 0);
        tabs = expanded.reduce((s, id) => s + PANELS[id].minW, 0) > room;
      }
    }
    const active = zs.active && expanded.includes(zs.active) ? zs.active : (expanded[0] ?? null);
    zones[z] = { id: z, size: sizes[z], expanded, collapsed, active, tabs };
  }
  return {
    zones,
    floating: layout.floating.map((f) => clampFloat(f, ws)),
    autoCollapsed: [...auto],
    isCollapsed,
  };
}
