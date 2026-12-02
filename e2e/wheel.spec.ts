import { test } from '@playwright/test';
import { canvasCenter, collectErrors, expect, hook, openApp } from './helpers';

test('plain wheel zooms; Ctrl+wheel changes the brush size and leaves zoom alone', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  const c = await canvasCenter(page);
  await page.mouse.move(c.x, c.y);
  const zoom = () => hook(page, (h) => h.zoom());
  const size = () => hook(page, (h) => h.brushSize());
  const z0 = await zoom();
  expect(await size()).toBe(1);

  await page.mouse.wheel(0, -100);
  await expect.poll(zoom).toBeGreaterThan(z0);
  const z1 = await zoom();
  expect(await size()).toBe(1);

  await page.keyboard.down('Control');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100); // 3 notches up
  await expect.poll(size).toBe(4);
  await page.mouse.wheel(0, 100);
  await expect.poll(size).toBe(3);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 100);
  await expect.poll(size).toBe(1); // clamped at 1
  await page.keyboard.up('Control');
  expect(await zoom()).toBe(z1);
  // The page itself was never zoomed.
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);

  await page.mouse.wheel(0, 100);
  await expect.poll(zoom).toBeLessThan(z1);
  expect(errors).toEqual([]);
});
