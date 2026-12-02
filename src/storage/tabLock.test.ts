import { describe, expect, it } from 'vitest';
import { FakeLocks } from './fakeLocks';
import { acquireTabLock } from './tabLock';

describe('acquireTabLock (one autosave writer across browser tabs)', () => {
  it('the first tab gets the lock, a second tab is busy until the first closes', async () => {
    const locks = new FakeLocks();
    const events: string[] = [];
    expect(await acquireTabLock(locks.forTab(1), 'x', () => events.push('1 later'))).toBe(
      'acquired',
    );
    expect(await acquireTabLock(locks.forTab(2), 'x', () => events.push('2 later'))).toBe('busy');
    expect(await acquireTabLock(locks.forTab(3), 'x', () => events.push('3 later'))).toBe('busy');
    expect(events).toEqual([]);
    locks.closeTab(1);
    expect(events).toEqual(['2 later']);
    expect(locks.holder).toBe(2);
    locks.closeTab(3);
    locks.closeTab(2);
    expect(events).toEqual(['2 later']);
    expect(locks.holder).toBeNull();
  });

  it('reports unsupported when the browser has no Web Locks API', async () => {
    expect(await acquireTabLock(undefined, 'x', () => undefined)).toBe('unsupported');
  });
});
