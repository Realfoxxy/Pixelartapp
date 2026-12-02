import { crc32 } from '../io/crc32';
import type { BinaryDir } from './binaryDir';

/**
 * Crash-safe saving without renames: every logical file has two slots ("<base>.a", "<base>.b").
 * A save always goes to the slot that does NOT hold the last good save, is read back and checked,
 * and carries a higher sequence number. Loading picks the valid slot with the highest sequence.
 * So the last good save is never overwritten until a newer one is fully written and verified.
 *
 * Slot layout (little-endian): "PXSL" | u16 version | u16 0 | u32 seq | u32 length | u32 crc32 |
 * u32 0 | payload.
 */
const MAGIC = 0x4c535850; // "PXSL"
const SLOT_VERSION = 1;
const HEADER = 24;
const SLOTS = ['a', 'b'] as const;
type Slot = (typeof SLOTS)[number];

interface SlotInfo {
  slot: Slot;
  seq: number;
  payload: Uint8Array;
}

export function wrapSlot(seq: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEADER + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint16(4, SLOT_VERSION, true);
  dv.setUint32(8, seq, true);
  dv.setUint32(12, payload.length, true);
  dv.setUint32(16, crc32(payload), true);
  out.set(payload, HEADER);
  return out;
}

/** Returns the payload if the slot is complete and its checksum matches, else null. */
export function unwrapSlot(bytes: Uint8Array | null): { seq: number; payload: Uint8Array } | null {
  if (!bytes || bytes.length < HEADER) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC || dv.getUint16(4, true) !== SLOT_VERSION) return null;
  const len = dv.getUint32(12, true);
  if (HEADER + len !== bytes.length) return null;
  const payload = bytes.subarray(HEADER);
  if (crc32(payload) !== dv.getUint32(16, true)) return null;
  return { seq: dv.getUint32(8, true), payload };
}

async function readSlots(dir: BinaryDir, base: string): Promise<SlotInfo[]> {
  const out: SlotInfo[] = [];
  for (const slot of SLOTS) {
    const r = unwrapSlot(await dir.read(`${base}.${slot}`));
    if (r) out.push({ slot, ...r });
  }
  return out.sort((x, y) => y.seq - x.seq);
}

/** Latest valid payload, or null if there is none. */
export async function readSlotted(dir: BinaryDir, base: string): Promise<Uint8Array | null> {
  return (await readSlots(dir, base))[0]?.payload ?? null;
}

/** Writes a new version into the slot that does not hold the latest good save, then verifies it. */
export async function writeSlotted(
  dir: BinaryDir,
  base: string,
  payload: Uint8Array,
): Promise<void> {
  const good = (await readSlots(dir, base))[0];
  const target: Slot = good?.slot === 'a' ? 'b' : 'a';
  const seq = (good?.seq ?? 0) + 1;
  await dir.write(`${base}.${target}`, wrapSlot(seq, payload));
  const check = unwrapSlot(await dir.read(`${base}.${target}`));
  if (!check || check.seq !== seq) throw new Error(`save verification failed for ${base}`);
}
