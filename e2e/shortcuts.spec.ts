import { test } from '@playwright/test';
import { collectErrors, expect, hook, openApp, spriteToClient } from './helpers';

const zoom = (page: Parameters<typeof hook>[0]) => hook(page, (h) => h.zoom());
const tool = (page: Parameters<typeof hook>[0]) => hook(page, (h) => h.tool());

test('+ / - zoom, Ctrl+0 fits, Ctrl+1 is 100%', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  const fit = await zoom(page);
  await page.keyboard.press('+');
  const zin = await zoom(page);
  expect(zin).toBeGreaterThan(fit);
  await page.keyboard.press('=');
  expect(await zoom(page)).toBeGreaterThan(zin);
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  expect(await zoom(page)).toBeLessThan(fit);
  await page.keyboard.press('Control+0');
  expect(await zoom(page)).toBe(fit);
  await page.keyboard.press('Control+1');
  expect(await zoom(page)).toBe(1);
  await page.keyboard.press('Control+0');
  // The zoom buttons show the shortcut in their tooltip.
  await expect(page.getByRole('button', { name: 'Zoom in' })).toHaveAttribute(
    'title',
    /^Zoom in \(\+ \/ Wheel up\)$/,
  );
  expect(errors).toEqual([]);
});

test('hold E to erase, release returns to the pencil', async ({ page }) => {
  await openApp(page);
  const p = await spriteToClient(page, 5, 5);
  await page.mouse.click(p.x, p.y);
  expect(await hook(page, (h) => h.pixels().filter((v) => v !== 0).length)).toBe(1);
  await page.keyboard.down('e');
  await page.waitForTimeout(350);
  expect(await tool(page)).toBe('eraser');
  await page.mouse.click(p.x, p.y);
  expect(await hook(page, (h) => h.pixels().filter((v) => v !== 0).length)).toBe(0);
  await page.keyboard.up('e');
  expect(await tool(page)).toBe('pencil');
  // A short press switches for good.
  await page.keyboard.press('e');
  expect(await tool(page)).toBe('eraser');
});

test('Q toggles between the last two tools', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('i');
  expect(await tool(page)).toBe('eyedropper');
  await page.keyboard.press('q');
  expect(await tool(page)).toBe('pencil');
  await page.keyboard.press('q');
  expect(await tool(page)).toBe('eyedropper');
  await page.keyboard.press('b');
  // Brush size: ] +1, Shift+] +5, [ -1.
  await page.keyboard.press(']');
  await page.keyboard.press('Shift+BracketRight');
  await page.keyboard.press('[');
  expect(await hook(page, (h) => h.brushSize())).toBe(6);
});

test('? opens the shortcuts dialog; every listed action has a handler', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  const listed = await dialog
    .locator('tr[data-action]')
    .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-action')!));
  const registered = await hook(page, (h) => h.shortcutActionIds());
  expect(listed.sort()).toEqual([...registered].sort());
  for (const id of listed) {
    expect(await page.evaluate((a) => window.__pixelpad.actionHasHandler(a), id), id).toBe(true);
  }
  for (const group of ['Tools', 'View', 'Color', 'File', 'Edit']) {
    await expect(dialog.getByRole('region', { name: group })).toBeVisible();
  }
  // Search filters; typing in it never triggers tools.
  const search = dialog.getByRole('searchbox', { name: 'Search' });
  await search.fill('erase');
  await expect(dialog.locator('tr[data-action]')).toHaveCount(1);
  expect(await tool(page)).toBe('pencil');
  // Wheel gestures are listed too: Alt+wheel = brush size.
  await search.fill('Alt+Wheel');
  await expect(dialog.locator('tr[data-action]')).toHaveCount(2);
  await expect(dialog.locator('tr[data-action="brush.bigger"]')).toContainText('Alt+Wheel up');
  // Shortcuts pause while the dialog is open; Esc closes it.
  await search.blur();
  await page.keyboard.press('e');
  expect(await tool(page)).toBe('pencil');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // F1 opens it too, and it is reachable from the top bar.
  await page.keyboard.press('F1');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(dialog).toBeVisible();
});

test('file and tab shortcuts: Alt+N, Enter, Ctrl+PageUp, Alt+W; Tab hides panels', async ({
  page,
}) => {
  await openApp(page);
  await page.keyboard.press('Alt+n');
  await expect(page.getByRole('dialog', { name: 'New sprite' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'New sprite' })).toHaveCount(0);
  expect(await hook(page, (h) => h.docCount())).toBe(2);
  expect(await tool(page)).toBe('pencil'); // Alt released: no eyedropper left behind
  await expect(page.getByRole('tab', { selected: true })).toContainText('Untitled 2');
  await page.keyboard.press('Control+PageUp');
  await expect(page.getByRole('tab', { selected: true })).toContainText('Untitled 1');
  await page.keyboard.press('Alt+w'); // blank sprite: closes without asking
  expect(await hook(page, (h) => h.docNames())).toEqual(['Untitled 2']);

  await expect(page.getByRole('button', { name: 'Collapse Color' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open Color' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Tools' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Collapse Color' })).toBeVisible();
});
