import type { Command } from './command';

export const DEFAULT_MAX_STEPS = 200;
export const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;

/**
 * Undo/redo stack for ONE document. When either limit is exceeded the oldest steps are dropped.
 */
export class UndoHistory {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private bytes = 0;

  constructor(
    readonly maxSteps = DEFAULT_MAX_STEPS,
    readonly maxBytes = DEFAULT_MAX_BYTES,
  ) {}

  /** Runs the command and records it. */
  execute(cmd: Command): void {
    cmd.do();
    this.push(cmd);
  }

  /** Records a command whose effect is already applied (e.g. a finished brush stroke). */
  push(cmd: Command): void {
    for (const c of this.redoStack) this.bytes -= c.byteSize;
    this.redoStack = [];
    this.undoStack.push(cmd);
    this.bytes += cmd.byteSize;
    while (
      this.undoStack.length > 0 &&
      (this.undoStack.length > this.maxSteps || this.bytes > this.maxBytes)
    ) {
      const dropped = this.undoStack.shift()!;
      this.bytes -= dropped.byteSize;
    }
  }

  undo(): Command | undefined {
    const cmd = this.undoStack.pop();
    if (!cmd) return undefined;
    cmd.undo();
    this.redoStack.push(cmd);
    return cmd;
  }

  redo(): Command | undefined {
    const cmd = this.redoStack.pop();
    if (!cmd) return undefined;
    cmd.do();
    this.undoStack.push(cmd);
    return cmd;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get undoCount(): number {
    return this.undoStack.length;
  }
  get redoCount(): number {
    return this.redoStack.length;
  }
  get byteSize(): number {
    return this.bytes;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.bytes = 0;
  }
}
