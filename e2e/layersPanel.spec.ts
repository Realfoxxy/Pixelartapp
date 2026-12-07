import { test, type Locator, type Page } from '@playwright/test';
import { collectErrors, expect, hook, openApp, spriteToClient, Touchscreen } from './helpers';

// The whole Layers panel: in the bottom dock its toolbar, opacity and blend sit in the header.
const panel = (page: Page) => page.locator('[data-panel="layers"]');
const row = (page: Page, name: string) =>
  panel(page).locator('[data-layer-row]', { hasText: name });

/** A one-finger touch stroke across sprite pixels. */
async function touchStroke(page: Page, ts: Touchscreen, a: [number, number], b: [number, number]) {
  const p = await spriteToClient(page, ...a);
  const q = await spriteToClient(page, ...b);
  await ts.start(p);
  await ts.drag([p], [q], 6);
  await ts.end();
  // Let the gesture recognizer settle: under load a quick tap after a stroke gets no click.
  await page.waitForTimeout(700);
}

/**
 * A real finger tap (CDP touch) at the centre of an element. Chrome's gesture detector gives no
 * click for a tap that follows the previous one within its double-tap window: pause first.
 */
async function tap(ts: Touchscreen, el: Locator) {
  await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); // fully inside the panel
  await el.page().waitForTimeout(350);
  const b = (await el.boundingBox())!;
  await ts.tap([{ x: b.x + b.width / 2, y: b.y + b.height / 2 }]);
  // The click a tap produces arrives after the touch events: let it land.
  await el.page().waitForTimeout(80);
}

const nonZero = (px: number[] | null) => (px ?? []).filter((v) => v !== 0).length;

test('layers by touch: add, rename, draw on the active layer only, hide, lock, opacity, drag to reorder', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  const ts = await Touchscreen.create(page);

  await tap(ts, panel(page).getByRole('button', { name: 'New layer' }));
  expect(await hook(page, (h) => h.layerNames())).toEqual(['Layer 1', 'Layer 2']);

  // Rename through the properties dialog (also opened by double-tap on a row).
  await tap(ts, panel(page).getByRole('button', { name: 'More layer actions' }));
  await tap(ts, page.getByRole('menu').getByRole('button', { name: 'Layer properties' }));
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Ink\u0007 <b>x</b>');
  await tap(ts, dialog.getByRole('button', { name: 'OK' }));
  expect(await hook(page, (h) => h.activeLayerName())).toBe('Ink <b>x</b>');
  await expect(row(page, 'Ink <b>x</b>')).toBeVisible(); // text, never HTML

  // Drawing goes to the active layer only.
  await touchStroke(page, ts, [2, 2], [12, 2]);
  expect(nonZero(await hook(page, (h) => h.layerPixels(1)))).toBeGreaterThan(5);
  expect(nonZero(await hook(page, (h) => h.layerPixels(0)))).toBe(0);

  // Hidden: drawing is refused with a toast.
  const undo0 = await hook(page, (h) => h.undoCount());
  await tap(ts, row(page, 'Ink').getByRole('button', { name: /^Hide layer/ }));
  await expect.poll(() => hook(page, (h) => h.layers()[1]!.visible)).toBe(false);
  await touchStroke(page, ts, [2, 8], [12, 8]);
  await expect(page.locator('.toast')).toHaveText('This layer is hidden');
  expect(await hook(page, (h) => h.undoCount())).toBe(undo0 + 1); // only the hide step
  await tap(ts, row(page, 'Ink').getByRole('button', { name: /^Show layer/ }));

  // Locked: refused too.
  await tap(ts, row(page, 'Ink').getByRole('button', { name: /^Lock layer/ }));
  await touchStroke(page, ts, [2, 8], [12, 8]);
  await expect(page.locator('.toast')).toHaveText('This layer is locked');
  expect(nonZero(await hook(page, (h) => h.layerPixels(1)))).toBeLessThan(20);
  await tap(ts, row(page, 'Ink').getByRole('button', { name: /^Unlock layer/ }));

  // Opacity: one undo step.
  const undo1 = await hook(page, (h) => h.undoCount());
  await panel(page).getByLabel('Opacity').fill('40');
  await expect.poll(() => hook(page, (h) => h.layers()[1]!.opacity)).toBe(Math.round(0.4 * 255));
  expect(await hook(page, (h) => h.undoCount())).toBe(undo1 + 1);

  // Drag the Ink row's handle below Layer 1 with a finger.
  const handle = row(page, 'Ink').locator('.layer-handle');
  const hb = (await handle.boundingBox())!;
  const target = (await row(page, 'Layer 1').boundingBox())!;
  const from = { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };
  const to = { x: from.x, y: target.y + target.height * 0.85 };
  await ts.start(from);
  await ts.drag([from], [to], 8);
  await ts.end();
  await expect.poll(() => hook(page, (h) => h.layerNames())).toEqual(['Ink <b>x</b>', 'Layer 1']);

  // The exported image (CPU composite) equals what is on screen (GPU composite).
  const flat = await hook(page, (h) => h.flatPixels());
  expect(await hook(page, (h) => h.gpuPixels())).toEqual(flat);
  expect(errors).toEqual([]);
});

test('20 layers at 512x512: GPU composite equals the export; pan/zoom stays fast', async ({
  page,
}) => {
  // Heavy on purpose (20 layers, software GL in CI): it took 25-27 s of the default 30 s on the
  // CI runner already in 0.5.0 and is CPU-bound there; locally it takes ~5 s. Its own speed
  // check is the frame-time assertion below, not the test timeout.
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openApp(page);
  await page.getByRole('button', { name: 'New sprite' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Width (px)').fill('512');
  await dialog.getByLabel('Height (px)').fill('512');
  await dialog.getByRole('button', { name: 'Create' }).click();
  for (let i = 0; i < 19; i++) await page.keyboard.press('Shift+N');
  expect(await hook(page, (h) => h.layerNames())).toHaveLength(20);
  // Some content and blend modes on several layers.
  const ts = await Touchscreen.create(page);
  for (let i = 0; i < 4; i++) {
    await touchStroke(page, ts, [10 + i * 40, 20], [400, 300 + i * 30]);
    await page.keyboard.press('Alt+ArrowDown');
  }
  await page.locator('.layer-blend select').selectOption('multiply');
  // Pan/zoom: 30 zoom steps redraw without recompositing (cached composite).
  // Let the composite of the last change (blend mode) happen first.
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const passes = await hook(page, (h) => h.compositePasses());
  expect(passes).toBeGreaterThan(0);
  const ms = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.canvas')!;
    const r = canvas.getBoundingClientRect();
    const t0 = performance.now();
    for (let i = 0; i < 30; i++) {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: i % 2 ? 100 : -100,
          clientX: r.x + r.width / 2,
          clientY: r.y + r.height / 2,
          bubbles: true,
          cancelable: true,
        }),
      );
      await new Promise((res) => requestAnimationFrame(res));
    }
    return (performance.now() - t0) / 30;
  });
  console.log(`avg frame during zoom: ${ms.toFixed(1)} ms`);
  // The real check: zooming reused the cached composite (no composite pass at all). Wall-clock
  // time on a shared CI runner with software GL varies too much (86-164 ms seen for the same
  // build) to be the gate; the bound below only catches a gross regression.
  expect(await hook(page, (h) => h.compositePasses())).toBe(passes);
  expect(ms).toBeLessThan(400);
  const flat = await hook(page, (h) => h.flatPixels());
  expect(await hook(page, (h) => h.gpuPixels())).toEqual(flat);
  expect(errors).toEqual([]);
});
