import type { StringKey } from '../../i18n';

/**
 * Panel registry (pure data, no React). Every panel of the app is listed here; the layout
 * system places it. Later phases add their panels here instead of adding fixed DOM.
 * Components and icons are mapped in panels.tsx.
 */
export const PANEL_IDS = ['tools', 'toolOptions', 'palette', 'color', 'layers', 'preview'] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const ZONE_IDS = ['left', 'right', 'bottom', 'top'] as const;
export type ZoneId = (typeof ZONE_IDS)[number];

export type Orientation = 'landscape' | 'portrait';

export interface PanelSpec {
  id: PanelId;
  titleKey: StringKey;
  /** CSS px. Width limits apply in the left/right zones, height limits in the bottom zone. */
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  defaultW: number;
  defaultH: number;
  /** Higher = more important; when space runs out the lowest priority collapses first. */
  priority: number;
  defaultZone: Record<Orientation, ZoneId>;
  /** Starts collapsed to its icon in these orientations. */
  defaultCollapsed?: readonly Orientation[];
  /** Fits the one-row top zone (a bar). Only these panels may dock at the top. */
  bar?: boolean;
  /**
   * Bottom zone default height as a share of the screen height (else defaultH). The Layers
   * (later Layers + Timeline) dock starts at about a quarter of the screen.
   */
  defaultHShare?: Readonly<Record<Orientation, number>>;
}

export const PANELS: Readonly<Record<PanelId, PanelSpec>> = {
  tools: {
    id: 'tools',
    titleKey: 'panel.tools',
    // One 44 px column (slim) up to three columns; as a row in the top/bottom zone.
    minW: 56,
    maxW: 160,
    minH: 56,
    maxH: 240,
    defaultW: 56,
    defaultH: 112,
    priority: 100,
    defaultZone: { landscape: 'right', portrait: 'right' },
    bar: true,
  },
  toolOptions: {
    id: 'toolOptions',
    titleKey: 'panel.toolOptions',
    minW: 200,
    maxW: 420,
    minH: 100,
    maxH: 320,
    defaultW: 240,
    defaultH: 124,
    priority: 80,
    defaultZone: { landscape: 'top', portrait: 'top' },
    bar: true,
  },
  palette: {
    id: 'palette',
    titleKey: 'panel.palette',
    // 288 px = six 44 px swatches per row (plus gaps and padding).
    minW: 200,
    maxW: 420,
    minH: 160,
    maxH: 560,
    defaultW: 288,
    defaultH: 300,
    priority: 70,
    defaultZone: { landscape: 'left', portrait: 'bottom' },
  },
  color: {
    id: 'color',
    titleKey: 'panel.color',
    minW: 200,
    maxW: 420,
    minH: 160,
    maxH: 520,
    defaultW: 288,
    defaultH: 320,
    priority: 50,
    defaultZone: { landscape: 'left', portrait: 'bottom' },
    defaultCollapsed: ['portrait'],
  },
  layers: {
    id: 'layers',
    titleKey: 'panel.layers',
    // Bottom: header row (playback, frames) + frame header + at least three 48 px rows.
    minW: 200,
    maxW: 420,
    minH: 236,
    maxH: 640,
    defaultW: 240,
    defaultH: 300,
    priority: 60,
    defaultZone: { landscape: 'bottom', portrait: 'bottom' },
    defaultHShare: { landscape: 0.3, portrait: 0.35 },
  },
  preview: {
    id: 'preview',
    titleKey: 'panel.preview',
    // The animation at an integer zoom; starts as an icon (open it, or float it anywhere).
    minW: 120,
    maxW: 420,
    minH: 120,
    maxH: 480,
    defaultW: 240,
    defaultH: 240,
    priority: 30,
    defaultZone: { landscape: 'bottom', portrait: 'bottom' },
    defaultCollapsed: ['landscape', 'portrait'],
  },
};

/** Height of the top zone: one row of 44 px controls plus padding. */
export const TOP_BAR = 52;

export const isPanelId = (v: unknown): v is PanelId =>
  typeof v === 'string' && (PANEL_IDS as readonly string[]).includes(v);

/** Collapsible panel sections whose open/closed state is saved. */
export const SECTION_IDS = ['color.picker', 'color.sliders'] as const;
export type SectionId = (typeof SECTION_IDS)[number];
