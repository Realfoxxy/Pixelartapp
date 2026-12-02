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
