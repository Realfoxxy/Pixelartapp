import { describe, expect, it } from 'vitest';
import { MemoryDir } from './binaryDir';
import { readSlotted, writeSlotted } from './slotFile';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b) : null);

describe('two-slot crash-safe files', () => {
  it('alternates slots and loads the newest', async () => {
    const dir = new MemoryDir();
    expect(await readSlotted(dir, 'doc/p')).toBeNull();
    await writeSlotted(dir, 'doc/p', enc('v1'));
    await writeSlotted(dir, 'doc/p', enc('v2'));
    await writeSlotted(dir, 'doc/p', enc('v3'));
    expect(dec(await readSlotted(dir, 'doc/p'))).toBe('v3');
    expect([...dir.files.keys()].sort()).toEqual(['doc/p.a', 'doc/p.b']);
  });

  it('a crash in the middle of a save never loses the last good save', async () => {
    const dir = new MemoryDir();
    await writeSlotted(dir, 'p', enc('good-1'));
    await writeSlotted(dir, 'p', enc('good-2'));
    dir.failNextWrite = 'torn';
    await expect(writeSlotted(dir, 'p', enc('new-3'))).rejects.toThrow();
    expect(dec(await readSlotted(dir, 'p'))).toBe('good-2');
    // The next save targets the torn slot again, never the good one.
    dir.failNextWrite = 'throw';
    await expect(writeSlotted(dir, 'p', enc('new-4'))).rejects.toThrow();
    expect(dec(await readSlotted(dir, 'p'))).toBe('good-2');
    await writeSlotted(dir, 'p', enc('good-5'));
    expect(dec(await readSlotted(dir, 'p'))).toBe('good-5');
  });

  it('ignores a slot with a bad checksum', async () => {
    const dir = new MemoryDir();
    await writeSlotted(dir, 'p', enc('one'));
    await writeSlotted(dir, 'p', enc('two'));
    const b = dir.files.get('p.b')!;
    b[b.length - 1] ^= 1;
    expect(dec(await readSlotted(dir, 'p'))).toBe('one');
  });
});
