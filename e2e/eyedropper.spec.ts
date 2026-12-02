import { test } from '@playwright/test';
import { expect, hook, openApp, spriteToClient, Touchscreen } from './helpers';

test('hold Alt to pick a color, release to return to the pencil', async ({ page }) => {
  await openApp(page);
  const p = await spriteToClient(page, 4, 4);
  await page.mouse.click(p.x, p.y); // black dot
  await page.getByLabel('Hex').fill('#3366ff80');
  await page.getByLabel('Hex').press('Enter');
  await page.mouse.move(0, 0);
  await page.keyboard.down('Alt');
  expect(await hook(page, (h) => h.tool())).toBe('eyedropper');
  await page.mouse.click(p.x, p.y);
  expect((await hook(page, (h) => h.primary())) >>> 0).toBe(0xff000000);
  const empty = await spriteToClient(page, 20, 20);
  await page.mouse.click(empty.x, empty.y);
  expect(await hook(page, (h) => h.primary())).toBe(0); // transparent picks transparent
  await page.keyboard.up('Alt');
  expect(await hook(page, (h) => h.tool())).toBe('pencil');
  expect(await hook(page, (h) => h.undoCount())).toBe(1);
});

test('touch long-press picks the color and leaves no stroke behind', async ({ page }) => {
  await openApp(page);
  const p = await spriteToClient(page, 6, 6);
  await page.mouse.click(p.x, p.y);
  await page.getByLabel('Hex').fill('#ff0000');
  await page.getByLabel('Hex').press('Enter');
  const painted = await hook(page, (h) => h.pixels());
  const ts = await Touchscreen.create(page);
  await ts.start(p);
  await page.waitForTimeout(700);
  await ts.end();
  expect((await hook(page, (h) => h.primary())) >>> 0).toBe(0xff000000);
  expect(await hook(page, (h) => h.pixels())).toEqual(painted);
  expect(await hook(page, (h) => h.undoCount())).toBe(1);
});
