import type { BinaryDir } from './binaryDir';

/** OPFS sync access handle (worker-only API; typed here because the DOM lib lacks it). */
interface SyncHandle {
  getSize(): number;
  read(buf: Uint8Array, opts: { at: number }): number;
  write(buf: Uint8Array, opts: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}
type SyncFileHandle = FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncHandle> };
type IterableDir = FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };

const isNotFound = (e: unknown) =>
  e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');

/** True if this (worker) context can use OPFS with synchronous access handles. */
export async function opfsSupported(): Promise<boolean> {
  try {
    if (typeof navigator.storage?.getDirectory !== 'function') return false;
    if (typeof FileSystemFileHandle === 'undefined') return false;
    if (!('createSyncAccessHandle' in FileSystemFileHandle.prototype)) return false;
    await navigator.storage.getDirectory();
    return true;
  } catch {
    return false;
  }
}

/** BinaryDir on the Origin Private File System. Must run in a dedicated worker. */
export class OpfsDir implements BinaryDir {
  private rootPromise: Promise<FileSystemDirectoryHandle> | null = null;

  private root(): Promise<FileSystemDirectoryHandle> {
    this.rootPromise ??= navigator.storage.getDirectory();
    return this.rootPromise;
  }

  private async parentOf(path: string, create: boolean) {
    const parts = path.split('/');
    const name = parts.pop()!;
    let dir = await this.root();
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
    return { dir, name };
  }

  async read(path: string): Promise<Uint8Array | null> {
    let handle: SyncHandle;
    try {
      const { dir, name } = await this.parentOf(path, false);
      const fh = (await dir.getFileHandle(name)) as SyncFileHandle;
      handle = await fh.createSyncAccessHandle();
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
    try {
      const buf = new Uint8Array(handle.getSize());
      handle.read(buf, { at: 0 });
      return buf;
    } finally {
      handle.close();
    }
  }

  async write(path: string, bytes: Uint8Array): Promise<void> {
    const { dir, name } = await this.parentOf(path, true);
    const fh = (await dir.getFileHandle(name, { create: true })) as SyncFileHandle;
    const handle = await fh.createSyncAccessHandle();
    try {
      handle.truncate(0);
      let at = 0;
      while (at < bytes.length) at += handle.write(bytes.subarray(at), { at });
      handle.flush();
    } finally {
      handle.close();
    }
  }

  async remove(path: string): Promise<void> {
    try {
      const { dir, name } = await this.parentOf(path, false);
      await dir.removeEntry(name, { recursive: true });
    } catch (e) {
      if (!isNotFound(e)) throw e;
    }
  }

  async list(folder: string): Promise<string[]> {
    let dir = await this.root();
    try {
      for (const p of folder.split('/')) dir = await dir.getDirectoryHandle(p);
    } catch (e) {
      if (isNotFound(e)) return [];
      throw e;
    }
    const out: string[] = [];
    for await (const name of (dir as IterableDir).keys()) out.push(name);
    return out;
  }
}
