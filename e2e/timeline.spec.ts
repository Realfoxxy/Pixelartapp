import { test, type Page } from '@playwright/test';
import { collectErrors, expect, hook, openApp, spriteToClient, Touchscreen } from './helpers';

/**
 * Phase 5 acceptance: walk cycle with a ping-pong tag and onion skin, exact playback timing (fake
 * clock), swipe-scrubbing on the frame headers, linked cels, project files with frames, links and
 * tags, a reference layer in the middle of the stack, context loss with several frames.
 */

/** Paints one sprite pixel with the mouse (stands in for a pen tap); waits for its undo step. */
async function dot(page: Page, x: number, y: number) {
  const n = await hook(page, (h) => h.undoCount());
  const p = await spriteToClient(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForFunction((k) => window.__pixelpad.undoCount() > k, n);
}

/** Pixels of the active layer's cel in frame `f` ([] = empty). */
const cel = (page: Page, f: number) => page.evaluate((k) => window.__pixelpad.celPixels(k), f);
const linked = (page: Page, f: number) =>
  page.evaluate((k) => window.__pixelpad.linkedFrames(k), f);

/** Centre of frame `f`'s header cell (scrolls it into view first). */
async function headerCell(page: Page, f: number) {
  const box = (await page.getByTestId('frame-header').boundingBox())!;
  return { x: box.x + f * 44 + 22, y: box.y + box.height - 12 };
}

/** 8 frames, each with its own dot (a minimal "walk cycle"). */
async function walkCycle(page: Page) {
  await dot(page, 0, 0);
  for (let f = 1; f < 8; f++) {
    await page.keyboard.press('Alt+Shift+N'); // new (empty) frame
    await dot(page, f, f);
  }
  expect(await hook(page, (h) => h.frameCount())).toBe(8);
}

test('8-frame walk cycle, ping-pong tag, onion skin; plays with exact timing (fake clock)', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  await walkCycle(page);
  // Select frames 1–8 (tap the first header, Shift+click the last) and tag them.
  const a = await headerCell(page, 0);
  await page.mouse.click(a.x, a.y);
  const b = await headerCell(page, 7);
  await page.keyboard.down('Shift');
  await page.mouse.click(b.x, b.y);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Alt+t');
  const dialog = page.getByRole('dialog', { name: 'Tag' });
  await dialog.getByLabel('Name').fill('walk');
  await dialog.getByLabel('Direction').selectOption('pingpong');
  await dialog.getByRole('button', { name: 'OK' }).click();
  expect(await hook(page, (h) => h.tags())).toEqual([
    { name: 'walk', from: 0, to: 7, direction: 'pingpong', repeat: 0 },
  ]);
  // Onion skin: on, and the screen composite is still exactly the export.
  await page.keyboard.press('Alt+o');
  expect(await hook(page, (h) => h.onionEnabled())).toBe(true);
  expect(await hook(page, (h) => h.gpuPixels())).toEqual(await hook(page, (h) => h.flatPixels()));
  expect(await hook(page, (h) => h.durations())).toEqual(Array(8).fill(100));

  // Exact timing: a fake clock drives requestAnimationFrame and performance.now. It is paused,
  // so only runFor() moves time (an installed clock otherwise keeps ticking with real time, and a
  // slow machine would skip frames between the samples).
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.mouse.click(a.x, a.y); // back to frame 1
  await page.keyboard.press('p');
  expect(await hook(page, (h) => h.playing())).toBe(true);
  await page.clock.runFor(50); // sample mid-frame
  const seen: number[] = [];
  for (let i = 0; i < 16; i++) {
    seen.push(await hook(page, (h) => h.activeFrame()));
    await page.clock.runFor(100);
  }
  // Ping-pong without repeating the end frames, 100 ms per frame.
  expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0, 1]);
  await page.keyboard.press('p');
  expect(await hook(page, (h) => h.playing())).toBe(false);
  expect(errors).toEqual([]);
});

test('swipe on the frame headers scrubs; drawing and two-finger zoom still work', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  await dot(page, 0, 0);
  for (let i = 0; i < 5; i++) await page.keyboard.press('Alt+Shift+D'); // duplicate frame
  expect(await hook(page, (h) => h.frameCount())).toBe(6);
  const ts = await Touchscreen.create(page);
  const from = await headerCell(page, 0);
  const to = await headerCell(page, 4);
  await ts.start(from);
  const seen = new Set<number>();
  for (let k = 1; k <= 8; k++) {
    await ts.move({ x: from.x + ((to.x - from.x) * k) / 8, y: from.y });
    seen.add(await hook(page, (h) => h.activeFrame()));
  }
  await ts.end();
  expect(await hook(page, (h) => h.activeFrame())).toBe(4);
  expect(seen.size).toBeGreaterThanOrEqual(4); // every frame on the way was shown
  const undo = await hook(page, (h) => h.undoCount());
  expect(undo).toBeGreaterThan(0);
  // One-finger drawing on the canvas still works (on frame 5).
  const p = await spriteToClient(page, 10, 10);
  const q = await spriteToClient(page, 20, 10);
  await ts.start(p);
  await ts.drag([p], [q]);
  await ts.end();
  expect(await hook(page, (h) => h.undoCount())).toBe(undo + 1);
  expect((await cel(page, 4))[10 * 32 + 15]).not.toBe(0);
  expect((await cel(page, 3))[10 * 32 + 15]).toBe(0);
  // Two-finger pinch on the canvas still zooms (and paints nothing).
  const z = await hook(page, (h) => h.zoom());
  const c = await spriteToClient(page, 16, 16);
  await ts.start({ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y });
  await ts.move({ x: c.x - 120, y: c.y }, { x: c.x + 120, y: c.y });
  await ts.end();
  expect(await hook(page, (h) => h.zoom())).toBeGreaterThan(z);
  expect(await hook(page, (h) => h.undoCount())).toBe(undo + 1);
  expect(errors).toEqual([]);
});

