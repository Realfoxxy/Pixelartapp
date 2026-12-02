import { test } from '@playwright/test';
import { bresenhamLine } from '../src/core/line';
import { collectErrors, expect, hook, openApp, spriteToClient, Touchscreen } from './helpers';

/** Indices of painted pixels in the active cel. */
const paintedSet = async (page: Parameters<typeof openApp>[0]) =>
  new Set(
    (await hook(page, (h) => h.pixels())).map((v, i) => (v !== 0 ? i : -1)).filter((i) => i >= 0),
  );

test.describe('hold to straighten (touch)', () => {
  test('draw, hold 600 ms, lift -> exactly a straight line, one undo step', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const { width, height } = await hook(page, (h) => h.size());
    const start = { x: 2, y: 3 };
    const end = { x: width - 4, y: Math.floor(height / 2) };
    const a = await spriteToClient(page, start.x, start.y);
    const wobble = await spriteToClient(page, Math.floor(width / 3), height - 3);
    const b = await spriteToClient(page, end.x, end.y);
    const ts = await Touchscreen.create(page);
    await ts.start(a);
    await ts.drag([a], [wobble], 6);
    await ts.drag([wobble], [b], 6);
    await page.waitForTimeout(600);
    await ts.end();
    const expected = new Set<number>();
    bresenhamLine(start.x, start.y, end.x, end.y, (x, y) => expected.add(y * width + x));
    expect(await paintedSet(page)).toEqual(expected);
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
    expect(errors).toEqual([]);
  });

  test('a stroke lifted without holding stays freehand', async ({ page }) => {
    // A pause >= the hold delay between two touch events IS a hold, so the outcome depends on
    // how fast CDP delivers the events. Use the longest hold delay and record the real event
    // gaps (same clock as the app) so the assertion follows what actually happened.
    const holdDelayMs = 1000;
    await page.addInitScript((ms) => {
      localStorage.setItem('pixelpad.settings', JSON.stringify({ version: 3, holdDelayMs: ms }));
      const w = window as unknown as { __touchTimes: number[] };
      w.__touchTimes = [];
      for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
        window.addEventListener(
          type,
          (e) => {
            if ((e as PointerEvent).pointerType === 'touch') w.__touchTimes.push(e.timeStamp);
          },
          true,
        );
      }
    }, holdDelayMs);
    await openApp(page);
    const { width, height } = await hook(page, (h) => h.size());
    const a = await spriteToClient(page, 2, 3);
    const wobble = await spriteToClient(page, Math.floor(width / 3), height - 3);
    const b = await spriteToClient(page, width - 4, Math.floor(height / 2));
    const ts = await Touchscreen.create(page);
    await ts.start(a);
    await ts.drag([a], [wobble], 6);
    await ts.drag([wobble], [b], 6);
    await ts.end();
    const painted = await paintedSet(page);
    const times = await page.evaluate(
      () => (window as unknown as { __touchTimes: number[] }).__touchTimes,
    );
    let maxGap = 0;
    for (let i = 1; i < times.length; i++) maxGap = Math.max(maxGap, times[i]! - times[i - 1]!);
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
    if (maxGap < holdDelayMs * 0.8) {
      expect(painted.has((height - 3) * width + Math.floor(width / 3))).toBe(true);
    } else {
      // The runner paused long enough to count as a hold: freehand cannot be checked here.
      test.info().annotations.push({ type: 'slow-runner', description: `gap ${maxGap} ms` });
    }
  });
});

test('Shift+click draws a line from the end of the previous stroke', async ({ page }) => {
  await openApp(page);
  const { width } = await hook(page, (h) => h.size());
  const p = await spriteToClient(page, 1, 1);
  const q = await spriteToClient(page, 9, 5);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(q.x, q.y);
  await page.keyboard.up('Shift');
  const expected = new Set<number>();
  bresenhamLine(1, 1, 9, 5, (x, y) => expected.add(y * width + x));
  expect(await paintedSet(page)).toEqual(expected);
  expect(await hook(page, (h) => h.undoCount())).toBe(2);
});

test('grid toggle hides the grid at 16x and is remembered', async ({ page }) => {
  await openApp(page);
  for (let i = 0; i < 20; i++) {
    const z = await hook(page, (h) => h.zoom());
    if (z === 16) break;
    await page.getByRole('button', { name: z < 16 ? 'Zoom in' : 'Zoom out' }).click();
  }
  expect(await hook(page, (h) => h.zoom())).toBe(16);
  const canvas = page.locator('canvas.canvas');
  const grid = page.getByRole('button', { name: /Pixel grid/ });
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0); // no brush cursor in the shots
  const withGrid = await canvas.screenshot();
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(100);
  const withoutGrid = await canvas.screenshot();
  expect(withoutGrid.equals(withGrid)).toBe(false);
  // Ctrl+' toggles it back on.
  await page.keyboard.press("Control+'");
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(100);
  expect((await canvas.screenshot()).equals(withGrid)).toBe(true);
  // The setting survives a reload.
  await grid.click();
  await page.reload();
  await expect(page.getByRole('button', { name: /Pixel grid/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test.describe('check for updates', () => {
  const open = async (page: Parameters<typeof openApp>[0]) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Check for updates' }).click();
  };

  test('reads the built version.json: latest', async ({ page }) => {
    await open(page);
    await expect(page.getByText('You are on the latest version.')).toBeVisible();
  });

  test('a newer version offers Reload, which reloads with ?v=', async ({ page }) => {
    await page.route('**/version.json', (r) =>
      r.fulfill({ contentType: 'application/json', body: '{"version":"9.9.9"}' }),
    );
    await open(page);
    await expect(page.getByText('New version 9.9.9 available.')).toBeVisible();
    await page.getByRole('button', { name: 'Reload' }).click();
    await page.waitForURL(/\?v=9\.9\.9$/);
  });

  test('invalid JSON or a network error shows a short message', async ({ page }) => {
    const errors = collectErrors(page);
    await page.route('**/version.json', (r) => r.fulfill({ body: '<html>' }));
    await open(page);
    await expect(page.getByText('Could not check for updates. Are you online?')).toBeVisible();
    await page.unroute('**/version.json');
    await page.route('**/version.json', (r) => r.abort('internetdisconnected'));
    await page.getByRole('button', { name: 'Check for updates' }).click();
    await expect(page.getByText('Could not check for updates. Are you online?')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
