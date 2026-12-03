/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyTheme, contrastRatio, isBlue, sanitizeTheme, STARTING_THEME } from './theme';

// Read from disk: Vitest stubs CSS imports (even ?raw) as empty strings.
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

/** Colour tokens declared in the first block whose selector is exactly `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

const hexRgb = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};

describe('theme setting', () => {
  it('unknown or hostile values fall back to the starting theme (Classic)', () => {
    expect(STARTING_THEME).toBe('classic');
    expect(sanitizeTheme('classic')).toBe('classic');
    expect(sanitizeTheme('default')).toBe('default');
    for (const bad of ['Classic', 'windows', '', null, undefined, 1, {}, ['default']]) {
      expect(sanitizeTheme(bad)).toBe('classic');
    }
  });

  it('applies by a data attribute on the root (no reload); Default removes it', () => {
    const root = { dataset: {} as DOMStringMap };
    applyTheme('classic', root);
    expect(root.dataset.theme).toBe('classic');
    applyTheme('default', root);
    expect(root.dataset.theme).toBeUndefined();
  });
});

describe('Classic theme colours (parsed from styles.css)', () => {
  const t = tokens(":root[data-theme='classic']");

  it('defines its colours as tokens, none of them blue', () => {
    expect(Object.keys(t).length).toBeGreaterThan(15);
    for (const [name, hex] of Object.entries(t)) {
      expect(isBlue(...hexRgb(hex)), `${name} ${hex}`).toBe(false);
    }
    const rgb = css.match(/:root\[data-theme='classic'\] \{[^}]*--accent-rgb:\s*([\d ]+);/)!;
    const [r, g, b] = rgb[1]!.trim().split(/\s+/).map(Number) as [number, number, number];
    expect(isBlue(r, g, b)).toBe(false);
  });

  it('text and background pairs meet WCAG AA (4.5:1)', () => {
    const pairs: [string, string][] = [
      ['--text', '--bg'],
      ['--text', '--panel'],
      ['--text', '--panel-2'],
      ['--text', '--header'],
      ['--text', '--hover'],
      ['--text', '--pressed'],
      ['--text', '--selected'],
      ['--text', '--field'],
      ['--text-dim', '--bg'],
      ['--text-dim', '--panel'],
      ['--text-dim', '--panel-2'],
      ['--text-dim', '--selected'],
      ['--danger', '--panel'],
      ['--danger', '--panel-2'],
      ['--on-accent', '--accent'],
      ['--on-accent', '--danger'],
    ];
    for (const [fg, bg] of pairs) {
      expect(contrastRatio(t[fg]!, t[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    // Borders and the focus outline stand out from their surfaces (WCAG 1.4.11: 3:1).
    expect(contrastRatio(t['--border']!, t['--panel']!)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(t['--focus']!, t['--panel']!)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(t['--focus']!, t['--bg']!)).toBeGreaterThanOrEqual(3);
  });

  it('uses only tokens and keeps the canvas unthemed', () => {
    const start = css.indexOf('/* ===== Classic theme');
    const block = css.slice(start);
    // No raw colours outside the token block, except black shadows.
    const rules = block.slice(block.indexOf('}') + 1);
    for (const m of rules.matchAll(/#[0-9a-fA-F]{3,8}\b|rgb\(([^)]*)\)/g)) {
      expect(m[0], 'raw colour in a Classic rule').toMatch(/^rgb\(0 0 0 \//);
    }
    expect(block).not.toMatch(/\.canvas|\.swatch\b|\.paint-canvas/);
    expect(block.toLowerCase()).not.toContain('windows');
  });

  it('isBlue / contrastRatio sanity', () => {
    expect(isBlue(76, 201, 240)).toBe(true); // the Default accent
    expect(isBlue(0, 0, 255)).toBe(true);
    expect(isBlue(212, 208, 200)).toBe(false);
    expect(isBlue(30, 31, 36)).toBe(false); // near-grey
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });
});