test('a linked cel edited on frame 1 updates every linked frame; unlink separates it', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Frame menu' }).click();
    await page.getByRole('button', { name: 'Duplicate frame (linked cels)' }).click();
  }
  expect(await linked(page, 0)).toEqual([0, 1, 2]);
  await page.keyboard.press('Home'); // first frame
  await dot(page, 5, 6);
  for (const f of [0, 1, 2]) {
    expect((await cel(page, f))[6 * 32 + 5]).not.toBe(0);
  }
  // Unlink frame 2, edit it: frames 1 and 3 keep their shared image.
  await page.keyboard.press('Period');
  await page.getByRole('button', { name: 'Frame menu' }).click();
  await page.getByRole('button', { name: 'Unlink cel' }).click();
  await dot(page, 9, 9);
  expect((await cel(page, 1))[9 * 32 + 9]).not.toBe(0);
  expect((await cel(page, 0))[9 * 32 + 9]).toBe(0);
  expect(await linked(page, 0)).toEqual([0, 2]);
  expect(errors).toEqual([]);
});

test('a .pixelpad with frames, linked cels, an empty cel and tags opens identical in a private profile', async ({
  page,
  browser,
}, testInfo) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await openApp(page);
  await dot(page, 1, 1);
  await page.getByRole('button', { name: 'Frame menu' }).click();
  await page.getByRole('button', { name: 'Duplicate frame (linked cels)' }).click();
  await page.keyboard.press('Alt+Shift+N'); // frame 3: empty
  await page.keyboard.press('Alt+Shift+D'); // frame 4: copy of the empty frame
  await page.keyboard.press('Alt+t');
  await page.getByRole('dialog', { name: 'Tag' }).getByLabel('Name').fill('idle');
  await page.getByRole('dialog', { name: 'Tag' }).getByRole('button', { name: 'OK' }).click();
  const snapshot = (p: Page) =>
    hook(p, (h) => ({
      frames: h.frameCount(),
      durations: h.durations(),
      tags: h.tags(),
      links: h.linkedFrames(0),
      cels: [0, 1, 2, 3].map((f) => h.celPixels(f)),
    }));
  const before = await snapshot(page);
  expect(before.links).toEqual([0, 1]);
  expect(before.cels[2]).toEqual([]);

  await page.keyboard.press('Control+s');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download' }).click(),
  ]);
  const file = testInfo.outputPath('anim.pixelpad');
  await download.saveAs(file);

  const fresh = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 1280, height: 800 },
    hasTouch: true,
  });
  const page2 = await fresh.newPage();
  const errors2 = collectErrors(page2);
  await openApp(page2);
  const [chooser] = await Promise.all([
    page2.waitForEvent('filechooser'),
    page2.getByRole('button', { name: 'Open project file' }).click(),
  ]);
  await chooser.setFiles(file);
  await page2.waitForFunction(() => window.__pixelpad.docCount() === 2);
  expect(await snapshot(page2)).toEqual(before);
  expect(errors2).toEqual([]);
  await fresh.close();
});

test('a reference layer in the middle of the stack never changes the on-screen result', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  await dot(page, 4, 4);
  await page.getByRole('button', { name: 'Palette menu' }).click();
  await page.getByRole('menu').getByRole('button', { name: 'Extract palette from image…' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose image…' }).click(),
  ]);
  await chooser.setFiles('e2e/fixtures/solid.jpg');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Keep as reference layer').check();
  await dialog.getByRole('button', { name: 'Add as new palette' }).click();
  expect(await hook(page, (h) => h.layerTypes())).toEqual(['reference', 'normal']);
  // Reference in the middle: move the drawn layer below it, then a Multiply layer on top.
  await page.keyboard.press('Alt+ArrowUp'); // select the drawn layer
  await page.keyboard.press('Control+BracketLeft'); // move it down: [normal, reference]
  await page.keyboard.press('Alt+ArrowUp'); // select the reference layer
  await page.keyboard.press('Shift+N'); // new layer above it
  await page.locator('.layer-blend select').selectOption('multiply');
  await dot(page, 4, 4);
  await dot(page, 6, 4);
  expect(await hook(page, (h) => h.layerTypes())).toEqual(['normal', 'reference', 'normal']);
  // Screen (GPU composite) = export (CPU flatten), pixel for pixel.
  expect(await hook(page, (h) => h.gpuPixels())).toEqual(await hook(page, (h) => h.flatPixels()));
  expect(errors).toEqual([]);
});

test('context loss with several frames: every frame is rebuilt from its typed arrays', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openApp(page);
  await dot(page, 2, 2);
  await page.keyboard.press('Alt+Shift+N');
  await dot(page, 8, 8);
  await page.keyboard.press('Alt+Shift+N');
  await dot(page, 12, 3);
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('canvas.canvas')!.getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    (window as unknown as { __lose: WEBGL_lose_context }).__lose = ext;
    ext.loseContext();
  });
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
  for (let f = 0; f < 3; f++) {
    await page.keyboard.press(f === 0 ? 'Home' : 'Period');
    expect(await hook(page, (h) => h.activeFrame())).toBe(f as number);
    expect(await hook(page, (h) => h.gpuPixels())).toEqual(await hook(page, (h) => h.flatPixels()));
  }
  expect(errors).toEqual([]);
});
