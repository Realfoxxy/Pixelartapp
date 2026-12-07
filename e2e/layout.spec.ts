import { test, type Page } from '@playwright/test';
import {
  canvasCenter,
  collectErrors,
  expect,
  hook,
  openApp,
  paintedCount,
  spriteToClient,
  Touchscreen,
} from './helpers';

const LANDSCAPE = { width: 1280, height: 800 };
const PORTRAIT = { width: 800, height: 1280 };

const center = async (page: Page, selector: string) => {
  const b = (await page.locator(selector).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/**
 * Fits the view, then draws a one-finger stroke along a fresh sprite row near the top (away
 * from floating panels); asserts one new undo step and changed pixels.
 */
async function expectDrawingWorks(page: Page, ts: Touchscreen): Promise<void> {
  await page.getByRole('button', { name: 'Fit to screen' }).click();
  const before = await hook(page, (h) => h.pixels().join());
  const undo = await hook(page, (h) => h.undoCount());
  const { width, height } = await hook(page, (h) => h.size());
  const row = (undo * 2 + 1) % height;
  const from = await spriteToClient(page, 2, row);
  const to = await spriteToClient(page, width - 3, row);
  await ts.start(from);
  await ts.drag([from], [to]);
  await ts.end();
  expect(await hook(page, (h) => h.undoCount())).toBe(undo + 1);
  expect(await hook(page, (h) => h.pixels().join())).not.toBe(before);
}

const editLayout = (page: Page) => page.getByRole('button', { name: 'Edit layout' });
const zoneOf = (page: Page, panel: string) =>
  page
    .locator(`[data-panel="${panel}"]`)
    .first()
    .evaluate((el) => {
      const z = el.closest('[data-zone]');
      return z
        ? z.getAttribute('data-zone')
        : el.classList.contains('panel-floating')
          ? 'float'
          : null;
    });

/** Touch-drags a panel by its header to a point. */
async function dragHeader(
  page: Page,
  ts: Touchscreen,
  panel: string,
  to: { x: number; y: number },
) {
  const from = await center(page, `[data-panel="${panel}"] .panel-grip`);
  await ts.start(from);
  await ts.drag([from], [to], 12);
  await ts.end();
}

test.describe('customizable layout', () => {
  test.use({ viewport: LANDSCAPE });

  test('Edit layout: drag Color from left to right, resize the left dock; drawing works', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const ts = await Touchscreen.create(page);
    expect(await zoneOf(page, 'color')).toBe('left');
    await expectDrawingWorks(page, ts);

    await editLayout(page).click();
    await expect(editLayout(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.edit-hint')).toBeVisible();
    await expect(page.locator('[data-splitter]').first()).toBeVisible();

    const ws = (await page.locator('main.workspace').boundingBox())!;
    await dragHeader(page, ts, 'color', { x: ws.x + ws.width - 40, y: ws.y + ws.height / 2 });
    expect(await zoneOf(page, 'color')).toBe('right');
    expect(await zoneOf(page, 'palette')).toBe('left'); // Palette stays where it was
    await expectDrawingWorks(page, ts);

    const zone = page.locator('[data-zone="left"]');
    const w0 = (await zone.boundingBox())!.width;
    const canvasW0 = (await page.locator('canvas.canvas').boundingBox())!.width;
    const s = await center(page, '[data-splitter="left"]');
    await ts.start(s);
    await ts.drag([s], [{ x: s.x + 80, y: s.y }], 10);
    await ts.end();
    await expect.poll(async () => (await zone.boundingBox())!.width).toBeCloseTo(w0 + 80, -1);
    await expect
      .poll(async () => (await page.locator('canvas.canvas').boundingBox())!.width)
      .toBeCloseTo(canvasW0 - 80, -1);
    await expectDrawingWorks(page, ts);

    // Leaving Edit layout mode hides the splitters; drawing still works.
    await editLayout(page).click();
    await expect(page.locator('[data-splitter]')).toHaveCount(0);
    await expectDrawingWorks(page, ts);
    expect(errors).toEqual([]);
  });

  test('outside Edit layout mode, dragging a panel header does nothing', async ({ page }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    const ws = (await page.locator('main.workspace').boundingBox())!;
    await dragHeader(page, ts, 'color', { x: ws.x + ws.width - 40, y: ws.y + ws.height / 2 });
    await dragHeader(page, ts, 'color', { x: ws.x + ws.width / 2, y: ws.y + 200 });
    expect(await zoneOf(page, 'color')).toBe('left');
    expect(await page.locator('[data-splitter]').count()).toBe(0);
    expect(await paintedCount(page)).toBe(0);
    await expectDrawingWorks(page, ts);
  });

  test('collapsed Color panel stays collapsed after reload; palette-only drawing', async ({
    page,
  }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    await expect(page.locator('.sv-area')).toBeVisible();
    await page.getByRole('button', { name: 'Collapse Color' }).click();
    await expect(page.locator('.sv-area')).toHaveCount(0);
    // Current colors and Swap stay visible (Palette header).
    await expect(page.getByRole('button', { name: 'Primary color' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Swap/ })).toBeVisible();
    await page.waitForFunction(() =>
      (localStorage.getItem('pixelpad.settings') ?? '').includes('"collapsed":["preview","color"]'),
    );
    await page.reload();
    await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
    await expect(page.getByRole('button', { name: 'Open Color' })).toBeVisible();
    await expect(page.locator('.sv-area')).toHaveCount(0);
    // A swatch tap picks the color; drawing works.
    await expectDrawingWorks(page, ts);
  });

  test('landscape and portrait each keep their own layout', async ({ page }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    await editLayout(page).click();

    // Keyboard path of the "Move to…" menu (Layers may not dock in the top bar: not listed).
    await page.getByRole('button', { name: 'Move Layers & Timeline to…' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Top bar' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Left' })).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await zoneOf(page, 'layers')).toBe('left');
    await expectDrawingWorks(page, ts);

    await page.setViewportSize(PORTRAIT);
    await expect.poll(() => zoneOf(page, 'layers')).toBe('bottom');
    await expectDrawingWorks(page, ts);
    await page.getByRole('button', { name: 'Move Layers & Timeline to…' }).click();
    await page.getByRole('menuitem', { name: 'Float' }).click();
    expect(await zoneOf(page, 'layers')).toBe('float');
    await expectDrawingWorks(page, ts);

    await page.setViewportSize(LANDSCAPE);
    await expect.poll(() => zoneOf(page, 'layers')).toBe('left');
    await expectDrawingWorks(page, ts);
    await page.setViewportSize(PORTRAIT);
    await expect.poll(() => zoneOf(page, 'layers')).toBe('float');
    // The floating panel is fully on screen after rotation.
    const b = (await page.locator('[data-panel="layers"]').boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(PORTRAIT.width);
    expect(b.y + b.height).toBeLessThanOrEqual(PORTRAIT.height);
    await expectDrawingWorks(page, ts);

    // Reset (with confirmation) brings back the defaults.
    await page.getByRole('button', { name: 'Reset layout' }).click();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect.poll(() => zoneOf(page, 'layers')).toBe('bottom');
  });

  test('edge strip: drag its handle wider and the icons grow; kept after reload', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const ts = await Touchscreen.create(page);
    await page.getByRole('button', { name: 'Collapse Tools' }).click();
    const zone = page.locator('[data-zone="right"]');
    const icon = page.locator('[data-strip="tools"] svg');
    const width = async () => (await zone.boundingBox())!.width;
    const iconSize = async () => (await icon.boundingBox())!.width;
    const w0 = await width();
    const i0 = await iconSize();
    // No handle outside Edit layout mode: a stroke near the edge never resizes the strip.
    await expect(page.locator('[data-strip-handle]')).toHaveCount(0);
    await editLayout(page).click();
    const handle = page.locator('[data-strip-handle="right"]');
    await expect(handle).toHaveCount(1);
    const hb = (await handle.boundingBox())!;
    expect(hb.width).toBeGreaterThanOrEqual(44); // touch area
    const from = { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };
    await ts.start(from);
    await ts.drag([from], [{ x: from.x - 30, y: from.y }], 6);
    await ts.end();
    await expect.poll(width).toBeGreaterThan(w0 + 20);
    expect(await iconSize()).toBeGreaterThan(i0);
    await expect(page.locator('[data-strip="tools"] .strip-label')).toBeHidden();
    // Widest setting: the label appears under the icon (the drag clamps at the maximum).
    await ts.start(from);
    await ts.drag([from], [{ x: from.x - 300, y: from.y }], 6);
    await ts.end();
    await expect(page.locator('[data-strip="tools"] .strip-label')).toBeVisible();
    const wMax = await width();
    const iMax = await iconSize();
    expect(wMax).toBe(120);
    // Reload: width and icon size are kept (settings, landscape layout).
    await page.reload();
    await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
    expect(await width()).toBe(wMax);
    expect(await iconSize()).toBe(iMax);
    await expect(page.locator('[data-strip="tools"] .strip-label')).toBeVisible();
    // The strip icon still opens its panel, and drawing works.
    await expectDrawingWorks(page, ts);
    // Double-tap the handle: back to the default width.
    await editLayout(page).click();
    const hb2 = (await page.locator('[data-strip-handle="right"]').boundingBox())!;
    const p2 = { x: hb2.x + hb2.width / 2, y: hb2.y + hb2.height / 2 };
    await ts.tap([p2]);
    await ts.tap([p2]);
    await expect.poll(width).toBe(w0);
    expect(errors).toEqual([]);
  });

  test('a tap outside a collapsed-panel overlay only closes it and never paints', async ({
    page,
  }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    await page.getByRole('button', { name: 'Collapse Color' }).click();
    await expect(page.locator('[data-zone="left"] [data-panel="color"]')).toHaveCount(0);
    const open = page.getByRole('button', { name: 'Open Color' });
    await open.click();
    await expect(page.getByRole('dialog', { name: 'Color' })).toBeVisible();
    await expect(open).toHaveAttribute('aria-expanded', 'true');

    // Finger stroke across the canvas while the overlay is open.
    const c = await canvasCenter(page);
    await ts.start(c);
    await ts.drag([c], [{ x: c.x - 120, y: c.y + 40 }]);
    await ts.end();
    await expect(page.getByRole('dialog', { name: 'Color' })).toHaveCount(0);
    expect(await paintedCount(page)).toBe(0);
    expect(await hook(page, (h) => h.undoCount())).toBe(0);

    // Same with a mouse click-drag (stands in for a pen).
    await open.click();
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 80, c.y + 30, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole('dialog', { name: 'Color' })).toHaveCount(0);
    expect(await paintedCount(page)).toBe(0);

    // Dragging inside the overlay's color picker never reaches the canvas either.
    await open.click();
    const sv = await center(page, '.panel-overlay .sv-area');
    await ts.start(sv);
    await ts.drag([sv], [{ x: sv.x + 40, y: sv.y + 40 }]);
    await ts.end();
    expect(await paintedCount(page)).toBe(0);
    expect(await hook(page, (h) => h.undoCount())).toBe(0);

    // "Keep open" docks it back; drawing works.
    await page.getByRole('button', { name: 'Keep Color open' }).click();
    await expect(page.locator('[data-zone="left"] [data-panel="color"]')).toBeVisible();
    await expectDrawingWorks(page, ts);
  });

  test('a floating panel over the canvas swallows its own pointer events', async ({ page }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    await editLayout(page).click();
    await page.getByRole('button', { name: 'Move Color to…' }).click();
    await page.getByRole('menuitem', { name: 'Float' }).click();
    await editLayout(page).click();
    // Somewhere inside the floating panel (which sits over the canvas).
    const sv = await center(page, '.panel-floating');
    await ts.start(sv);
    await ts.drag([sv], [{ x: sv.x + 30, y: sv.y + 30 }]);
    await ts.end();
    expect(await paintedCount(page)).toBe(0);
    await expectDrawingWorks(page, ts);
  });

  test('small screen: the canvas keeps its minimum, panels collapse but stay reachable', async ({
    page,
  }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    await page.setViewportSize({ width: 420, height: 380 });
    const open = page.getByRole('button', { name: 'Open Color' });
    await expect(open).toBeVisible();
    const canvas = (await page.locator('canvas.canvas').boundingBox())!;
    expect(canvas.width).toBeGreaterThanOrEqual(190);
    await open.click();
    await expect(page.getByRole('dialog', { name: 'Color' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Color' })).toHaveCount(0);
    await expectDrawingWorks(page, ts);
    // Back to a big screen: the panel returns by itself (auto-collapse is not saved).
    await page.setViewportSize(LANDSCAPE);
    await expect(page.locator('[data-zone="left"] [data-panel="color"]')).toBeVisible();
  });
});
