import { RpcClient } from '../workers/rpc';
import type { ProjectSnapshot } from './projectFormat';
import type { ProjectStorage } from './projectStorage';
import type { StorageOps } from './storageOps';

const rpc = new RpcClient<StorageOps>(
  () =>
    new Worker(new URL('./storage.worker.ts', import.meta.url), {
      type: 'module',
      name: 'storage',
    }),
);

/** The app's autosave storage: OPFS, accessed only from the storage worker. */
export const workerProjectStorage: ProjectStorage = {
  available: () => rpc.call('available', undefined as never).catch(() => false),
  writeDocument: (snapshot: ProjectSnapshot) =>
    rpc.call(
      'writeDocument',
      { snapshot },
      snapshot.cels.map((c) => c.pixels.buffer as ArrayBuffer),
    ),
  deleteDocument: (id) => rpc.call('deleteDocument', { id }),
  writeWorkspace: (ws) => rpc.call('writeWorkspace', ws),
  readAll: () => rpc.call('readAll', undefined as never),
};

/** .pixelpad encode/decode, done in the storage worker (never on the UI thread). */
export const projectFileCodec = {
  /** Takes ownership of the snapshot's cel buffers (they are transferred). */
  encode: (snapshot: ProjectSnapshot, onProgress?: (f: number) => void): Promise<Uint8Array> =>
    rpc.call(
      'encodeProjectFile',
      { snapshot },
      snapshot.cels.map((c) => c.pixels.buffer as ArrayBuffer),
      onProgress,
    ),
  /** Takes ownership of `bytes` (transferred). Rejects with a FileError on any bad input. */
  decode: (bytes: Uint8Array, onProgress?: (f: number) => void): Promise<ProjectSnapshot> =>
    rpc.call('decodeProjectFile', { bytes }, [bytes.buffer as ArrayBuffer], onProgress),
};
