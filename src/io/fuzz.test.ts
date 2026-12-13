import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { createImage } from '../core/image';
import { decodeProject, encodeProject } from '../storage/projectFormat';
import { LAYERED_FIXTURE, SELECTIONS_FIXTURE, TIMELINE_FIXTURE } from '../storage/projectFixture';
import { isFileError } from './errors';
import { encodeAse, encodeGpl, encodeHex, encodeJascPal, parsePaletteFile } from './paletteFormats';
import { decodePng, encodeImagePng } from './png';
import { zlibCompress, zlibInflateCapped } from './zlib';

/**
 * Security audit: hostile-file fuzzing with a fixed seed (same cases every run). Every malformed
 * input must either decode or fail with a FileError — never a TypeError/RangeError, never a hang.
 */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mutate(src: Uint8Array, r: () => number, from = 0): Uint8Array {
  const kind = Math.floor(r() * 4);
  if (kind === 0) return src.slice(0, from + Math.floor(r() * (src.length - from))); // truncate
  const b = src.slice();
  const n = 1 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) {
    const at = from + Math.floor(r() * (b.length - from));
    if (kind === 1) b[at] = Math.floor(r() * 256);
    else if (kind === 2) b[at] ^= 1 << Math.floor(r() * 8);
    else b[at] = r() < 0.5 ? 0 : 0xff;
  }
  return b;
}

async function expectSafe(run: () => Promise<unknown>, what: string): Promise<void> {
  try {
    await run();
  } catch (e) {
    if (!isFileError(e)) throw new Error(`${what}: ${String(e)}`, { cause: e });
  }
}

const WEIRD: unknown[] = [
  null,
  -1,
  0,
  1e300,
  2 ** 32,
  'x',
  '',
  [],
  {},
  true,
  [null],
  { length: 1e9 },
];

/** Replaces one random value anywhere in the JSON tree (structure-aware fuzzing). */
function mutateJson(root: unknown, r: () => number): void {
  const slots: [Record<string, unknown>, string][] = [];
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    for (const k of Object.keys(v)) {
      slots.push([v as Record<string, unknown>, k]);
      walk((v as Record<string, unknown>)[k]);
    }
  };
  walk(root);
  const [obj, key] = slots[Math.floor(r() * slots.length)];
  obj[key] = WEIRD[Math.floor(r() * WEIRD.length)];
}

async function rebuild(file: Uint8Array, json: unknown, blobs: Uint8Array): Promise<Uint8Array> {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const raw = new Uint8Array(4 + text.length + blobs.length);
  new DataView(raw.buffer).setUint32(0, text.length, true);
  raw.set(text, 4);
  raw.set(blobs, 4 + text.length);
  const z = await zlibCompress((push) => push(raw));
  const out = new Uint8Array(12 + z.length);
  out.set(file.subarray(0, 12));
  new DataView(out.buffer).setUint32(8, raw.length, true);
  out.set(z, 12);
  return out;
}

describe('hostile-file fuzzing', () => {
  it('PNG decoder: mutated files decode or fail cleanly', async () => {
    const img = createImage(7, 5);
    for (let i = 0; i < img.pixels.length; i++)
      img.pixels[i] = packRgba(i * 9, i * 3, 255 - i, i * 7);
    const png = await encodeImagePng(img);
    const r = rng(1);
    for (let i = 0; i < 400; i++) {
      const bad = mutate(png, r, 8);
      await expectSafe(() => decodePng(bad), `png case ${i}`);
    }
  });

  it('project files: mutated bytes and mutated JSON fail cleanly', async () => {
    const r = rng(2);
    for (const fixture of [LAYERED_FIXTURE(), TIMELINE_FIXTURE(), SELECTIONS_FIXTURE()]) {
      const file = await encodeProject(fixture);
      for (let i = 0; i < 150; i++) {
        const bad = mutate(file, r);
        await expectSafe(() => decodeProject(bad), `project bytes case ${i}`);
      }
      const rawLength = new DataView(file.buffer).getUint32(8, true);
      const raw = await zlibInflateCapped([file.subarray(12)], rawLength);
      const jsonLength = new DataView(raw.buffer).getUint32(0, true);
      const text = new TextDecoder().decode(raw.subarray(4, 4 + jsonLength));
      const blobs = raw.slice(4 + jsonLength);
      for (let i = 0; i < 250; i++) {
        const json: unknown = JSON.parse(text);
        mutateJson(json, r);
        if (r() < 0.3) mutateJson(json, r);
        const bad = await rebuild(file, json, blobs);
        await expectSafe(() => decodeProject(bad), `project json case ${i}`);
      }
    }
  });

  it('zlib inflate grows its buffer past 1 MB and returns exact bytes', async () => {
    const data = new Uint8Array(3 * 1024 * 1024 + 17);
    for (let i = 0; i < data.length; i++) data[i] = (i * 31) ^ (i >>> 11);
    const z = await zlibCompress((push) => push(data.slice()));
    const out = await zlibInflateCapped([z], data.length);
    expect(out.length).toBe(data.length);
    expect(out.buffer.byteLength).toBe(data.length);
    expect(out).toEqual(data);
  });

  it('project header claiming 1 GiB of data fails cleanly and quickly', async () => {
    const file = await encodeProject(LAYERED_FIXTURE());
    const bad = file.slice();
    new DataView(bad.buffer).setUint32(8, 1024 * 1024 * 1024, true);
    const t = performance.now();
    await expect(decodeProject(bad)).rejects.toMatchObject({ name: 'FileError' });
    expect(performance.now() - t).toBeLessThan(2000);
  });

  it('palette files: mutated .ase/.gpl/.pal/.hex fail cleanly', async () => {
    const colors = [0, 1, 2, 3, 4].map((i) => packRgba(i * 50, 255 - i * 40, i * 13, 255));
    const enc = new TextEncoder();
    const sources = [
      encodeAse('Test', colors),
      enc.encode(encodeGpl('Test', colors)),
      enc.encode(encodeJascPal(colors)),
      enc.encode(encodeHex(colors)),
    ];
    const r = rng(3);
    for (const src of sources) {
      for (let i = 0; i < 300; i++) {
        const bad = mutate(src, r);
        await expectSafe(() => parsePaletteFile(bad), `palette case ${i}`);
      }
    }
  });
});
