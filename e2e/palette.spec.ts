import { test, type Page } from '@playwright/test';
import { collectErrors, expect, hook, openApp, spriteToClient } from './helpers';

/** Packed straight RGBA of an opaque "rrggbb". */
const rgb = (hex: string) =>
  (0xff000000 |
    (parseInt(hex.slice(4, 6), 16) << 16) |
    (parseInt(hex.slice(2, 4), 16) << 8) |
    parseInt(hex.slice(0, 2), 16)) >>>
  0;

/** Click on palette swatch `i` (44 px cells, 4 px gaps). */
async function tapSwatch(page: Page, i: number, dbl = false) {
  const grid = page.locator('canvas.swatch-grid');
  await grid.scrollIntoViewIfNeeded();
  const b = (await grid.boundingBox())!;
  const cols = Math.max(1, Math.floor((b.width + 4) / 48));
  const x = b.x + (i % cols) * 48 + 22;
  const y = b.y + Math.floor(i / cols) * 48 + 22;
  if (dbl) await page.mouse.dblclick(x, y);
  else await page.mouse.click(x, y);
}

async function paintPixel(page: Page, x: number, y: number) {
  const p = await spriteToClient(page, x, y);
  await page.mouse.click(p.x, p.y);
}

const paletteMenu = (page: Page, item: string) =>
  page
    .getByRole('button', { name: 'Palette menu' })
    .click()
    .then(() => page.getByRole('menu').getByRole('button', { name: item }).click());

test('built-in library: add Endesga 32 and draw with it', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  // The library is in the palette menu (the panel keeps only the most used actions visible).
  await page.getByRole('button', { name: 'Palette menu' }).click();
  await page.getByRole('button', { name: 'Palette library…' }).click();
  await page.getByRole('searchbox').fill('endesga');
  const row = page.locator('[data-palette="endesga-32"]');
  await expect(row).toContainText('ENDESGA');
  await expect(row).toContainText('Licence');
  await row.getByRole('button', { name: 'Add', exact: true }).click();
  const pals = await hook(page, (h) => ({ list: h.palettes(), active: h.activePalette() }));
  expect(pals.list[pals.active]!.name).toBe('Endesga 32');
  expect(pals.list[pals.active]!.colors).toHaveLength(32);
  await tapSwatch(page, 0);
  expect(await hook(page, (h) => h.primary())).toBe(rgb('be4a2f'));
  await paintPixel(page, 4, 4);
  const px = await hook(page, (h) => h.pixels());
  expect(px[4 * 32 + 4]).toBe(rgb('be4a2f'));
  expect(errors).toEqual([]);
});

test('Lospec hex, Indexed mode, editing a palette entry recolors the drawing; save -> open identical', async ({
  page,
  browser,
}, testInfo) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await openApp(page);
  await paletteMenu(page, '.hex text');
  await page.getByRole('dialog').getByRole('textbox').first().fill('ff0000\n00ff00\n0000ff\n');
  await page.getByRole('button', { name: 'Add as new palette' }).click();
  expect(await hook(page, (h) => h.palettes().length)).toBe(2);

  await paletteMenu(page, 'Color mode…');
  await page.getByRole('radio', { name: 'Indexed' }).click();
  await page.getByRole('button', { name: 'Convert' }).click();
  await expect.poll(() => hook(page, (h) => h.colorMode())).toBe('indexed');

  await tapSwatch(page, 1); // green
  await paintPixel(page, 2, 3);
  const i = 3 * 32 + 2;
  expect((await hook(page, (h) => h.pixels()))[i]).toBe(rgb('00ff00'));
  expect((await hook(page, (h) => h.indices()))![i]).toBe(1);

  // Edit entry 1: every pixel using it changes.
  await tapSwatch(page, 1, true);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('#8000ff');
  await dialog.getByRole('button', { name: 'OK' }).click();
  expect((await hook(page, (h) => h.pixels()))[i]).toBe(rgb('8000ff'));

  // Save and open in a fresh profile ("private tab").
  await page.keyboard.press('Control+s');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download' }).click(),
  ]);
  const file = testInfo.outputPath('indexed.pixelpad');
  await download.saveAs(file);
  const before = await hook(page, (h) => ({
    mode: h.colorMode(),
    palettes: h.palettes(),
    active: h.activePalette(),
    pixels: h.pixels(),
    indices: h.indices(),
  }));
  const fresh = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 1280, height: 800 },
  });
  const page2 = await fresh.newPage();
  await openApp(page2);
  const [chooser] = await Promise.all([
    page2.waitForEvent('filechooser'),
    page2.getByRole('button', { name: 'Open project file' }).click(),
  ]);
  await chooser.setFiles(file);
  await page2.waitForFunction(() => window.__pixelpad.docCount() === 2);
  const after = await hook(page2, (h) => ({
    mode: h.colorMode(),
    palettes: h.palettes(),
    active: h.activePalette(),
    pixels: h.pixels(),
    indices: h.indices(),
  }));
  expect(after).toEqual(before);
  await fresh.close();
  expect(errors).toEqual([]);
});

test('extract 16 colors from an image and draw with the new palette', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  await paletteMenu(page, 'Extract palette from image…');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose image…' }).click(),
  ]);
  await chooser.setFiles('e2e/fixtures/semi.png');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Method').selectOption('kmeans');
  await expect(
    dialog
      .getByRole('listbox', { name: /Extracted colors/ })
      .getByRole('option')
      .first(),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Add as new palette' }).click();
  const pals = await hook(page, (h) => ({ list: h.palettes(), active: h.activePalette() }));
  expect(pals.list).toHaveLength(2);
  const colors = pals.list[pals.active]!.colors;
  expect(colors.length).toBeGreaterThan(1);
  expect(colors.length).toBeLessThanOrEqual(16);
  await tapSwatch(page, 0);
  await paintPixel(page, 1, 1);
  expect(colors).toContain(await hook(page, (h) => h.primary()));
  expect(errors).toEqual([]);
});
