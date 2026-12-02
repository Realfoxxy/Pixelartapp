import type { FillRequest, FillResult, FillRunner } from '../tools/tool';
import { computeFill } from '../tools/bucketTool';
import { RpcClient } from './rpc';
import type { PaintOps } from './paintOps';

/** Large flood fills run here, off the UI thread. */
export const paintWorker = new RpcClient<PaintOps>(
  () =>
    new Worker(new URL('./paint.worker.ts', import.meta.url), { type: 'module', name: 'paint' }),
);

/** Canvases with more pixels than this fill in the worker; smaller ones fill instantly. */
export const WORKER_FILL_PIXELS = 512 * 512;

/**
 * Bucket fill runner: small canvases on this thread (no latency), large ones in the paint
 * worker. The worker gets copies of the pixels and selection (the document keeps its own).
 */
export const runFill: FillRunner = (req: FillRequest) => {
  if (req.width * req.height <= WORKER_FILL_PIXELS || typeof Worker === 'undefined') {
    return computeFill(req);
  }
  const pixels = req.pixels.slice();
  const sel = req.sel ? req.sel.slice() : null;
  const transfer: Transferable[] = [pixels.buffer];
  if (sel) transfer.push(sel.buffer);
  return paintWorker
    .call('fillRegion', { ...req, pixels, sel }, transfer)
    .catch((): FillResult => computeFill(req));
};
