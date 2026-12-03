/**
 * UI themes (chrome only: the canvas, pixel colours and colour swatches are never themed).
 * 'default' is the original dark look (shown as "Dark"; the stored id stays 'default' so saved
 * settings keep working); 'classic' is the grey and beige look.
 */
export const THEMES = ['default', 'classic'] as const;
export type Theme = (typeof THEMES)[number];

/** The theme the app starts with (new installs, and invalid stored values). Since 0.3.3. */
export const STARTING_THEME: Theme = 'classic';

/** Untrusted stored value: a known theme, anything else is the starting theme. */
export function sanitizeTheme(v: unknown): Theme {
  return (THEMES as readonly unknown[]).includes(v) ? (v as Theme) : STARTING_THEME;
}

/**
 * Sets the theme on the document root (`data-theme`); CSS does the rest, no reload. The dark
 * look is the plain stylesheet (no attribute); index.html starts with data-theme="classic" so
 * the first paint already matches the starting theme.
 */
export function applyTheme(theme: Theme, root: { dataset: DOMStringMap }): void {
  if (theme === 'default') delete root.dataset.theme;
  else root.dataset.theme = theme;
}

/** WCAG 2.x relative luminance of "#rrggbb". */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** WCAG contrast ratio of two "#rrggbb" colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * True for a bluish colour: hue 170°–270° with visible saturation. Greys and beiges (r >= g >= b
 * or nearly equal channels) are not blue.
 */
export function isBlue(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 12 || max !== b) return false;
  let h = 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  return h >= 170 && h <= 270 && d / max >= 0.12;
}
