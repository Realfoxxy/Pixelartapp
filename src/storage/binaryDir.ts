/**
 * Minimal async file store used by the storage layer: paths are "folder/file" (one level).
 * `write` resolves only after the bytes are durably written (flushed).
 */
export interface BinaryDir {
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Removes a file or a whole folder; missing entries are ignored. */
  remove(path: string): Promise<void>;
  list(folder: string): Promise<string[]>;
}

/** In-memory BinaryDir for tests. `failNextWrite` simulates a crash in the middle of a write. */
export class MemoryDir implements BinaryDir {
  files = new Map<string, Uint8Array>();
  failNextWrite: 'throw' | 'torn' | null = null;

  async read(path: string) {
    const f = this.files.get(path);
    return f ? f.slice() : null;
  }

  async write(path: string, bytes: Uint8Array) {
    const mode = this.failNextWrite;
    this.failNextWrite = null;
    if (mode === 'torn') {
      this.files.set(path, bytes.slice(0, Math.floor(bytes.length / 2)));
      throw new Error('simulated crash during write');
    }
    if (mode === 'throw') throw new Error('simulated write failure');
    this.files.set(path, bytes.slice());
  }

  async remove(path: string) {
    for (const k of [...this.files.keys()])
      if (k === path || k.startsWith(`${path}/`)) this.files.delete(k);
  }

  async list(folder: string) {
    const out = new Set<string>();
    for (const k of this.files.keys()) {
      if (k.startsWith(`${folder}/`)) out.add(k.slice(folder.length + 1).split('/')[0]!);
    }
    return [...out];
  }
}
