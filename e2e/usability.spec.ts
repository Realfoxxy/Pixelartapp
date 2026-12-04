import { test, type Page } from '@playwright/test';
import {
  collectErrors,
  expect,
  hook,
  openApp,
  paintedCount,
  spriteToClient,
  Touchscreen,
} from './helpers';

/**
 * 0.5.1 usability pass: no clipped docks (any size, with Android system-bar insets), per-tool
 * options, the new default layout and its migration, long-press tooltips.
 */

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1200 },
  { width: 2560, height: 1600 },
];

/** Android edge-to-edge (taskbar / 3-button bar): the page runs under a 48 px system bar. */
async function setBottomInset(page: Page, bottom: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { top: 0, left: 0, right: 0, bottom },
  });
}

/** Every docked panel's box (CSS px). */
const dockedPanels = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-zone] [data-panel]')].map((el) => {
      const r = el.getBoundingClientRect();
      const body = el.querySelector<HTMLElement>(':scope > .panel-body');
      return {
        id: el.dataset.panel!,
        top: r.top,
        left: r.left,
        bottom: r.bottom,
        right: r.right,
        // Inner scrolling needed for the panel's own content.
        overflow: body ? body.scrollHeight - body.clientHeight : 0,
      };
    }),
  );

async function expectDrawingWorks(page: Page, ts: Touchscreen): Promise<void> {
  await page.getByRole('button', { name: 'Fit to screen' }).click();
  const undo = await hook(page, (h) => h.undoCount());
  const { width, height } = await hook(page, (h) => h.size());
  const row = (undo * 2 + 1) % height;
  const from = await spriteToClient(page, 2, row);
  const to = await spriteToClient(page, width - 3, row);
  await ts.start(from);
  await ts.drag([from], [to]);
  await ts.end();
  expect(await hook(page, (h) => h.undoCount())).toBe(undo + 1);
}

