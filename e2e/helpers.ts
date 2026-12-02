import { expect, type CDPSession, type Page } from '@playwright/test';
import type { TestHook } from '../src/e2e/testHook';

declare global {
  interface Window {
    __pixelpad: TestHook;
  }
}

/** Opens the app with empty storage and waits until autosave/restore has settled. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await page.waitForFunction(() => window.__pixelpad?.autosaveState() === 'on');
}

export const hook = <T>(page: Page, fn: (h: TestHook) => T | Promise<T>): Promise<T> =>
  page.evaluate(`(${fn.toString()})(window.__pixelpad)`) as Promise<T>;

export const paintedCount = (page: Page) =>
  hook(page, (h) => h.pixels().filter((v) => v !== 0).length);

/** Screen position (CSS px) of the centre of sprite pixel (sx, sy), read from the live view. */
export async function spriteToClient(page: Page, sx: number, sy: number) {
  const box = (await page.locator('canvas.canvas').boundingBox())!;
  const { zoom, width, height } = await hook(page, (h) => ({ zoom: h.zoom(), ...h.size() }));
  // After "fit", the sprite is centred in the canvas.
  const left = box.x + box.width / 2 - (width * zoom) / 2;
  const top = box.y + box.height / 2 - (height * zoom) / 2;
  return { x: left + (sx + 0.5) * zoom, y: top + (sy + 0.5) * zoom };
}

type Point = { x: number; y: number };

/**
 * Real multi-touch through Chromium's DevTools protocol: the page receives genuine
 * pointerType="touch" Pointer Events (several fingers at once).
 */
export class Touchscreen {
  private constructor(private readonly cdp: CDPSession) {}

  static async create(page: Page): Promise<Touchscreen> {
    return new Touchscreen(await page.context().newCDPSession(page));
  }

  private send(type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) {
    return this.cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((p, id) => ({
        x: p.x,
        y: p.y,
        id,
        radiusX: 4,
        radiusY: 4,
        force: 1,
      })),
    });
  }

  start = (...points: Point[]) => this.send('touchStart', points);
  move = (...points: Point[]) => this.send('touchMove', points);
  end = () => this.send('touchEnd', []);

  /** Moves all fingers from `from` to `to` in `steps` steps. */
  async drag(from: Point[], to: Point[], steps = 8): Promise<void> {
    for (let i = 1; i <= steps; i++) {
      await this.move(
        ...from.map((f, k) => ({
          x: f.x + ((to[k]!.x - f.x) * i) / steps,
          y: f.y + ((to[k]!.y - f.y) * i) / steps,
        })),
      );
    }
  }

  /** Quick tap with N fingers at once (a gesture, not a stroke). */
  async tap(points: Point[]): Promise<void> {
    await this.start(...points);
    await this.end();
  }
}

/** Collects uncaught page errors; assert it is empty at the end of a test. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

export const canvasCenter = async (page: Page): Promise<Point> => {
  const b = (await page.locator('canvas.canvas').boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

export { expect };
