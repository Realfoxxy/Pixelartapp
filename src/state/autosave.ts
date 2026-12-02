import { isSpriteBlank } from '../core/sprite';
import type { ProjectStorage } from '../storage/projectStorage';
import type { DocumentManager } from './documentManager';
import type { DocumentSession } from './documentSession';
import { sessionFromSnapshot, snapshotFromSession } from './projectSnapshot';

export const AUTOSAVE_INTERVAL_MS = 10_000;

export interface AutosaveEvents {
  /** After every successful document write (used to request persistent storage once). */
  onSaved?: () => void;
  onError?: (e: unknown) => void;
}

/**
 * Saves every changed document every 10 s and when the page is hidden; restores them on start.
 * Only documents whose contentVersion moved are written. Closing a tab deletes its autosave.
 * All storage work is serialized, so writes never overlap.
 */
export class Autosave {
  private saved = new Map<string, number>();
  private lastWorkspace = '';
  private queue: Promise<void> = Promise.resolve();
  private pendingDeletes = new Set<string>();
  private stopFns: (() => void)[] = [];

  constructor(
    private readonly storage: ProjectStorage,
    private readonly docs: DocumentManager,
    private readonly events: AutosaveEvents = {},
  ) {}

  /**
   * Loads stored documents. If the only open tab is an untouched blank sprite, the restored tabs
   * replace it; otherwise they are added. Returns how many documents were restored.
   */
  async restore(): Promise<{ restored: number; failed: number }> {
    const { docs, active, failed } = await this.storage.readAll();
    if (docs.length === 0) return { restored: 0, failed };
    const now = Date.now();
    const sessions = docs.map((d) => {
      const s = sessionFromSnapshot(d);
      // Autosaved before 0.2.4 (or never saved to a file): drawings live only in browser storage.
      if (s.fileSavedAt === null && s.dirtySince === null && !isSpriteBlank(s.sprite))
        s.dirtySince = now;
      return s;
    });
    for (const s of sessions) this.saved.set(s.id, s.persistVersion);
    const open = this.docs.documents;
    const untouched = open.length === 1 && open[0]!.contentVersion === 0;
    if (untouched) this.docs.replaceAll(sessions, active);
    else for (const s of sessions) if (!this.docs.get(s.id)) this.docs.open(s);
    this.lastWorkspace = this.workspaceKey();
    return { restored: sessions.length, failed };
  }

  start(intervalMs = AUTOSAVE_INTERVAL_MS): void {
    const timer = setInterval(() => void this.flush(), intervalMs);
    const offDocs = this.docs.onChange(() => this.onDocsChanged());
    this.stopFns.push(() => clearInterval(timer), offDocs);
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void this.flush();
    };
    const onPageHide = () => void this.flush();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    this.stopFns.push(
      () => document.removeEventListener('visibilitychange', onVisibility),
      () => window.removeEventListener('pagehide', onPageHide),
    );
  }

  stop(): void {
    for (const fn of this.stopFns.splice(0)) fn();
  }

  /** Closed tabs: forget them and delete their autosave (after any running write). */
  onDocsChanged(): void {
    for (const id of this.saved.keys()) {
      if (!this.docs.get(id)) {
        this.saved.delete(id);
        this.pendingDeletes.add(id);
      }
    }
    if (this.pendingDeletes.size > 0) void this.flush();
  }

  /** Writes everything that changed. Safe to call any time; calls are serialized. */
  flush(): Promise<void> {
    this.queue = this.queue.then(() => this.run()).catch((e: unknown) => this.events.onError?.(e));
    return this.queue;
  }

  private workspaceKey(): string {
    const ids = this.docs.documents.filter((d) => this.saved.has(d.id)).map((d) => d.id);
    const active = this.saved.has(this.docs.active.id) ? this.docs.active.id : null;
    return JSON.stringify({ docs: ids, active });
  }

  private async saveDoc(doc: DocumentSession): Promise<void> {
    const version = doc.persistVersion;
    await this.storage.writeDocument(snapshotFromSession(doc));
    // Only mark as saved if the tab is still open (it may have been closed meanwhile).
    if (this.docs.get(doc.id)) this.saved.set(doc.id, version);
    else this.pendingDeletes.add(doc.id);
    this.events.onSaved?.();
  }

  private async run(): Promise<void> {
    let firstError: unknown = null;
    for (const doc of [...this.docs.documents]) {
      const known = this.saved.get(doc.id);
      const dirty = known === undefined ? doc.persistVersion > 0 : known !== doc.persistVersion;
      if (!dirty || doc.recorder.active) continue; // mid-stroke: next tick
      try {
        await this.saveDoc(doc);
      } catch (e) {
        firstError ??= e; // keep going: one bad document must not block the others
      }
    }
    for (const id of [...this.pendingDeletes]) {
      if (this.docs.get(id)) {
        this.pendingDeletes.delete(id);
        continue;
      }
      await this.storage.deleteDocument(id);
      this.pendingDeletes.delete(id);
    }
    const key = this.workspaceKey();
    if (key !== this.lastWorkspace) {
      await this.storage.writeWorkspace(
        JSON.parse(key) as { docs: string[]; active: string | null },
      );
      this.lastWorkspace = key;
    }
    if (firstError) throw firstError;
  }
}