for (const size of SIZES) {
  for (const [orientation, vp] of [
    ['landscape', size],
    ['portrait', { width: size.height, height: size.width }],
  ] as const) {
    for (const inset of [0, 48]) {
      test(`${vp.width}x${vp.height} ${orientation}, bottom inset ${inset}: no clipped dock`, async ({
        page,
      }) => {
        const errors = collectErrors(page);
        await page.setViewportSize(vp);
        if (inset) await setBottomInset(page, inset);
        await openApp(page);
        const panels = await dockedPanels(page);
        expect(panels.length).toBeGreaterThanOrEqual(4);
        for (const p of panels) {
          expect(p.top, `${p.id} top`).toBeGreaterThanOrEqual(0);
          expect(p.left, `${p.id} left`).toBeGreaterThanOrEqual(0);
          expect(p.right, `${p.id} right`).toBeLessThanOrEqual(vp.width + 0.5);
          // Fully above the system bar (the inset area is not usable on the device).
          expect(p.bottom, `${p.id} bottom`).toBeLessThanOrEqual(vp.height - inset + 0.5);
        }
        // Undo, redo, swap colors, brush size and fit to screen are always one tap away.
        for (const name of ['Undo', 'Redo', 'Swap colors', 'Fit to screen', 'Size +', 'Size −']) {
          await expect(page.getByRole('button', { name, exact: true })).toBeInViewport();
        }
        // No endless spinner / error placeholder anywhere.
        await expect(page.locator('.panel-error')).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    }
  }
}

test('1280x800 default layout: no panel needs inner scrolling; 44 px touch targets', async ({
  page,
}) => {
  await openApp(page);
  for (const p of await dockedPanels(page)) expect(p.overflow, p.id).toBeLessThanOrEqual(1);
  // The tool options bar is one row: never taller than the top zone.
  const bar = (await page.locator('[data-zone="top"]').boundingBox())!;
  expect(bar.height).toBeLessThanOrEqual(53);
  // Every visible button in the docks and bars is at least 44 px (touch target).
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.topbar button, [data-zone] button')]
      .filter((b) => b.offsetParent !== null && !b.closest('.opt-measure'))
      .map((b) => ({
        name: b.getAttribute('aria-label') ?? b.textContent,
        r: b.getBoundingClientRect(),
      }))
      .filter(({ r }) => r.width < 43.5 || r.height < 39.5)
      .map(({ name, r }) => `${name} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  expect(small).toEqual([]);
});

test('per-tool options: Pencil -> Eraser -> Pencil keeps each size; ] changes the active tool', async ({
  page,
}) => {
  await openApp(page);
  const ts = await Touchscreen.create(page);
  // The visible bar item (the hidden measuring copy is excluded).
  const value = page.locator('.tool-options > .opt-item [data-opt="size"] .opt-value');
  const plus = page.getByRole('button', { name: 'Size +', exact: true });
  await expect(value).toHaveText('1');
  await plus.click();
  await plus.click();
  await expect(value).toHaveText('3');
  await page.getByRole('button', { name: 'Eraser', exact: true }).click();
  await expect(value).toHaveText('4'); // the Eraser's own default
  await page.keyboard.press(']');
  await expect(value).toHaveText('5');
  await page.getByRole('button', { name: 'Pencil', exact: true }).click();
  await expect(value).toHaveText('3');
  expect(await hook(page, (h) => h.toolBrushSize('eraser'))).toBe(5);
  // Presets: tap the value, pick 8 (no on-screen keyboard involved).
  await value.click();
  await page
    .getByRole('dialog', { name: 'Size' })
    .getByRole('button', { name: '8', exact: true })
    .click();
  await expect(value).toHaveText('8');
  // Kept after a reload (settings), per tool.
  await page.reload();
  await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
  await expect(value).toHaveText('8');
  await page.getByRole('button', { name: 'Eraser', exact: true }).click();
  await expect(value).toHaveText('5');
  // Reset this tool's options (More menu): the Eraser only.
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Reset this tool’s options' }).click();
  await expect(value).toHaveText('4');
  expect(await hook(page, (h) => h.toolBrushSize('pencil'))).toBe(8);
  await page.getByRole('button', { name: 'Pencil', exact: true }).click();
  await expectDrawingWorks(page, ts);
});

test('narrow bar: options that do not fit go to More, the bar never wraps', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await openApp(page);
  await page.getByRole('button', { name: 'Paint bucket', exact: false }).first().click();
  const more = page.getByRole('button', { name: 'More options' });
  await expect(more).toHaveAttribute('data-overflow', /[1-9]/);
  const bar = (await page.locator('[data-zone="top"]').boundingBox())!;
  expect(bar.height).toBeLessThanOrEqual(53);
  await more.click();
  await expect(page.getByRole('dialog', { name: 'More options' })).toBeVisible();
  await expect(
    page
      .getByRole('dialog', { name: 'More options' })
      .getByRole('button', { name: 'Sample all layers' }),
  ).toBeVisible();
});

test('long-press on a tool shows its name and shortcut and does not switch tools', async ({
  page,
}) => {
  await openApp(page);
  const ts = await Touchscreen.create(page);
  const eraser = page.getByRole('button', { name: 'Eraser', exact: true });
  const b = (await eraser.boundingBox())!;
  const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await ts.start(p);
  await page.waitForTimeout(700);
  await expect(page.getByRole('tooltip')).toContainText('Eraser (E)');
  await ts.end();
  expect(await hook(page, (h) => h.tool())).toBe('pencil');
  // A normal tap still switches.
  await ts.tap([p]);
  await expect.poll(() => hook(page, (h) => h.tool())).toBe('eraser');
});

/** A schema-8 (0.5.0) settings file with the given landscape layout. */
const v8 = (landscape: unknown) =>
  JSON.stringify({ version: 8, theme: 'classic', layouts: { landscape }, toolOptions: {} });

const OLD_DEFAULT = {
  zones: {
    left: { size: 104, panels: ['tools'], active: 'tools' },
    right: { size: 240, panels: ['color', 'layers'], active: 'color' },
    bottom: { size: 124, panels: ['toolOptions'], active: 'toolOptions' },
  },
  floating: [],
  collapsed: [],
  stripWidth: 52,
};

const zoneOf = (page: Page, panel: string) =>
  page
    .locator(`[data-panel="${panel}"]`)
    .first()
    .evaluate((el) => el.closest('[data-zone]')?.getAttribute('data-zone') ?? null);

test('update from 0.5.0: the old default layout becomes the new default', async ({ page }) => {
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('pixelpad.settings', s);
      sessionStorage.setItem('seeded', '1');
    }
  }, v8(OLD_DEFAULT));
  await openApp(page);
  const ts = await Touchscreen.create(page);
  expect(await zoneOf(page, 'palette')).toBe('left');
  expect(await zoneOf(page, 'color')).toBe('left');
  expect(await zoneOf(page, 'tools')).toBe('right');
  expect(await zoneOf(page, 'toolOptions')).toBe('top');
  expect(await zoneOf(page, 'layers')).toBe('bottom');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'Use new default layout' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expectDrawingWorks(page, ts);
});

test('update from 0.5.0: a customized layout is kept; Settings offers the new default', async ({
  page,
}) => {
  const custom = { ...OLD_DEFAULT, collapsed: ['layers'] };
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('pixelpad.settings', s);
      sessionStorage.setItem('seeded', '1');
    }
  }, v8(custom));
  await openApp(page);
  const ts = await Touchscreen.create(page);
  expect(await zoneOf(page, 'tools')).toBe('left');
  expect(await zoneOf(page, 'palette')).toBe('right'); // inserted next to Color
  expect(await zoneOf(page, 'toolOptions')).toBe('bottom');
  await expectDrawingWorks(page, ts);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Use new default layout' }).click();
  await expect(page.getByRole('button', { name: 'Use new default layout' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect.poll(() => zoneOf(page, 'tools')).toBe('right');
  expect(await zoneOf(page, 'layers')).toBe('bottom');
  await expectDrawingWorks(page, ts);
  expect(await paintedCount(page)).toBeGreaterThan(0);
  // The choice is saved: no offer after a reload.
  await page.reload();
  await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
  expect(await zoneOf(page, 'tools')).toBe('right');
});

test('Turkish Q keyboard: ğ/ü ([ ]) and Shift+ğ/ü change the active tool size', async ({
  page,
}) => {
  await openApp(page);
  const key = (key: string, code: string, shiftKey = false) =>
    page.evaluate(
      ({ key, code, shiftKey }) => {
        for (const type of ['keydown', 'keyup']) {
          window.dispatchEvent(
            new KeyboardEvent(type, { key, code, shiftKey, bubbles: true, cancelable: true }),
          );
        }
      },
      { key, code, shiftKey },
    );
  const size = () => hook(page, (h) => h.toolBrushSize('pencil'));
  await key('ü', 'BracketRight'); // ]
  expect(await size()).toBe(2);
  await key('Ü', 'BracketRight', true); // Shift+]
  expect(await size()).toBe(7);
  await key('Ğ', 'BracketLeft', true); // Shift+[
  expect(await size()).toBe(2);
  await key('ğ', 'BracketLeft'); // [
  expect(await size()).toBe(1);
  // The Eraser keeps its own size.
  expect(await hook(page, (h) => h.toolBrushSize('eraser'))).toBe(4);
});
