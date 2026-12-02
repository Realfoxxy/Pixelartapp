import { AutosaveStore } from './autosaveStore';
import { OpfsDir, opfsSupported } from './opfsDir';
import type { RpcContext } from '../workers/rpc';
import { decodeProject, encodeProject, type ProjectSnapshot } from './projectFormat';

const store = new AutosaveStore(new OpfsDir());

/** Operations served by the storage worker (OPFS + encode/decode off the UI thread). */
export const storageOps = {
  available: () => opfsSupported(),
  writeDocument: (a: { snapshot: ProjectSnapshot }) => store.writeDocument(a.snapshot),
  deleteDocument: (a: { id: string }) => store.deleteDocument(a.id),
  writeWorkspace: (a: { docs: string[]; active: string | null }) => store.writeWorkspace(a),
  readAll: () => store.readAll(),
  /** .pixelpad file bytes for a snapshot (Save project file). */
  encodeProjectFile: (a: { snapshot: ProjectSnapshot }, ctx: RpcContext) =>
    encodeProject(a.snapshot, ctx.progress),
  /** Validates and decodes untrusted .pixelpad bytes (Open project file). */
  decodeProjectFile: (a: { bytes: Uint8Array }, ctx: RpcContext) =>
    decodeProject(a.bytes, ctx.progress),
};

export type StorageOps = typeof storageOps;
