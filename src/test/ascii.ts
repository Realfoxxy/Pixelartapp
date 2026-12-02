import { createImage, type PixelImage } from '../core/image';
import { packRgba } from '../core/color';

/** Test palette for ASCII fixtures: '.' = transparent. */
export const C = {
  '.': 0,
  '#': packRgba(0, 0, 0, 255),
  r: packRgba(255, 0, 0, 255),
  g: packRgba(0, 255, 0, 255),
  b: packRgba(0, 0, 255, 255),
  w: packRgba(255, 255, 255, 255),
  h: packRgba(255, 0, 0, 128),
} as const;
export type Ch = keyof typeof C;

/** Image from rows of palette characters. */
export function fromAscii(rows: string[]): PixelImage {
  const img = createImage(rows[0]!.length, rows.length);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c = C[ch as Ch];
      if (c === undefined) throw new Error(`unknown fixture char ${ch}`);
      img.pixels[y * img.width + x] = c;
    }),
  );
  return img;
}

/** Rows of palette characters ('?' for colors not in the palette). */
export function toAscii(img: PixelImage): string[] {
  const rev = new Map<number, string>(Object.entries(C).map(([k, v]) => [v, k]));
  const rows: string[] = [];
  for (let y = 0; y < img.height; y++) {
    let r = '';
    for (let x = 0; x < img.width; x++) r += rev.get(img.pixels[y * img.width + x]!) ?? '?';
    rows.push(r);
  }
  return rows;
}

/** Points plotted by a callback-style rasterizer, as "x,y" strings in order. */
export function collect(fn: (plot: (x: number, y: number) => void) => void): [number, number][] {
  const pts: [number, number][] = [];
  fn((x, y) => pts.push([x, y]));
  return pts;
}

/** Rows ("#" = plotted) of a w x h grid from a list of points. */
export function grid(w: number, h: number, pts: Iterable<[number, number]>): string[] {
  const g = Array.from({ length: h }, () => Array<string>(w).fill('.'));
  for (const [x, y] of pts) if (x >= 0 && y >= 0 && x < w && y < h) g[y]![x] = '#';
  return g.map((r) => r.join(''));
}
