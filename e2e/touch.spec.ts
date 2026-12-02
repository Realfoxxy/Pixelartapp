import { test } from '@playwright/test';
import {
  canvasCenter,
  collectErrors,
  expect,
  hook,
  openApp,
  paintedCount,
  Touchscreen,
} from './helpers';

test.describe('touch input (tablet emulation)', () => {
  test('one finger draws a stroke as one undo step', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const ts = await Touchscreen.create(page);
    const c = await canvasCenter(page);
    await ts.start(c);
    await ts.drag([c], [{ x: c.x + 120, y: c.y + 60 }]);
    await ts.end();
    expect(await paintedCount(page)).toBeGreaterThan(3);
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
    expect(errors).toEqual([]);
  });

  test('a two-finger pinch zooms and never draws', async ({ page }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    const c = await canvasCenter(page);
    const zoomBefore = await hook(page, (h) => h.zoom());
    const a = { x: c.x - 40, y: c.y };
    const b = { x: c.x + 40, y: c.y };
    await ts.start(a, b);
    await ts.drag(
      [a, b],
      [
        { x: c.x - 200, y: c.y },
        { x: c.x + 200, y: c.y },
      ],
      10,
    );
    await ts.end();
    expect(await hook(page, (h) => h.zoom())).toBeGreaterThan(zoomBefore);
    expect(await paintedCount(page)).toBe(0);
    expect(await hook(page, (h) => h.undoCount())).toBe(0);
  });

  test('two-finger tap undoes, three-finger tap redoes', async ({ page }) => {
    await openApp(page);
    const ts = await Touchscreen.create(page);
    const c = await canvasCenter(page);
    await ts.start(c);
    await ts.drag([c], [{ x: c.x + 100, y: c.y }]);
    await ts.end();
    const painted = await paintedCount(page);
    expect(painted).toBeGreaterThan(0);

    await ts.tap([c, { x: c.x + 60, y: c.y + 10 }]);
    expect(await paintedCount(page)).toBe(0);
    expect(await hook(page, (h) => [h.undoCount(), h.redoCount()])).toEqual([0, 1]);

    await ts.tap([c, { x: c.x + 60, y: c.y }, { x: c.x + 30, y: c.y + 60 }]);
    expect(await paintedCount(page)).toBe(painted);
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
  });

  test('palm rejection: after a pen is used, a finger only navigates', async ({ page }) => {
    await openApp(page);
    const cdp = await page.context().newCDPSession(page);
    const c = await canvasCenter(page);
    const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) =>
      cdp.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: 1,
        pointerType: 'pen',
      });
    await pen('mousePressed', c.x, c.y);
    await pen('mouseMoved', c.x + 40, c.y);
    await pen('mouseReleased', c.x + 40, c.y);
    const afterPen = await paintedCount(page);
    expect(afterPen).toBeGreaterThan(0);

    const ts = await Touchscreen.create(page);
    await ts.start({ x: c.x, y: c.y + 80 });
    await ts.drag([{ x: c.x, y: c.y + 80 }], [{ x: c.x + 150, y: c.y + 120 }]);
    await ts.end();
    expect(await paintedCount(page)).toBe(afterPen);
    expect(await hook(page, (h) => h.undoCount())).toBe(1);
  });
});
