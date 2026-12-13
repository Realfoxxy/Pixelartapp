import { readFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import { collectErrors, expect, hook, openApp, spriteToClient, Touchscreen } from './helpers';

/**
 * One-finger drag between sprite points (real touch events). Every step moves more than the
 * 10 CSS px tap slop, so the first move always cancels the 500 ms long-press eyedropper, however
 * slow the CI machine is (small steps on a slow runner turned a short move into a long-press).
 */
async function drag(page: Page, ts: Touchscreen, a: [number, number], b: [number, number]) {
  const from = await spriteToClient(page, a[0], a[1]);
  const to = await spriteToClient(page, b[0], b[1]);
  const steps = Math.max(1, Math.min(8, Math.floor(Math.hypot(to.x - from.x, to.y - from.y) / 11)));
  await ts.start(from);
  await ts.drag([from], [to], steps);
  await ts.end();
}

async function tap(page: Page, ts: Touchscreen, x: number, y: number) {
  await ts.start(await spriteToClient(page, x, y));
  await ts.end();
}

const tool = (page: Page, name: string) =>
  page.locator('.toolgrid').getByRole('button', { name, exact: true }).click();

/** Clicks a tool-options button, opening the "More" menu when it overflowed there. */
async function option(page: Page, name: string) {
  const inBar = page.locator('.tool-options').getByRole('button', { name, exact: true });
  if ((await inBar.count()) > 0 && (await inBar.first().isVisible())) {
    await inBar.first().click();
    return;
  }
  await page.locator('.opt-more').click();
  await page.locator('.opt-more-menu').getByRole('button', { name, exact: true }).click();
  if (await page.locator('.opt-more-menu').isVisible()) await page.keyboard.press('Escape');
}

const mini = (page: Page, name: string) =>
  page.locator('.sel-minibar').getByRole('button', { name, exact: true }).click();

const painted = (px: number[] | null, w: number) =>
  (px ?? []).flatMap((v, i) => (v !== 0 ? [[i % w, Math.floor(i / w)]] : []));

test.describe('Phase 6 selection and transform (touch)', () => {
  test('select one color across all layers, move it, then skew, distort and bend it', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const ts = await Touchscreen.create(page);
    const { width: W } = await hook(page, (h) => h.size());
    // A black line on layer 1, another one on a new layer 2.
    await tool(page, 'Pencil');
    await drag(page, ts, [8, 8], [15, 8]);
    await page.getByRole('button', { name: 'New layer', exact: true }).first().click();
    await drag(page, ts, [8, 12], [15, 12]);
    // Select by color, looking at all layers: one tap selects both lines.
    await tool(page, 'Select');
    await option(page, 'Select by color');
    await option(page, 'All layers');
    await tap(page, ts, 10, 8);
    expect(await hook(page, (h) => h.selectionBounds())).toEqual({ x: 8, y: 8, w: 8, h: 5 });
    // Move both layers' pixels (scope: all layers of this frame) 2 px down with a finger.
    await option(page, 'All layers of this frame');
    await mini(page, 'Move');
    const undo0 = await hook(page, (h) => h.undoCount());
    await drag(page, ts, [10, 8], [10, 10]);
    expect(await hook(page, (h) => h.undoCount())).toBe(undo0 + 1);
    expect(painted(await hook(page, (h) => h.layerPixels(0)), W)[0]).toEqual([8, 10]);
    expect(painted(await hook(page, (h) => h.layerPixels(1)), W)[0]).toEqual([8, 14]);
    expect(await hook(page, (h) => h.selectionBounds())).toEqual({ x: 8, y: 10, w: 8, h: 5 });

    // Skew: drag the bottom edge handle sideways, Apply = one undo step.
    await mini(page, 'Transform');
    expect(await hook(page, (h) => h.tool())).toBe('transform');
    await option(page, 'Skew');
    await drag(page, ts, [11.5, 14.5], [15.5, 14.5]);
    await mini(page, 'Apply');
    expect(await hook(page, (h) => h.undoCount())).toBe(undo0 + 2);
    expect(await hook(page, (h) => h.tool())).toBe('move');
    const skewed = painted(await hook(page, (h) => h.layerPixels(1)), W);
    expect(skewed.some(([x]) => x! > 15)).toBe(true);

    // Perspective: drag the top-left corner inwards.
    await mini(page, 'Transform');
    await option(page, 'Perspective');
    const b = (await hook(page, (h) => h.selectionBounds()))!;
    await drag(page, ts, [b.x - 0.5, b.y - 0.5], [b.x + 2.5, b.y - 0.5]);
    await mini(page, 'Apply');
    expect(await hook(page, (h) => h.undoCount())).toBe(undo0 + 3);

    // Bend with the slider-free picker: +50 %.
    await mini(page, 'Transform');
    await option(page, 'Bend');
    const before = await hook(page, (h) => h.flatPixels());
    await page.locator('[data-opt="bend"]').getByRole('button', { name: 'Bend +' }).click();
    await mini(page, 'Apply');
    expect(await hook(page, (h) => h.undoCount())).toBe(undo0 + 4);
    expect(await hook(page, (h) => h.flatPixels())).not.toEqual(before);

    // Every step undoes on its own.
    for (let i = 0; i < 4; i++)
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(painted(await hook(page, (h) => h.layerPixels(1)), W)[0]).toEqual([8, 12]);
    expect(errors).toEqual([]);
  });

  test('a lasso selection clips the pencil and the bucket; Cancel restores a transform', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const ts = await Touchscreen.create(page);
    const { width: W } = await hook(page, (h) => h.size());
    await tool(page, 'Select');
    await option(page, 'Lasso selection');
    const pts: [number, number][] = [
      [4, 4],
      [14, 4],
      [14, 14],
      [4, 14],
      [4, 5],
    ];
    const first = await spriteToClient(page, 4, 4);
    await ts.start(first);
    for (const p of pts.slice(1)) {
      const c = await spriteToClient(page, p[0], p[1]);
      await ts.move(c);
    }
    await ts.end();
    expect(await hook(page, (h) => h.selectionBounds())).toEqual({ x: 4, y: 4, w: 11, h: 11 });
    await tool(page, 'Pencil');
    await drag(page, ts, [0, 9], [20, 9]);
    const px = painted(await hook(page, (h) => h.layerPixels(0)), W);
    expect(px.length).toBe(11);
    expect(px.every(([x]) => x! >= 4 && x! <= 14)).toBe(true);
    await tool(page, 'Paint bucket');
    await tap(page, ts, 6, 6);
    const filled = painted(await hook(page, (h) => h.layerPixels(0)), W);
    expect(filled.every(([x, y]) => x! >= 4 && x! <= 14 && y! >= 4 && y! <= 14)).toBe(true);
    // Transform + Cancel changes nothing and records nothing.
    const n = await hook(page, (h) => h.undoCount());
    const pixels = await hook(page, (h) => h.layerPixels(0));
    await mini(page, 'Transform');
    await drag(page, ts, [8, 8], [12, 12]);
    await mini(page, 'Cancel');
    expect(await hook(page, (h) => h.undoCount())).toBe(n);
    expect(await hook(page, (h) => h.layerPixels(0))).toEqual(pixels);
    expect(errors).toEqual([]);
  });

  test('Ctrl+D / Ctrl+Shift+D / Ctrl+I are kept from the browser; T and V switch tools', async ({
    page,
  }) => {
    await openApp(page);
    await page.locator('canvas.canvas').click();
    const prevented = (key: string, ctrl: boolean, shift = false) =>
      page.evaluate(
        ([k, c, s]) => {
          const e = new KeyboardEvent('keydown', {
            key: k as string,
            code: `Key${(k as string).toUpperCase()}`,
            ctrlKey: c as boolean,
            shiftKey: s as boolean,
            bubbles: true,
            cancelable: true,
          });
          window.dispatchEvent(e);
          return e.defaultPrevented;
        },
        [key, ctrl, shift] as const,
      );
    await page.keyboard.press('Control+a');
    expect(await hook(page, (h) => h.hasSelection())).toBe(true);
    expect(await prevented('d', true)).toBe(true);
    expect(await hook(page, (h) => h.hasSelection())).toBe(false);
    expect(await prevented('D', true, true)).toBe(true);
    expect(await hook(page, (h) => h.hasSelection())).toBe(true);
    expect(await prevented('i', true)).toBe(true);
    expect(await hook(page, (h) => h.hasSelection())).toBe(false); // inverted "everything"
    await page.keyboard.press('v');
    expect(await hook(page, (h) => h.tool())).toBe('move');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('t');
    expect(await hook(page, (h) => h.tool())).toBe('transform');
    await page.keyboard.press('Escape');
    expect(await hook(page, (h) => h.tool())).toBe('move');
  });

  test('walk cycle: the same selection moves the pixels in every frame of the layer', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const ts = await Touchscreen.create(page);
    const { width: W } = await hook(page, (h) => h.size());
    await tool(page, 'Pencil');
    await drag(page, ts, [4, 4], [6, 4]);
    // Two more frames (copies), each gets its own extra pixel.
    for (let f = 1; f < 3; f++) {
      await page.keyboard.press('Alt+Shift+D');
      await tap(page, ts, 4, 6 + f);
    }
    expect(await hook(page, (h) => h.frameCount())).toBe(3);
    await tool(page, 'Select');
    await option(page, 'Rectangle selection');
    await drag(page, ts, [3, 3], [8, 10]);
    await option(page, 'All frames of this layer');
    await mini(page, 'Move');
    const undo0 = await hook(page, (h) => h.undoCount());
    await drag(page, ts, [5, 5], [15, 5]);
    expect(await hook(page, (h) => h.undoCount())).toBe(undo0 + 1);
    for (let f = 0; f < 3; f++) {
      const px = painted(await page.evaluate((k) => window.__pixelpad.celPixels(k), f), W);
      expect(
        px.every(([x]) => x! >= 14 && x! <= 16),
        `frame ${f}`,
      ).toBe(true);
    }
    // Select by color across all frames finds the color in every frame.
    await tool(page, 'Select');
    await option(page, 'Select by color');
    await option(page, 'All frames');
    await tap(page, ts, 14, 4);
    const b = (await hook(page, (h) => h.selectionBounds()))!;
    expect(b.y + b.h).toBeGreaterThanOrEqual(9); // includes the frame-3 pixel at y 8
    expect(errors).toEqual([]);
  });

  test('paste a PNG from the system clipboard; a too large one is refused with a message', async ({
    page,
    context,
  }) => {
    const errors = collectErrors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openApp(page);
    const put = (file: string) =>
      page.evaluate(
        async (b64) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const blob = new Blob([bytes], { type: 'image/png' });
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        },
        readFileSync(`e2e/fixtures/${file}`).toString('base64'),
      );
    await put('semi.png');
    await tool(page, 'Select');
    const n = await hook(page, (h) => h.undoCount());
    await option(page, 'Paste image from system clipboard');
    await expect.poll(() => hook(page, (h) => h.tool())).toBe('transform');
    await mini(page, 'Apply');
    expect(await hook(page, (h) => h.undoCount())).toBe(n + 1);
    const b = (await hook(page, (h) => h.selectionBounds()))!;
    expect([b.w, b.h]).toEqual([4, 3]);
    await put('too-wide.png');
    await option(page, 'Paste image from system clipboard');
    await expect(page.getByText('too large to paste')).toBeVisible();
    expect(await hook(page, (h) => h.undoCount())).toBe(n + 1);
    expect(errors).toEqual([]);
  });
});
