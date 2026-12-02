import { getBrush } from '../core/brush';
import { mulberry32, sprayDots, sprayRate } from '../core/spray';
import { optionsOf, Stroke } from './stroke';
import type { Tool, ToolContext } from './tool';

/** Max frame time counted per tick, so a stalled tab does not spray a burst on return. */
const MAX_TICK_MS = 100;

/**
 * Spray: while pressed, scatters single pixels inside a circle of the spray radius at a rate set
 * by the density (keeps spraying while the pointer holds still: tick()). Ink modes apply; one
 * undo step per stroke; clipped to the selection.
 */
export function createSprayTool(): Tool {
  const stroke = new Stroke();
  const painter = stroke.painter;
  let rnd: () => number = mulberry32(1);
  let cx = 0;
  let cy = 0;
  let radius = 8;
  let rate = 100;
  let carry = 0;
  const plot = (x: number, y: number) => painter.plot(x, y);

  const spray = (count: number) => {
    sprayDots(cx, cy, radius, count, rnd, plot);
    stroke.flush();
  };

  return {
    id: 'spray',
    options: { ink: true, spray: true },
    down(ctx: ToolContext, x: number, y: number) {
      const o = optionsOf(ctx);
      rnd = ctx.random ?? mulberry32((Math.random() * 0xffffffff) >>> 0);
      radius = o.sprayRadius;
      rate = sprayRate(radius, o.sprayDensity);
      stroke.begin(ctx);
      cx = x;
      cy = y;
      carry = 0;
      spray(Math.max(1, Math.round(rate / 30)));
    },
    move(x: number, y: number) {
      cx = x;
      cy = y;
    },
    tick(dtMs: number) {
      if (!stroke.active) return;
      carry += (rate * Math.min(dtMs, MAX_TICK_MS)) / 1000;
      const n = Math.floor(carry);
      if (n <= 0) return;
      carry -= n;
      spray(n);
    },
    up() {
      stroke.finish('Spray');
    },
    cancel() {
      stroke.cancel();
    },
    preview(x, y, o) {
      const d = o.sprayRadius * 2 + 1;
      const b = getBrush(d, 'circle');
      return { x: x - b.offset, y: y - b.offset, w: b.span, h: b.span, mask: b.mask };
    },
  };
}
