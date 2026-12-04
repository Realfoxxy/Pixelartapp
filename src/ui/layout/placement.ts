import { createContext, useContext } from 'react';
import type { PanelVariant } from './PanelFrame';
import type { ZoneId } from './registry';

/** Where the panel being rendered sits (a panel adapts: one-row bar vs wrapped panel). */
export interface Placement {
  variant: PanelVariant;
  zone: ZoneId | null;
  /** The only panel shown in its zone (it has the zone's whole width). */
  alone: boolean;
}

export const PlacementContext = createContext<Placement>({
  variant: 'docked',
  zone: null,
  alone: false,
});

export const usePlacement = (): Placement => useContext(PlacementContext);

/** A one-row bar: docked in the top or bottom zone. */
export const isBarPlacement = (p: Placement): boolean =>
  p.variant === 'docked' && (p.zone === 'top' || p.zone === 'bottom');

/** The bottom dock to itself (full width): Layers shows its wide, timeline-ready layout. */
export const isWideBottom = (p: Placement): boolean =>
  p.variant === 'docked' && p.zone === 'bottom' && p.alone;
