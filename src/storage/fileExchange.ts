/**
 * Plain import/export with the device: system file picker, download, Web Share.
 * UI code uses this interface and never calls these browser APIs directly.
 */
export interface FileExchange {
  /** Opens the system file picker. Resolves [] if the user cancels. */
  pickFiles(accept: readonly string[], multiple?: boolean): Promise<File[]>;
  /** Saves via the browser's download mechanism. */
  download(data: Blob, fileName: string): void;
  /** True if the platform can share files (Android/iOS share sheet). */
  canShareFiles(): boolean;
  /** Opens the share sheet. Resolves false if the user cancelled. */
  share(data: Blob, fileName: string): Promise<boolean>;
  /** True if the platform has a "Save as" picker (File System Access API). */
  canSaveWithPicker(): boolean;
  /**
   * Asks where to save, then writes `data`. Resolves false if the user cancelled. The browser
   * writes to a temporary file and replaces the target only on success, so an existing file is
   * never lost if the write fails. Must be called from a user gesture.
   */
  saveWithPicker(data: Blob, fileName: string, type: SaveFileType): Promise<boolean>;
}

export interface SaveFileType {
  description: string;
  mime: string;
  extension: string;
}

interface WritableLike {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable(): Promise<WritableLike> }>;

const savePicker = (): SavePicker | null => {
  const fn = (globalThis as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  return typeof fn === 'function' ? fn.bind(globalThis) : null;
};

export const browserFileExchange: FileExchange = {
  pickFiles(accept, multiple = false) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept.join(',');
      input.multiple = multiple;
      input.style.display = 'none';
      const done = (files: File[]) => {
        input.remove();
        resolve(files);
      };
      input.addEventListener('change', () => done(Array.from(input.files ?? [])), { once: true });
      input.addEventListener('cancel', () => done([]), { once: true });
      document.body.append(input);
      input.click();
    });
  },

  download(data, fileName) {
    const url = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.append(a);
    a.click();
    a.remove();
    // Revoke later: some browsers start reading the blob after click() returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },

  canShareFiles() {
    if (typeof navigator.canShare !== 'function') return false;
    try {
      return navigator.canShare({ files: [new File([], 'x.png', { type: 'image/png' })] });
    } catch {
      return false;
    }
  },

  async share(data, fileName) {
    const file = new File([data], fileName, { type: data.type });
    try {
      await navigator.share({ files: [file], title: fileName });
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      throw e;
    }
  },

  canSaveWithPicker() {
    return savePicker() !== null;
  },

  async saveWithPicker(data, fileName, type) {
    const pick = savePicker();
    if (!pick) throw new Error('save picker not available');
    let handle;
    try {
      handle = await pick({
        suggestedName: fileName,
        types: [{ description: type.description, accept: { [type.mime]: [`.${type.extension}`] } }],
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      throw e;
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(data);
      await writable.close(); // the target file is replaced only here
    } catch (e) {
      await writable.abort().catch(() => undefined);
      throw e;
    }
    return true;
  },
};
