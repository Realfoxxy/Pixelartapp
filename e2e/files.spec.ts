import { test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { decodePng } from '../src/io/png';
import { collectErrors, expect, hook, openApp, spriteToClient } from './helpers';

/** The exact RGBA values stored in fixtures/semi.png and semi.webp (written by Pillow). */
const EDGE = [
  [0, 0, 0, 0],
  [255, 255, 255, 255],
  [255, 0, 0, 1],
  [12, 34, 56, 0],
  [200, 100, 50, 128],
  [1, 2, 3, 254],
  [255, 255, 255, 0],
  [0, 0, 0, 255],
  [128, 128, 128, 127],
  [0, 255, 0, 64],
  [10, 20, 30, 40],
  [250, 251, 252, 253],
];
const rgba = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];

async function openFile(page: Page, name: string) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open image' }).click(),
  ]);
  await chooser.setFiles(`e2e/fixtures/${name}`);
}

async function exportPng(page: Page, scale: number) {
  await page.getByRole('button', { name: 'Export PNG' }).click();
  await page.getByRole('button', { name: `${scale}x`, exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  return {
    name: download.suggestedFilename(),
    image: await decodePng(new Uint8Array(readFileSync(await download.path())), { maxSize: 16384 }),
  };
}

test('a 32x32 sprite exported at 10x is exactly 320x320, sharp and transparent', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  for (const [x, y] of [
    [0, 0],
    [31, 31],
  ]) {
    const p = await spriteToClient(page, x!, y!);
    await page.mouse.click(p.x, p.y);
  }
  const { name, image } = await exportPng(page, 10);
  expect(name).toBe('Untitled 1.png');
  expect([image.width, image.height]).toEqual([320, 320]);
  const at = (x: number, y: number) => rgba(image.pixels[y * 320 + x]!);
  expect(at(0, 0)).toEqual([0, 0, 0, 255]);
  expect(at(9, 9)).toEqual([0, 0, 0, 255]);
  expect(at(10, 0)).toEqual([0, 0, 0, 0]); // sharp edge, transparent background
  expect(at(0, 10)).toEqual([0, 0, 0, 0]);
  expect(at(310, 310)).toEqual([0, 0, 0, 255]);
  expect(at(309, 319)).toEqual([0, 0, 0, 0]);
  expect(errors).toEqual([]);
});

for (const file of ['semi.png', 'semi.webp']) {
  test(`opening ${file} keeps semi-transparent pixels exact through import and export`, async ({
    page,
  }) => {
    await openApp(page);
    await openFile(page, file);
    await page.waitForFunction(() => window.__pixelpad.docCount() === 2);
    expect(await hook(page, (h) => h.docNames())).toEqual(['Untitled 1', 'semi']);
    expect((await hook(page, (h) => h.pixels())).map(rgba)).toEqual(EDGE);
    const { image } = await exportPng(page, 1);
    expect([image.width, image.height]).toEqual([4, 3]);
    expect([...image.pixels].map(rgba)).toEqual(EDGE);
  });
}

test('opens GIF and JPEG; rejects too-large and corrupt files with a clear message', async ({
  page,
}) => {
  await openApp(page);
  await openFile(page, 'pal.gif');
  await page.waitForFunction(() => window.__pixelpad.docCount() === 2);
  expect((await hook(page, (h) => h.pixels())).map(rgba)).toEqual([
    [255, 0, 0, 255],
    [0, 0, 255, 255],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 255, 255],
    [255, 0, 0, 255],
  ]);
  await openFile(page, 'solid.jpg');
  await page.waitForFunction(() => window.__pixelpad.docCount() === 3);
  expect(await hook(page, (h) => h.size())).toEqual({ width: 5, height: 4 });

  await openFile(page, 'too-wide.png');
  await expect(page.getByRole('alert')).toHaveText('The image is larger than 4096×4096 pixels.');
  await page.getByRole('button', { name: 'OK' }).click();
  await openFile(page, 'corrupt.png');
  await expect(page.getByRole('alert')).toHaveText('The file is damaged or is not a valid image.');
  expect(await hook(page, (h) => h.docCount())).toBe(3);
});
