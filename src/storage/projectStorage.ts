import type { ProjectSnapshot } from './projectFormat';

/**
 * Where documents are autosaved. Implementations: AutosaveStore (any BinaryDir; OPFS inside the
 * storage worker, memory in tests) and the worker proxy used by the app. UI code only sees this.
 */
export interface ProjectStorage {
  available(): Promise<boolean>;
  writeDocument(snapshot: ProjectSnapshot): Promise<void>;
  deleteDocument(id: string): Promise<void>;
  writeWorkspace(ws: { docs: string[]; active: string | null }): Promise<void>;
  /** Every stored document (ordered by the workspace when known) and the active id. */
  readAll(): Promise<{ docs: ProjectSnapshot[]; active: string | null; failed: number }>;
}
