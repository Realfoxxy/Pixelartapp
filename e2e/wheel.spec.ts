import { test } from '@playwright/test';
import { canvasCenter, collectErrors, expect, hook, openApp } from './helpers';

test('plain and Ctrl wheel (trackpad pinch) zoom; Alt+wheel changes the brush size', async ({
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
  await page.mouse.wheel(0, 100);
  await expect.poll(zoom).toBe(z0);

  // Ctrl+wheel = trackpad pinch: zooms, brush size unchanged, the page itself never zooms.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await expect.poll(zoom).toBe(z1);
  await page.keyboard.up('Control');
  expect(await size()).toBe(1);
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);

  // Alt+wheel: brush size of the tool active before Alt; no zoom, no color picked.
  expect(await hook(page, (h) => h.tool())).toBe('pencil');
  const primary = await hook(page, (h) => h.primary());
  await page.keyboard.down('Alt');
  expect(await hook(page, (h) => h.tool())).toBe('eyedropper');
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  await expect.poll(size).toBe(4);
  await page.mouse.wheel(0, 100);
  await expect.poll(size).toBe(3);
  await page.keyboard.up('Alt');
  expect(await hook(page, (h) => h.tool())).toBe('pencil');
  expect(await size()).toBe(3);
  expect(await zoom()).toBe(z1);
  expect(await hook(page, (h) => h.primary())).toBe(primary);
  expect(await hook(page, (h) => h.undoCount())).toBe(0);
  expect(errors).toEqual([]);
});

test('20 fractional pinch deltas zoom exactly 2 integer steps', async ({ page }) => {
  await openApp(page);
  const c = await canvasCenter(page);
  await page.mouse.move(c.x, c.y);
  const zoom = () => hook(page, (h) => h.zoom());
  const z0 = await zoom();
  // Reference: two mouse notches from the same start.
  await page.mouse.wheel(0, -100);
  await expect.poll(zoom).toBeGreaterThan(z0);
  await page.mouse.wheel(0, -100);
  const z2 = await zoom();
  await page.mouse.wheel(0, 100);
  await page.mouse.wheel(0, 100);
  await expect.poll(zoom).toBe(z0);
  await page.evaluate(
    ({ x, y }) => {
      const canvas = document.elementFromPoint(x, y)!;
      for (let i = 0; i < 20; i++) {
        const e = new WheelEvent('wheel', {
          deltaY: -4.5,
          ctrlKey: true,
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true,
        });
        canvas.dispatchEvent(e);
        if (!e.defaultPrevented) throw new Error('pinch wheel not prevented');
      }
    },
    { x: c.x, y: c.y },
  );
  expect(await zoom()).toBe(z2);
  expect(await hook(page, (h) => h.brushSize())).toBe(1);
});
