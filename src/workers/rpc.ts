import { FileError, isFileError, type FileErrorCode } from '../io/errors';

/** Minimal typed request/response protocol between the UI thread and a worker. */
export type Handlers = Record<string, (args: never, ctx: RpcContext) => unknown>;

/** Given to every handler: reports progress (fraction 0–1) of the current call. */
export interface RpcContext {
  progress(fraction: number): void;
}

interface Request {
  id: number;
  op: string;
  args: unknown;
}
type Response =
  | { id: number; progress: number }
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { name: string; code?: FileErrorCode; message: string } };

/** Collects ArrayBuffers one level deep so results are transferred, not copied. */
function transferables(value: unknown): Transferable[] {
  const out = new Set<ArrayBuffer>();
  const visit = (v: unknown, depth: number) => {
    if (v instanceof ArrayBuffer) out.add(v);
    else if (ArrayBuffer.isView(v) && v.buffer instanceof ArrayBuffer) out.add(v.buffer);
    else if (depth < 2 && v && typeof v === 'object')
      for (const x of Object.values(v)) visit(x, depth + 1);
  };
  visit(value, 0);
  return [...out];
}

/** Worker side: answers requests with `handlers`. */
export function serveRpc(handlers: Handlers): void {
  const scope = self as unknown as {
    onmessage: ((e: MessageEvent<Request>) => void) | null;
    postMessage(msg: Response, transfer: Transferable[]): void;
  };
  scope.onmessage = async (e) => {
    const { id, op, args } = e.data;
    try {
      const fn = handlers[op];
      if (!fn) throw new Error(`unknown op ${op}`);
      let sent = -1;
      const ctx: RpcContext = {
        // At most ~100 messages per call: only whole-percent changes are posted.
        progress: (f) => {
          const pct = Math.max(0, Math.min(100, Math.floor(f * 100)));
          if (pct === sent) return;
          sent = pct;
          scope.postMessage({ id, progress: pct / 100 }, []);
        },
      };
      const result = await (fn as (a: unknown, c: RpcContext) => unknown)(args, ctx);
      scope.postMessage({ id, ok: true, result }, transferables(result));
    } catch (err) {
      const error = isFileError(err)
        ? { name: 'FileError', code: err.code, message: err.detail }
        : { name: err instanceof Error ? err.name : 'Error', message: String(err) };
      scope.postMessage({ id, ok: false, error }, []);
    }
  };
}

type Args<F> = F extends (a: infer A, c: RpcContext) => unknown ? A : never;
type Result<F> = F extends (a: never, c: RpcContext) => infer R ? Awaited<R> : never;

/** UI side: lazily starts the worker; rejects pending calls if the worker dies. */
export class RpcClient<H extends Handlers> {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (v: unknown) => void;
      reject: (e: unknown) => void;
      onProgress?: (fraction: number) => void;
    }
  >();

  constructor(private readonly create: () => Worker) {}

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = this.create();
    w.onmessage = (e: MessageEvent<Response>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      if ('progress' in e.data) {
        p.onProgress?.(e.data.progress);
        return;
      }
      this.pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result);
      else {
        const { name, code, message } = e.data.error;
        p.reject(name === 'FileError' && code ? new FileError(code, message) : new Error(message));
      }
    };
    w.onerror = (e) => {
      e.preventDefault();
      this.fail(new Error(`worker failed: ${e.message}`));
    };
    this.worker = w;
    return w;
  }

  private fail(err: Error): void {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
  }

  call<K extends keyof H & string>(
    op: K,
    args: Args<H[K]>,
    transfer: Transferable[] = [],
    onProgress?: (fraction: number) => void,
  ): Promise<Result<H[K]>> {
    const w = this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      w.postMessage({ id, op, args } satisfies Request, transfer);
    });
  }
}
