/** The part of the Web Locks API (navigator.locks) we use; tests pass a fake. */
export interface LockManagerLike {
  request(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown>;
}

export type TabLockResult = 'acquired' | 'busy' | 'unsupported';

export const AUTOSAVE_LOCK = 'pixelpad-autosave';

/** Held for the life of the page; the browser releases it when the tab closes or crashes. */
const forever = () => new Promise<never>(() => undefined);

/**
 * Makes this tab the only one that writes autosave. Returns 'acquired' if it got the lock now,
 * 'busy' if another tab holds it (then `onLaterAcquired` runs when that tab closes), or
 * 'unsupported' if the browser has no Web Locks API.
 */
export async function acquireTabLock(
  locks: LockManagerLike | undefined,
  name: string,
  onLaterAcquired: () => void,
): Promise<TabLockResult> {
  if (!locks || typeof locks.request !== 'function') return 'unsupported';
  const got = await new Promise<boolean>((resolve, reject) => {
    locks
      .request(name, { mode: 'exclusive', ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock !== null ? forever() : undefined;
      })
      .catch(reject);
  });
  if (got) return 'acquired';
  void locks.request(name, { mode: 'exclusive' }, () => {
    onLaterAcquired();
    return forever();
  });
  return 'busy';
}

/** Browser lock manager, if available (secure contexts only). */
export const browserLocks = (): LockManagerLike | undefined =>
  typeof navigator !== 'undefined' && 'locks' in navigator
    ? (navigator.locks as unknown as LockManagerLike)
    : undefined;
