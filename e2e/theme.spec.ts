import { test, type Page } from '@playwright/test';
import {
  canvasCenter,
  collectErrors,
  expect,
  hook,
  openApp,
  paintedCount,
  Touchscreen,
} from './helpers';

/**
 * Every non-canvas element's computed colours (text, background, borders, outline, shadows,
 * gradients, SVG fill/stroke): returns the ones that are bluish (hue 170°–270°, saturated).
 * Canvas content (sprite, swatches, colour picker) is never themed and is not checked.
 */
function blueColours(page: Page) {
  return page.evaluate(() => {
    const props = [
      'color',
      'background-color',
      'background-image',
      'border-top-color',
      'border-right-color',
      'border-bottom-color',
      'border-left-color',
      'outline-color',
      'box-shadow',
      'text-decoration-color',
      'caret-color',
      'fill',
      'stroke',
    ];
    const isBlue = (r: number, g: number, b: number) => {
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      if (d < 12 || max !== b) return false;
      const h = 60 * ((r - g) / d + 4);
      return h >= 170 && h <= 270 && d / max >= 0.12;
    };
    const bad: string[] = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el instanceof HTMLCanvasElement) continue;
      const cs = getComputedStyle(el);
      for (const p of props) {
        const v = cs.getPropertyValue(p);
        for (const m of v.matchAll(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/g)) {
          if (m[4] !== undefined && Number(m[4]) === 0) continue;
          if (isBlue(Number(m[1]), Number(m[2]), Number(m[3]))) {
            bad.push(`${el.tagName}.${el.className} ${p}: ${m[0]}`);
          }
        }
      }
    }
    return bad;
  });
}

const zoneBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-zone], canvas.canvas')].map((e) => {
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round).join(',');
    }),
  );

async function chooseTheme(page: Page, label: 'Classic' | 'Dark') {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Theme' }).selectOption({ label });
}

test('Classic theme: no blue in the UI, kept after reload, layout untouched, drawing works', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  // The app starts in Classic (since 0.3.3).
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('classic');
  expect(await blueColours(page)).toEqual([]);
  const classicBoxes = await zoneBoxes(page);
  // Dark (the original look, unchanged: blue accent) applies at once, same layout.
  await chooseTheme(page, 'Dark');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();
  expect((await blueColours(page)).length).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  const before = await zoneBoxes(page);
  expect(before).toEqual(classicBoxes);
  // A choice of Dark survives a reload (the one-time switch to Classic never repeats).
  await page.reload();
  await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();

  await chooseTheme(page, 'Classic');
  // Applies at once, no reload; the open Settings dialog is checked too.
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('classic');
  expect(await blueColours(page)).toEqual([]);
  await expect(page.getByRole('dialog')).toContainText('Classic');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await blueColours(page)).toEqual([]);
  expect(await zoneBoxes(page)).toEqual(before);

  // Font and touch targets.
  const font = await page.evaluate(() => getComputedStyle(document.body).fontSize);
  expect(font).toBe('11px');
  const small = await page.evaluate(
    () =>
      [...document.querySelectorAll('.btn')]
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44)).length,
  );
  expect(small).toBe(0);
  // Never the word "Windows".
  expect(await page.evaluate(() => document.body.innerText.toLowerCase())).not.toContain('windows');

  await page.reload();
  await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('classic');
  expect(await blueColours(page)).toEqual([]);

  const ts = await Touchscreen.create(page);
  const c = await canvasCenter(page);
  await ts.start(c);
  await ts.drag([c], [{ x: c.x + 120, y: c.y + 60 }]);
  await ts.end();
  expect(await paintedCount(page)).toBeGreaterThan(3);
  expect(await hook(page, (h) => h.undoCount())).toBe(1);

  // Back to Dark: the original look returns at once.
  await chooseTheme(page, 'Dark');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();
  expect(errors).toEqual([]);
});
