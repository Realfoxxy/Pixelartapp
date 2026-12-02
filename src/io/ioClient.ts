import { RpcClient } from '../workers/rpc';
import type { IoOps } from './ioOps';

/** Heavy file work (encode/decode) runs here, off the UI thread. */
export const ioWorker = new RpcClient<IoOps>(
  () => new Worker(new URL('./io.worker.ts', import.meta.url), { type: 'module', name: 'io' }),
);
