import { create } from 'zustand';
import type { DocumentSession } from '../../state/documentSession';

/**
 * Swatch selection of the palette panel (UI state, not saved). It belongs to one document and
 * palette: when either changes, the selection is empty again.
 */
interface PaletteUiState {
  owner: string;
  selected: number[];
  /** Anchor for Shift+click ranges. */
  anchor: number;
  setSelected: (owner: string, selected: number[], anchor?: number) => void;
}

export const usePaletteUi = create<PaletteUiState>((set) => ({
  owner: '',
  selected: [],
  anchor: -1,
  setSelected: (owner, selected, anchor = -1) =>
    set({ owner, selected: [...new Set(selected)].sort((a, b) => a - b), anchor }),
}));

/** Identity of a document's active palette (selection owner key). */
export const paletteOwner = (doc: DocumentSession): string =>
  `${doc.id}/${doc.palette.id}/${doc.palette.colors.length}`;

/** Selected swatch indices that are valid for the document's active palette. */
export function selectedSwatches(doc: DocumentSession): number[] {
  const s = usePaletteUi.getState();
  if (s.owner !== paletteOwner(doc)) return [];
  return s.selected.filter((i) => i < doc.palette.colors.length);
}

export function clearSwatchSelection(): void {
  usePaletteUi.setState({ owner: '', selected: [], anchor: -1 });
}
