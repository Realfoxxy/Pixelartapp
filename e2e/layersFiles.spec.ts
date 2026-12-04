import { writeFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import { PROJECT_V3_BASE64 } from '../src/storage/projectFixture';
import { collectErrors, expect, hook, openApp, spriteToClient } from './helpers';

/** Use the download fallback: Playwright cannot drive the native "Save as" picker. */
async function withoutSavePicker(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
}

async function openProject(page: Page, file: string) {
  const n = await hook(page, (h) => h.docCount());
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open project file' }).click(),
  ]);
  await chooser.setFiles(file);
  await page.waitForFunction((k) => window.__pixelpad.docCount() === k + 1, n);
}

async function stroke(page: Page, a: [number, number], b: [number, number]) {
  const p = await spriteToClient(page, ...a);
  const q = await spriteToClient(page, ...b);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 6 });
  await page.mouse.up();
}

// The whole Layers panel: in the bottom dock its toolbar, opacity and blend sit in the header.
const panel = (page: Page) => page.locator('[data-panel="layers"]');

test('a .pixelpad with groups and blend modes opens identical in a fresh profile; a 0.4.x file still opens', async ({
  page,
  browser,
}, testInfo) => {
  const errors = collectErrors(page);
  await withoutSavePicker(page);
  await openApp(page);
  await stroke(page, [1, 1], [20, 20]);
  await page.keyboard.press('Shift+N');
  await stroke(page, [1, 20], [20, 1]);
  await panel(page).locator('.layer-blend select').selectOption('difference');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Shift+G'); // put it into a group
  await panel(page).getByLabel('Opacity').fill('60');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Shift+N'); // a hidden, locked layer above
  await stroke(page, [5, 5], [6, 25]);
  await page.keyboard.press('Shift+V');
  await page.keyboard.press('Alt+L');
  const before = await hook(page, (h) => ({ layers: h.layers(), flat: h.flatPixels() }));
  expect(before.layers.map((l) => l.type)).toEqual(['normal', 'normal', 'group', 'normal']);

  await page.keyboard.press('Control+s');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download' }).click(),
  ]);
  const file = testInfo.outputPath('layers.pixelpad');
  await download.saveAs(file);

  const fresh = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 1280, height: 800 },
    hasTouch: true,
  });
  const page2 = await fresh.newPage();
  const errors2 = collectErrors(page2);
  await openApp(page2);
  await openProject(page2, file);
  const after = await hook(page2, (h) => ({ layers: h.layers(), flat: h.flatPixels() }));
  expect(after).toEqual(before);
  expect(await hook(page2, (h) => h.gpuPixels())).toEqual(after.flat);

  // A file saved by 0.4.x (schema 3) opens as normal layers.
  const old = testInfo.outputPath('old.pixelpad');
  writeFileSync(old, Buffer.from(PROJECT_V3_BASE64, 'base64'));
  await openProject(page2, old);
  const oldLayers = await hook(page2, (h) => h.layers());
  expect(oldLayers.map((l) => [l.name, l.type, l.blendMode])).toEqual([
    ['Body', 'normal', 'normal'],
    ['FX', 'normal', 'normal'],
  ]);
  expect(errors2).toEqual([]);
  expect(errors).toEqual([]);
  await fresh.close();
});

test('extract a palette, keep the photo as a reference layer, pick from it; it is never exported', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  await page.getByRole('button', { name: 'Palette menu' }).click();
  await page.getByRole('menu').getByRole('button', { name: 'Extract palette from image…' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose image…' }).click(),
  ]);
  await chooser.setFiles('e2e/fixtures/solid.jpg');
  const dialog = page.getByRole('dialog');
  await expect(
    dialog
      .getByRole('listbox', { name: /Extracted colors/ })
      .getByRole('option')
      .first(),
  ).toBeVisible();
  await dialog.getByLabel('Keep as reference layer').check();
  await dialog.getByRole('button', { name: 'Add as new palette' }).click();
  const layers = await hook(page, (h) => h.layers());
  expect(layers.map((l) => l.type)).toEqual(['reference', 'normal']);
  expect(await hook(page, (h) => h.activeLayerName())).toBe('solid');

  // The export (flattened image) does not contain it; the screen shows it.
  expect((await hook(page, (h) => h.flatPixels())).every((p) => p === 0)).toBe(true);

  // Eyedropper "Merged + reference" picks the photo's color.
  await page.keyboard.press('i');
  await page.getByRole('button', { name: 'Merged + reference' }).click();
  const p = await spriteToClient(page, 16, 16);
  await page.mouse.click(p.x, p.y);
  const picked = await hook(page, (h) => h.primary());
  expect(picked >>> 24).toBe(255);
  // "Merged" (without references) sees nothing there.
  await page.getByRole('button', { name: 'Merged image' }).click();
  await page.mouse.click(p.x, p.y);
  expect(await hook(page, (h) => h.primary())).toBe(0);

  // Drawing tools move it instead of drawing; one undo step.
  await page.keyboard.press('b');
  const undo = await hook(page, (h) => h.undoCount());
  const q = await spriteToClient(page, 20, 16);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 4 });
  await page.mouse.up();
  expect(await hook(page, (h) => h.undoCount())).toBe(undo + 1);
  expect((await hook(page, (h) => h.flatPixels())).every((v) => v === 0)).toBe(true);
  expect(errors).toEqual([]);
});
