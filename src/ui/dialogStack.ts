/**
 * Open modal dialogs, newest last. Dialog components register here so the one keyboard handler
 * knows when a dialog is open (shortcuts pause) and which one Esc / Enter act on.
 */
export interface DialogEntry {
  close(): void;
  /** Enter: the dialog's main action; false if it has none. */
  confirm(): boolean;
}

const stack: DialogEntry[] = [];

export const dialogStack = {
  push(entry: DialogEntry): () => void {
    stack.push(entry);
    return () => {
      const i = stack.lastIndexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  },
  get open(): boolean {
    return stack.length > 0;
  },
  top(): DialogEntry | undefined {
    return stack[stack.length - 1];
  },
};
