import { test, type Page } from '@playwright/test';
import { collectErrors, expect, hook, openApp, spriteToClient } from './helpers';

/** Use the download fallback: Playwright cannot drive the native "Save as" picker. */
async function withoutSavePicker(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
}

const state = (page: Page) =>
  hook(page, (h) => ({
    names: h.docNames(),
    size: h.size(),
    zoom: h.zoom(),
    pixels: h.pixels(),
    unsaved: h.unsavedToFile(),
  }));

test('draw, save project file, open it with storage cleared: pixels identical', async ({
  page,
  browser,
}, testInfo) => {
  const errors = collectErrors(page);
  await withoutSavePicker(page);
  await openApp(page);
  // semi.png has semi-transparent and edge-case colors; then draw on top.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open image' }).click(),
  ]);
  await chooser.setFiles('e2e/fixtures/semi.png');
  await page.waitForFunction(() => window.__pixelpad.docCount() === 2);
  const p = await spriteToClient(page, 3, 2);
  await page.mouse.click(p.x, p.y);
  const before = await state(page);
  expect(before.unsaved).toBe(true);
  await expect(
    page
      .getByRole('tab', { selected: true })
      .getByRole('img', { name: 'Not saved to a project file' }),
  ).toBeVisible();

  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('project-file-name')).toHaveText('semi.pixelpad');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('semi.pixelpad');
  const file = testInfo.outputPath('semi.pixelpad');
  await download.saveAs(file);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await hook(page, (h) => h.unsavedToFile())).toBe(false);
  await expect(page.getByRole('tab', { selected: true }).getByRole('img')).toHaveCount(0);
  expect(errors).toEqual([]);

  // A fresh browser profile: no autosave, no settings.
  const fresh = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 1280, height: 800 },
    hasTouch: true,
  });
  const page2 = await fresh.newPage();
  const errors2 = collectErrors(page2);
  await openApp(page2);
  expect(await hook(page2, (h) => h.docNames())).toEqual(['Untitled 1']);
  const [chooser2] = await Promise.all([
    page2.waitForEvent('filechooser'),
    page2.getByRole('button', { name: 'Open project file' }).click(),
  ]);
  await chooser2.setFiles(file);
  await page2.waitForFunction(() => window.__pixelpad.docCount() === 2);
  const after = await state(page2);
  expect(after.names).toEqual(['Untitled 1', 'semi']);
  expect(after.size).toEqual(before.size);
  expect(after.zoom).toBe(before.zoom);
  expect(after.pixels).toEqual(before.pixels);
  expect(after.unsaved).toBe(false);
  expect(errors2).toEqual([]);
  await fresh.close();
});

test('dropped project files that are newer or damaged are refused without touching tabs', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  const drop = async (bytes: number[], name: string) => {
    const dt = await page.evaluateHandle(
      ([b, n]) => {
        const d = new DataTransfer();
        d.items.add(new File([new Uint8Array(b as number[])], n as string));
        return d;
      },
      [bytes, name] as const,
    );
    await page.dispatchEvent('body', 'drop', { dataTransfer: dt });
  };
  const header = (version: number) => [0x50, 0x58, 0x50, 0x44, version, 0, 0, 0, 16, 0, 0, 0];
  await drop([...header(99), 1, 2, 3], 'future.pixelpad');
  await expect(page.getByRole('alert')).toHaveText(
    'This file was saved by a newer version of PixelPad. Update the app to open it.',
  );
  await page.getByRole('button', { name: 'OK' }).click();
  await drop([...header(2), 0x78, 0x9c, 1, 2, 3, 4], 'broken.pixelpad');
  await expect(page.getByRole('alert')).toHaveText(
    'The project file is damaged and could not be opened. Nothing was changed.',
  );
  await page.getByRole('button', { name: 'OK' }).click();
  await drop([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 'notes.pixelpad');
  await expect(page.getByRole('alert')).toHaveText(
    'This is not a PixelPad project file (.pixelpad).',
  );
  expect(await hook(page, (h) => h.docNames())).toEqual(['Untitled 1']);
  expect(errors).toEqual([]);
});
