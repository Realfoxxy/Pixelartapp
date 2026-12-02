/** Browser storage quota/persistence. UI code uses these helpers, never navigator.storage directly. */

export interface StorageUsage {
  usage: number;
  quota: number;
}

export async function storageUsage(): Promise<StorageUsage | null> {
  try {
    if (typeof navigator.storage?.estimate !== 'function') return null;
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}

export async function isPersisted(): Promise<boolean | null> {
  try {
    if (typeof navigator.storage?.persisted !== 'function') return null;
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}

/** Asks the browser not to evict our data under storage pressure. Returns the resulting state. */
export async function requestPersist(): Promise<boolean | null> {
  try {
    if (typeof navigator.storage?.persist !== 'function') return null;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}
