import type { NamedSelection, Sprite } from '../core/sprite';
import type { Command } from './command';

/**
 * Saving, renaming or deleting named selections as one undo step. The masks of a named
 * selection are never edited in place, so both lists share them.
 */
export class NamedSelectionsCommand implements Command {
  readonly byteSize: number;

  constructor(
    readonly label: string,
    private readonly sprite: Sprite,
    private readonly before: NamedSelection[],
    private readonly after: NamedSelection[],
  ) {
    const fresh = after.filter((n) => !before.includes(n));
    this.byteSize = 64 + fresh.reduce((b, n) => b + n.mask.byteLength, 0);
  }

  do(): void {
    this.sprite.selections = this.after.slice();
  }

  undo(): void {
    this.sprite.selections = this.before.slice();
  }
}
