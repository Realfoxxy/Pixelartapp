import { test } from '@playwright/test';
import {
  collectErrors,
  expect,
  hook,
  openApp,
  paintedCount,
  spriteToClient,
  Touchscreen,
} from './helpers';

/** One-finger drag between sprite pixels (real touch events). */
async function touchDrag(
  page: Parameters<typeof openApp>[0],
  ts: Touchscreen,
  a: number[],
  b: number[],
) {
  const from = await spriteToClient(page, a[0]!, a[1]!);
  const to = await spriteToClient(page, b[0]!, b[1]!);
  await ts.start(from);
  await ts.drag([from], [to], 6);
  await ts.end();
}

const tool = (page: Parameters<typeof openApp>[0], name: string) =>
  page.getByRole('button', { name, exact: true }).click();

test.describe('Phase 2 drawing tools (touch)', () => {
  test('rectangle: live preview while dragging, one undo step', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await tool(page, 'Rectangle');
    const ts = await Touchscreen.create(page);
    const from = await spriteToClient(page, 2, 2);
    const to = await spriteToClient(page, 11, 7);
    await ts.start(from);
    await ts.drag([from], [to], 6);
    // Preview = the final pixels, before the finger lifts (the last move may still be queued).
    await expect.poll(() => paintedCount(page)).toBe(2 * 10 + 2 * 4);
    await ts.end();
    expect(await paintedCount(page)).toBe(28);
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
    expect(errors).toEqual([]);
  });

  test('curve: drag, bend a handle, commit with the toolbar button', async ({ page }) => {
    await openApp(page);
    await tool(page, 'Curve');
    const ts = await Touchscreen.create(page);
    await touchDrag(page, ts, [2, 16], [29, 16]);
    expect(await hook(page, (h) => h.pendingShape())).toBe(true);
    const straight = await hook(page, (h) => h.pixels());
    // Control point 1 sits at 1/3 of the line: (11, 16).
    await touchDrag(page, ts, [11, 16], [11, 2]);
    expect(await hook(page, (h) => h.pixels())).not.toEqual(straight);
    expect(await hook(page, (h) => h.undoCount())).toBe(0);
    await page.getByRole('button', { name: 'Commit shape' }).click();
    expect(await hook(page, (h) => h.pendingShape())).toBe(false);
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
  });

  test('Escape cancels a pending polygon; tapping the first vertex commits one', async ({
    page,
  }) => {
    await openApp(page);
    await tool(page, 'Polygon');
    const ts = await Touchscreen.create(page);
    const tap = async (x: number, y: number) => {
      await ts.start(await spriteToClient(page, x, y));
      await ts.end();
    };
    await tap(2, 2);
    await tap(20, 2);
    await page.keyboard.press('Escape');
    expect(await paintedCount(page)).toBe(0);
    expect(await hook(page, (h) => h.pendingShape())).toBe(false);
    await tap(2, 2);
    await tap(20, 2);
    await tap(20, 20);
    await tap(2, 2);
    expect(await hook(page, (h) => h.pendingShape())).toBe(false);
    expect(await paintedCount(page)).toBeGreaterThan(40); // outline (default)
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
  });

  test('rectangle select + bucket: the fill stops at the selection border', async ({ page }) => {
    await openApp(page);
    await tool(page, 'Select');
    const ts = await Touchscreen.create(page);
    await touchDrag(page, ts, [4, 4], [13, 9]);
    expect(await hook(page, (h) => h.selectionBounds())).toEqual({ x: 4, y: 4, w: 10, h: 6 });
    await tool(page, 'Paint bucket');
    await ts.start(await spriteToClient(page, 6, 6));
    await ts.end();
    const px = await hook(page, (h) => h.pixels());
    const size = await hook(page, (h) => h.size());
    px.forEach((v, i) => {
      const x = i % size.width;
      const y = Math.floor(i / size.width);
      const inside = x >= 4 && x < 14 && y >= 4 && y < 10;
      expect(v !== 0, `${x},${y}`).toBe(inside);
    });
    expect(await hook(page, (h) => h.undoCount())).toBe(2);
    // Tap with the select tool clears the selection (one more undo step).
    await tool(page, 'Select');
    await ts.start(await spriteToClient(page, 25, 25));
    await ts.end();
    expect(await hook(page, (h) => h.selectionBounds())).toBeNull();
  });

  test('zoom tool tap zooms in; tool options persist across reloads', async ({ page }) => {
    await openApp(page);
    await tool(page, 'Hand (pan)');
    await tool(page, 'Zoom');
    const z = await hook(page, (h) => h.zoom());
    const ts = await Touchscreen.create(page);
    await ts.start(await spriteToClient(page, 16, 16));
    await ts.end();
    expect(await hook(page, (h) => h.zoom())).toBeGreaterThan(z);
    await tool(page, 'Pencil');
    const ink = page.getByRole('group', { name: 'Ink' });
    await ink.getByRole('button', { name: 'Alpha compositing' }).click();
    await page.reload();
    await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
    await tool(page, 'Pencil');
    await expect(ink.getByRole('button', { name: 'Alpha compositing' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Per tool: the Line tool keeps its own ink.
    await tool(page, 'Line');
    await expect(ink.getByRole('button', { name: 'Simple' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
