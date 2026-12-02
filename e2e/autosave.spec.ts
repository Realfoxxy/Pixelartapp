import { test } from '@playwright/test';
import { expect, hook, openApp, spriteToClient } from './helpers';

test('autosave restores every tab, the active tab and exact pixels after a reload', async ({
  page,
}) => {
  await openApp(page);
  const p = await spriteToClient(page, 5, 5);
  await page.mouse.click(p.x, p.y);
  await page.getByRole('button', { name: 'New sprite' }).click();
  await page.getByRole('button', { name: '16×16' }).click();
  await page.getByRole('button', { name: 'Create' }).click();
  const q = await spriteToClient(page, 2, 3);
  await page.mouse.click(q.x, q.y);
  const before = await hook(page, async (h) => {
    await h.flushAutosave();
    return { names: h.docNames(), pixels: h.pixels(), size: h.size() };
  });

  await page.reload();
  await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
  await page.waitForFunction(() => window.__pixelpad.docCount() === 2);
  const after = await hook(page, (h) => ({
    names: h.docNames(),
    pixels: h.pixels(),
    size: h.size(),
  }));
  expect(after).toEqual(before);
  await expect(page.getByRole('tab', { selected: true })).toContainText('Untitled 2');
});

test('a second tab does not autosave and says why; it takes over when the first tab closes', async ({
  context,
}) => {
  const first = await context.newPage();
  await openApp(first);
  const p = await spriteToClient(first, 7, 7);
  await first.mouse.click(p.x, p.y);
  const saved = await hook(first, async (h) => {
    await h.flushAutosave();
    return h.pixels();
  });

  const second = await context.newPage();
  await second.goto('./');
  await second.waitForFunction(() => window.__pixelpad?.autosaveState() === 'locked');
  await expect(second.getByRole('alert')).toContainText('Changes in THIS tab are not saved');
  // Nothing was restored into the second tab (it must not touch the first tab's documents).
  expect(await hook(second, (h) => h.pixels().filter((v) => v !== 0).length)).toBe(0);

  await first.close();
  await second.waitForFunction(() => window.__pixelpad.autosaveState() === 'on');
  await expect(second.getByRole('alert')).toHaveCount(0);
  expect(await hook(second, (h) => h.pixels())).toEqual(saved);
});
