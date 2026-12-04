import { test, type Locator, type Page } from '@playwright/test';
import { decodePng } from '../src/io/png';
import { expect, hook, openApp, spriteToClient } from './helpers';

/*
 * Chrome's forced/auto dark mode recolors CSS-painted UI but leaves <canvas> content alone.
 * Every UI element that shows a user color must therefore read back the exact color.
 */
test.use({
  // Full Chromium ("new headless"): the headless shell ignores WebContentsForceDark.
  channel: 'chromium',
  deviceScaleFactor: 1,
  launchOptions: { args: ['--enable-features=WebContentsForceDark'] },
});

// These checks are about the original dark theme ("Dark", id 'default'); the app now starts in
// Classic, so pick Dark through stored settings before the app loads.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('pixelpad.settings')) {
      localStorage.setItem('pixelpad.settings', JSON.stringify({ version: 7, theme: 'default' }));
    }
  });
});

type Rgb = [number, number, number];

/** Takes one screenshot; returns a sampler for its pixels (CSS px = device px at DPR 1). */
async function snapshot(page: Page) {
  const img = await decodePng(new Uint8Array(await page.screenshot({ caret: 'hide' })));
  return (x: number, y: number): Rgb => {
    const v = img.pixels[Math.floor(y) * img.width + Math.floor(x)]!;
    return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff];
  };
}

/** Integer device-pixel bounds of an element (first/last whole pixel inside it). */
async function bounds(l: Locator) {
  const b = (await l.boundingBox())!;
  return {
    left: Math.ceil(b.x),
    top: Math.ceil(b.y),
    right: Math.floor(b.x + b.width) - 1,
    bottom: Math.floor(b.y + b.height) - 1,
    cx: b.x + b.width / 2,
    cy: b.y + b.height / 2,
  };
}

const svCanvas = (page: Page) => page.getByLabel('Saturation and brightness').locator('canvas');
const hueCanvas = (page: Page) => page.getByLabel('Hue', { exact: true }).locator('canvas');
const swatch = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).locator('canvas');

test('color picker shows exact colors under forced dark mode', async ({ page }) => {
  await openApp(page);
  // The whole picker must be on screen: collapse the Layers panel below it.
  await page.getByRole('button', { name: 'Collapse Layers' }).click();
  // Default primary is opaque black: hue 0, thumb in the bottom-left corner.
  const sv = await bounds(svCanvas(page));
  let px = await snapshot(page);
  expect(px(sv.right, sv.top)).toEqual([255, 0, 0]);
  expect(px(sv.left, sv.top)).toEqual([255, 255, 255]);
  expect(px(sv.cx, sv.bottom)).toEqual([0, 0, 0]);
  expect(px(sv.right, sv.bottom)).toEqual([0, 0, 0]);

  const sec = await bounds(swatch(page, 'Secondary color'));
  expect(px(sec.cx, sec.cy)).toEqual([255, 255, 255]);

  // Move the hue thumb away from the red end, then check the red end itself.
  await page.getByLabel('Hex').fill('#00ff00');
  await page.getByLabel('Hex').press('Enter');
  const hue = await bounds(hueCanvas(page));
  px = await snapshot(page);
  expect(px(hue.left, hue.cy)).toEqual([255, 0, 0]);
  expect(px(sv.right, sv.top)).toEqual([0, 255, 0]);
});

test('a picked color draws exactly what the swatch shows', async ({ page }) => {
  await openApp(page);
  const sv = (await svCanvas(page).boundingBox())!;
  await page.mouse.click(sv.x + sv.width * 0.3, sv.y + sv.height * 0.4);
  const target = await spriteToClient(page, 3, 3);
  await page.mouse.click(target.x, target.y);

  const { width } = await hook(page, (h) => h.size());
  const drawn = (await hook(page, (h) => h.pixels()))[3 * width + 3]! >>> 0;
  expect(drawn).toBe((await hook(page, (h) => h.primary())) >>> 0);
  expect(drawn >>> 24).toBe(255);
  const rgb: Rgb = [drawn & 0xff, (drawn >>> 8) & 0xff, (drawn >>> 16) & 0xff];
  expect(rgb).not.toEqual([0, 0, 0]);

  const prim = await bounds(swatch(page, 'Primary color'));
  const px = await snapshot(page);
  expect(px(prim.cx, prim.cy)).toEqual(rgb);
  expect(px(target.x, target.y)).toEqual(rgb);
});
