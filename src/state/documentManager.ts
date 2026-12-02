import { DocumentSession } from './documentSession';

export type ManagerListener = () => void;

/**
 * The open documents (tabs) and which one is active. Each DocumentSession owns its own sprite,
 * undo history, selection and view; nothing here is global. Always holds at least one document.
 */
export class DocumentManager {
  private docs: DocumentSession[] = [];
  private activeIndex = 0;
  private listeners = new Set<ManagerListener>();
  /** Bumped on every change (open, close, activate, rename). */
  revision = 0;

  constructor(initial: DocumentSession | DocumentSession[]) {
    this.docs = Array.isArray(initial) ? [...initial] : [initial];
    if (this.docs.length === 0) throw new Error('DocumentManager needs a document');
  }

  get documents(): readonly DocumentSession[] {
    return this.docs;
  }

  get active(): DocumentSession {
    return this.docs[this.activeIndex]!;
  }

  get(id: string): DocumentSession | undefined {
    return this.docs.find((d) => d.id === id);
  }

  onChange(fn: ManagerListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.revision++;
    for (const fn of this.listeners) fn();
  }

  /** Adds a document as a new tab (after the active one) and activates it. */
  open(doc: DocumentSession): void {
    this.docs.splice(this.activeIndex + 1, 0, doc);
    this.activeIndex = this.docs.indexOf(doc);
    this.emit();
  }

  activate(id: string): void {
    const i = this.docs.findIndex((d) => d.id === id);
    if (i < 0 || i === this.activeIndex) return;
    this.activeIndex = i;
    this.emit();
  }

  /** Activates the tab `delta` places away (wraps around). */
  activateRelative(delta: number): void {
    const n = this.docs.length;
    const i = (((this.activeIndex + delta) % n) + n) % n;
    this.activate(this.docs[i]!.id);
  }

  /**
   * Closes a tab. Closing the last tab replaces it with `replacement()` so there is always one
   * document. Returns the closed session (or undefined if the id is unknown).
   */
  close(id: string, replacement: () => DocumentSession): DocumentSession | undefined {
    const i = this.docs.findIndex((d) => d.id === id);
    if (i < 0) return undefined;
    const [closed] = this.docs.splice(i, 1);
    if (this.docs.length === 0) {
      this.docs.push(replacement());
      this.activeIndex = 0;
    } else if (i < this.activeIndex || this.activeIndex >= this.docs.length) {
      this.activeIndex = Math.max(0, this.activeIndex - 1);
    }
    this.emit();
    return closed;
  }

  /** Replaces all tabs (e.g. with restored documents). */
  replaceAll(docs: DocumentSession[], activeId: string | null): void {
    if (docs.length === 0) return;
    this.docs = [...docs];
    this.activeIndex = Math.max(
      0,
      docs.findIndex((d) => d.id === activeId),
    );
    this.emit();
  }

  rename(id: string, name: string): void {
    const d = this.get(id);
    if (!d || d.name === name) return;
    d.name = name;
    d.markChanged();
    this.emit();
  }
}
