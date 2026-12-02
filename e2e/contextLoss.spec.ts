import { test } from '@playwright/test';
import { decodePng } from '../src/io/png';
import { collectErrors, expect, hook, openApp, spriteToClient } from './helpers';

/** Loses and restores the real WebGL2 context of the viewport via WEBGL_lose_context. */
const loseContext = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('canvas.canvas')!.getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    (window as unknown as { __lose: WEBGL_lose_context }).__lose = ext;
    ext.loseContext();
    return gl.isContextLost();
  });

const restoreContext = async (page: import('@playwright/test').Page) => {
  await page.evaluate(() =>
    (window as unknown as { __lose: WEBGL_lose_context }).__lose.restoreContext(),
  );
  await page.waitForFunction(
    () =>
      !document
        .querySelector<HTMLCanvasElement>('canvas.canvas')!
        .getContext('webgl2')!
        .isContextLost(),
  );
  await page.waitForTimeout(150); // one animation frame or two
};

test('rendering survives a real WebGL context loss: textures rebuilt from the typed arrays', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  const a = await spriteToClient(page, 3, 3);
  const b = await spriteToClient(page, 20, 9);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(0, 0); // hide the brush cursor
  const pixelsBefore = await hook(page, (h) => h.pixels());
  const shotBefore = await page.locator('canvas.canvas').screenshot();

  expect(await loseContext(page)).toBe(true);
  // Drawing while the context is lost still edits the document.
  const d = await spriteToClient(page, 10, 25);
  await page.mouse.click(d.x, d.y);
  await page.mouse.move(0, 0);
  await restoreContext(page);

  const pixelsAfter = await hook(page, (h) => h.pixels());
  for (let i = 0; i < pixelsBefore.length; i++) {
    if (i !== 25 * 32 + 10) expect(pixelsAfter[i]).toBe(pixelsBefore[i]);
  }
  expect(pixelsAfter[25 * 32 + 10]).not.toBe(0);

  // The restored view shows the old stroke exactly as before, plus the dot drawn while lost.
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForTimeout(100);
  const shotAfter = await page.locator('canvas.canvas').screenshot();
  expect(shotAfter.equals(shotBefore)).toBe(true);

  await page.getByRole('button', { name: 'Redo' }).click();
  await page.waitForTimeout(100);
  const img = await decodePng(new Uint8Array(await page.locator('canvas.canvas').screenshot()), {
    maxSize: 8192,
  });
  const box = (await page.locator('canvas.canvas').boundingBox())!;
  const px = img.pixels[Math.round(d.y - box.y) * img.width + Math.round(d.x - box.x)]!;
  expect(px & 0xffffff).toBe(0); // black dot visible (opaque black = 0xff000000)
  expect(errors).toEqual([]);
});
