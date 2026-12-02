import type { BinaryDir } from './binaryDir';
import { decodeProject, encodeProject, type ProjectSnapshot } from './projectFormat';
import type { ProjectStorage } from './projectStorage';
import { readSlotted, writeSlotted } from './slotFile';

export const WORKSPACE_SCHEMA_VERSION = 1;
const ROOT = 'autosave';
const VALID_ID = /^[A-Za-z0-9-]{1,64}$/;

/** Ids become folder names: never allow separators, dots or anything else odd. */
function checkId(id: string): string {
  if (!VALID_ID.test(id)) throw new Error('invalid document id');
  return id;
}

/**
 * Autosave layout: autosave/<docId>/project.{a,b} and autosave/workspace.{a,b}, all written with
 * the crash-safe two-slot scheme (see slotFile.ts).
 */
export class AutosaveStore implements ProjectStorage {
  constructor(private readonly dir: BinaryDir) {}

  async available(): Promise<boolean> {
    return true;
  }

  async writeDocument(snapshot: ProjectSnapshot): Promise<void> {
    const id = checkId(snapshot.id);
    await writeSlotted(this.dir, `${ROOT}/${id}/project`, await encodeProject(snapshot));
  }

  async deleteDocument(id: string): Promise<void> {
    await this.dir.remove(`${ROOT}/${checkId(id)}`);
  }

  async writeWorkspace(ws: { docs: string[]; active: string | null }): Promise<void> {
    const json = {
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      docs: ws.docs.map(checkId),
      active: ws.active,
    };
    await writeSlotted(
      this.dir,
      `${ROOT}/workspace`,
      new TextEncoder().encode(JSON.stringify(json)),
    );
  }

  private async readWorkspace(): Promise<{ docs: string[]; active: string | null }> {
    const bytes = await readSlotted(this.dir, `${ROOT}/workspace`);
    if (!bytes) return { docs: [], active: null };
    try {
      const j = JSON.parse(new TextDecoder().decode(bytes)) as {
        schemaVersion?: unknown;
        docs?: unknown;
        active?: unknown;
      };
      // Workspace schema v1 is the first; future versions add migrations here.
      if (j.schemaVersion !== 1 || !Array.isArray(j.docs)) return { docs: [], active: null };
      return {
        docs: j.docs.filter((d): d is string => typeof d === 'string' && VALID_ID.test(d)),
        active: typeof j.active === 'string' ? j.active : null,
      };
    } catch {
      return { docs: [], active: null };
    }
  }

  async readAll(): Promise<{ docs: ProjectSnapshot[]; active: string | null; failed: number }> {
    const ws = await this.readWorkspace();
    // Every stored document is restored (never silently dropped), ordered by the workspace.
    const ids = (await this.dir.list(ROOT)).filter((n) => VALID_ID.test(n));
    const rank = (id: string) => {
      const i = ws.docs.indexOf(id);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    ids.sort((a, b) => rank(a) - rank(b));
    const docs: ProjectSnapshot[] = [];
    let failed = 0;
    for (const id of ids) {
      const bytes = await readSlotted(this.dir, `${ROOT}/${id}/project`);
      if (!bytes) continue;
      try {
        const snap = await decodeProject(bytes);
        docs.push({ ...snap, id });
      } catch (e) {
        failed++;
        console.error(`autosave ${id} could not be read`, e);
      }
    }
    return { docs, active: ws.active, failed };
  }
}
