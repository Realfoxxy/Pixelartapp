import type { LockManagerLike } from './tabLock';

/**
 * Fake Web Locks manager for one exclusive lock name, shared by several "tabs".
 * closeTab(n) releases the lock held by that tab (as the browser does when a tab closes).
 */
export class FakeLocks {
  holder: number | null = null;
  private queue: { tab: number; cb: (lock: unknown) => unknown }[] = [];

  forTab(tab: number): LockManagerLike {
    return {
      request: async (_name, options, cb) => {
        if (this.holder === null) {
          this.holder = tab;
          cb({ name: _name });
        } else if (options.ifAvailable) cb(null);
        else this.queue.push({ tab, cb });
      },
    };
  }

  closeTab(tab: number): void {
    this.queue = this.queue.filter((w) => w.tab !== tab);
    if (this.holder !== tab) return;
    this.holder = null;
    const next = this.queue.shift();
    if (next) {
      this.holder = next.tab;
      next.cb({});
    }
  }
}
