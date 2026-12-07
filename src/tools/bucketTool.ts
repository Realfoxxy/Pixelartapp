import { fillRegion } from '../core/floodFill';
import { flattenFrame } from '../core/flatten';
import type { DocumentSession } from '../state/documentSession';
import { optionsOf, Stroke } from './stroke';
import {
  pixelCursor,
  type FillRequest,
  type FillResult,
  type Tool,
  type ToolContext,
} from './tool';

/** Synchronous fill-region computation (also what the paint worker runs). */
export function computeFill(req: FillRequest): FillResult {
  const mask = new Uint8Array(req.width * req.height);
  const bounds = fillRegion(
    req.pixels,
    req.width,
    req.height,
    req.x,
    req.y,
    req.opts,
    req.sel,
    mask,
  );
  return { mask, bounds };
}

/**
 * Paint bucket: scanline flood fill (contiguous) or global replace, tolerance 0–255,
 * 4/8-connectivity, optionally matching on all visible layers. The region never crosses the
 * selection border. The fill is applied on release as one undo step; on large canvases the region
 * is computed by a worker (ctx.runFill) and applied when it arrives, unless the document
 * changed meanwhile.
 */
export function createBucketTool(): Tool {
  const stroke = new Stroke();
  let seq = 0;
  let downCtx: ToolContext | null = null;
  let downX = 0;
  let downY = 0;

  const apply = (ctx: ToolContext, res: FillResult) => {
    if (!res.bounds || res.bounds.w <= 0) return;
    stroke.begin(ctx);
    stroke.painter.region(res.mask, res.bounds);
    stroke.flush();
    stroke.finish('Fill');
  };

  return {
    id: 'bucket',
    options: { ink: true, bucket: true },
    down(ctx: ToolContext, x: number, y: number) {
      // Filled on release, so a touch long-press (eyedropper) cancels the fill.
      downCtx = ctx;
      downX = x;
      downY = y;
    },
    move() {},
    up() {
      const ctx = downCtx;
      downCtx = null;
      if (ctx) fill(ctx, downX, downY);
    },
    cancel() {
      downCtx = null;
      seq++;
    },
    preview: (x, y) => pixelCursor(x, y),
  };

  function fill(ctx: ToolContext, x: number, y: number): void {
    const session: DocumentSession = ctx.session;
    if (session.recorder.active) return;
    const o = optionsOf(ctx);
    const { sprite } = session;
    // An empty cel matches as fully transparent (it is created only if the fill paints).
    const image = session.quickMask?.image ?? session.activeCelOrNull?.image ?? null;
    const pixels =
      o.bucketSampleAll && !session.quickMask
        ? flattenFrame(sprite, session.activeFrame).pixels
        : (image?.pixels ?? new Uint32Array(sprite.width * sprite.height));
    const req: FillRequest = {
      pixels,
      width: sprite.width,
      height: sprite.height,
      x,
      y,
      opts: {
        contiguous: o.bucketContiguous,
        tolerance: o.bucketTolerance,
        connectivity: o.bucketConnectivity,
      },
      sel: ctx.mask,
    };
    if (x < 0 || y < 0 || x >= sprite.width || y >= sprite.height) return;
    const run = ctx.runFill ?? computeFill;
    const result = run(req);
    if (!(result instanceof Promise)) {
      apply(ctx, result);
      return;
    }
    const mine = ++seq;
    const version = session.contentVersion;
    const selection = session.selection;
    void result.then(
      (res) => {
        // Apply only if nothing changed meanwhile (an edit, undo, layer or selection change).
        const same =
          mine === seq &&
          session.contentVersion === version &&
          !session.recorder.active &&
          session.drawBlock === null &&
          (session.quickMask?.image ?? session.activeCelOrNull?.image ?? null) === image &&
          session.selection === selection;
        if (same) apply(ctx, res);
      },
      () => {
        // Worker failed (e.g. out of memory): nothing was changed.
      },
    );
  }
}
