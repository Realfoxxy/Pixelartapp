import type { StringKey } from '../../i18n';

/**
 * Panel registry (pure data, no React). Every panel of the app is listed here; the layout
 * system places it. Later phases add their panels here instead of adding fixed DOM.
 * Components and icons are mapped in panels.tsx.
 */
export const PANEL_IDS = ['tools', 'toolOptions', 'color', 'layers'] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const ZONE_IDS = ['left', 'right', 'bottom'] as const;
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
}

export const PANELS: Readonly<Record<PanelId, PanelSpec>> = {
  tools: {
    id: 'tools',
    titleKey: 'panel.tools',
    minW: 56,
    maxW: 160,
    minH: 104,
    maxH: 240,
    defaultW: 104,
    defaultH: 112,
    priority: 100,
    defaultZone: { landscape: 'left', portrait: 'left' },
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
    defaultZone: { landscape: 'bottom', portrait: 'bottom' },
  },
  color: {
    id: 'color',
    titleKey: 'panel.color',
    minW: 200,
    maxW: 420,
    minH: 160,
    maxH: 520,
    defaultW: 240,
    defaultH: 320,
    priority: 50,
    defaultZone: { landscape: 'right', portrait: 'bottom' },
  },
  layers: {
    id: 'layers',
    titleKey: 'panel.layers',
    minW: 200,
    maxW: 420,
    minH: 160,
    maxH: 560,
    defaultW: 240,
    defaultH: 300,
    priority: 60,
    defaultZone: { landscape: 'right', portrait: 'bottom' },
  },
};

export const isPanelId = (v: unknown): v is PanelId =>
  typeof v === 'string' && (PANEL_IDS as readonly string[]).includes(v);

/** Collapsible panel sections whose open/closed state is saved. */
export const SECTION_IDS = ['color.picker', 'color.sliders', 'color.palette'] as const;
export type SectionId = (typeof SECTION_IDS)[number];
