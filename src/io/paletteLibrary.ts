import type { Rgba } from '../core/color';
import { hexList, type PaletteMeta } from '../core/palette';

/** A palette of the built-in offline library (bundled JSON, never fetched). */
export interface LibraryPalette {
  id: string;
  name: string;
  colors: Rgba[];
  meta: PaletteMeta;
}

interface RawEntry {
  id: string;
  name: string;
  author: string;
  licence: string;
  colors: string[];
}

let cache: Promise<LibraryPalette[]> | null = null;

/** Loads the library (a separate chunk, so it does not slow the first start). */
export function loadPaletteLibrary(): Promise<LibraryPalette[]> {
  cache ??= import('./paletteLibrary.json').then((m) =>
    (m.default.palettes as RawEntry[]).map((p) => ({
      id: p.id,
      name: p.name,
      colors: hexList(p.colors.join(' ')),
      meta: {
        ...(p.author ? { author: p.author } : {}),
        licence: p.licence,
        source: 'PixelPad library',
      },
    })),
  );
  return cache;
}

/** Library search: case-insensitive match on name or author. */
export function filterLibrary(
  list: readonly LibraryPalette[],
  query: string,
  favorites: readonly string[],
  onlyFavorites: boolean,
): LibraryPalette[] {
  const q = query.trim().toLocaleLowerCase();
  const fav = new Set(favorites);
  return list
    .filter((p) => !onlyFavorites || fav.has(p.id))
    .filter(
      (p) =>
        !q ||
        p.name.toLocaleLowerCase().includes(q) ||
        (p.meta.author ?? '').toLocaleLowerCase().includes(q) ||
        String(p.colors.length) === q,
    )
    .sort((a, b) => Number(fav.has(b.id)) - Number(fav.has(a.id)));
}
