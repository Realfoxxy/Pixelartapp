import { AutosaveStore } from './autosaveStore';
import { OpfsDir, opfsSupported } from './opfsDir';
import type { ProjectSnapshot } from './projectFormat';

const store = new AutosaveStore(new OpfsDir());

/** Operations served by the storage worker (OPFS + encode/decode off the UI thread). */
export const storageOps = {
  available: () => opfsSupported(),
  writeDocument: (a: { snapshot: ProjectSnapshot }) => store.writeDocument(a.snapshot),
  deleteDocument: (a: { id: string }) => store.deleteDocument(a.id),
  writeWorkspace: (a: { docs: string[]; active: string | null }) => store.writeWorkspace(a),
  readAll: () => store.readAll(),
};

export type StorageOps = typeof storageOps;
