import { describe, expect, it } from 'vitest';
import { FileError } from '../io/errors';
import { zlibCompress } from '../io/zlib';
import { sessionFromSnapshot, snapshotFromSession } from '../state/projectSnapshot';
import { FIXTURE_SNAPSHOT, INDEXED_FIXTURE, LAYERED_FIXTURE } from './projectFixture';
import {
  decodeProject,
  encodeProject,
  isProjectFile,
  migrateProjectJson,
  PROJECT_SCHEMA_VERSION,
  readProjectHeader,
} from './projectFormat';

/**
 * A project file saved by schema v1 (PixelPad 0.2.0). NEVER regenerate this string: it proves that
 * files written by older versions still open. When the schema changes, add a new frozen file for
 * the new version and keep this one.
 */
const PROJECT_V1_BASE64 =
  'UFhQRAEAAABrAgAAeJyVkU1OwzAQhV3gAByhemsXNaGByivEArFhi0CoCzeZNJacOHKc0lBF4ibcggsgbgUEOYUCgg0Lj0Yz37z5cbDD2BpVnFEuL8lWyhQQAYcsSwiUakW6lAk4EhPXORUOYg2VQCBVK1dbGi0DcBQyJwickzXD54enx6XUDaHlqEqrHPmiW5W4DOKQIyO1yBxEyBEbbeyFSXyxXcwlOLRsyFYQN+tP1VOTNOBYqkrNNUE4WxOHKWWsXAMRRlHLt/DZ1Xc0lbr6zgbhtJ1xpFbmtOmR1Fa6zdbjsdf5CoTR2MMx6Q3aTwYx/qjvvVVvm97+uaFJ04pcn9dULDwQTnyfD7Vgqxb8Qy2c/JCb+UuTpngz+HrLTaZf3FHrD0O3Pn9nTO6vwVHK4gpiFPXeNcTxQdRyyNipZf9tv8dsW8YY6xjr9ocn93u7O4Ou69jL61vnn/d9zOe6HmNs4N/gHR0WxkY=';

/**
 * A project file saved by schema v2 (PixelPad 0.2.4, first .pixelpad release; adds fileStatus).
 * NEVER regenerate this string.
 */
const PROJECT_V2_BASE64 =
  'UFhQRAIAAACtAgAAeJyVkcFu1DAQhr2FB+ARqv/soiQkuyufgAPiwqkSKkI9uMlk15ITR7aTblhF4k14C14A8VaFIHu321ZwwZKtkf9v/hmP3Rlje7hyS438SNYp00JkHLLrINCpHelOVuCoTNk31HqIPVQFgVrtfG/pYsjA0cqGIPCerDn/+e3H90HqkTBxuM4qTyHpVlV+C/GKY0tqs/WxTGm0sR9MFZLt5kaCQ8uRrIP4vL93fWuqERyDcupGE4S3PXGYTpbKjxBZUUz8BL+7eozWUrvHbJqtp2uO2sqGDjWq3kofX50mSfB5uMiKJMAl6QMaO4NIjvkx2sVzjOc/X2jq2pGPuqZ2E4AsD3WObunJLf0Ptyx/YncdJk2aykPj+xOXrx+45RQGQ7dB/2JME6bB0cn2CuKiiNEniNXLYuKQpVdD/La/25w4aqXp0kvfu4A4OVD1xkOkq2W+XC3XSVgclbJ+vFRtSUdpneRRmibGGJsZm1+cv/76/NnZYp5ndvfr9xx2iMNd0OaIMbYIe/EHcr7Zjw==';

/**
 * A project file saved by schema v3 (PixelPad 0.4.0; palettes, color mode, Indexed pixels):
 * INDEXED_FIXTURE. NEVER regenerate this string.
 */
const PROJECT_V3_BASE64 =
  'UFhQRAMAAABoAwAAeJyVUtFq2zAUtZt+yDjP6nCcOQl66wqDwgpjZaNj5EGxrmox2TKynCYL/vchxUkT1pfqQVx0zz' +
  '3nXN37fZIke3RlRbX4Sa7TtgGfMYi2BUert2RaIcEgbdnX1HjwPbQEh9Jb3zu62czA0IiawHHfSNqS/FCRsxgYutZp' +
  'T6HkRUtfReaK9HPlwXOG0hrrHqwMpfpQCoZWGPKeOvDf+yPxXSWcKD25DmNZSCMbDxjWlK9nQqnLMMuKQohlAKjxYM' +
  'VQkxfBleh9ZR04HggMRpfUlFHuLsMwsJP8j/s3ZEcBpWL4yjoMKwZRer2hb4dWwLNTW19t+Qfcu54YjNiRu+jzs5U7' +
  'MGx0p9eGjjjbilL7HXheFGeuvjydQ5Uw3Tl2mi+DEeVEPf6l7J3wccDTLAs8rw95kQVwSeYAjc6i7Vgfo228d/F+c5' +
  'xWqY58zBtqngNgHmRGsumJbPoOsvk52SrsFBkqD673J9Q0v9DERtNLyP+1tj5kW9E8gd8UMfoFvvhYDMcxBeT/JgcG' +
  'pQ09euH7LkA6sSF5G9QW80/zxXwZ14BBaud3jzquTtMbMwxJejW5TtPryVWapEmSpOk/BioKzw==';

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const plain = (s: Awaited<ReturnType<typeof decodeProject>>) => ({
  ...s,
  cels: s.cels.map((c) => ({
    ...c,
    pixels: [...c.pixels],
    ...(c.indices ? { indices: [...c.indices] } : {}),
  })),
  selection: s.selection ? [...s.selection] : null,
});

/**
 * A project file saved by schema v4 (PixelPad 0.5.0: groups, blend modes, layer types, a
 * reference layer): LAYERED_FIXTURE() saved with savedAt 1796385600000. NEVER regenerate.
 */
const PROJECT_V4_BASE64 =
  'UFhQRAQAAAAfCQAAeJytVd9v5DQQToEHHrn/YDUPCKS0ytqJs8kTnCoQp0NUqkCHUB+cZLwb1Ykjx2m7rCLdP8R/CCyynf1xB+0thUiJvtjjmW88n8e/fRoEG+jLFTb8J9R9rVrI4xB410EOXf2AsuMVhFCpcmiwNZBvoK4gB1E/mEHj+V0MIbS8QcjhNV+j7mefz5ZaDV0PYwh9p2uDdtV9XZkV5DSEFdbLlYGchFAqqfT3qrKr9bLgEELHJRqDPeS/bHaOL1HwQRqYFtg5iNwjBIRACIlo7GCckAUtHWSMZnTu4EIkjBYOViKdE+ZhxiPmIWJJM+6gKAShfjTLMEl8CMYLpB7SNIsZ+mgFy4hwMCFxQTwHSmhJMw8FFek0GrFoQbxtwRA9M0azQkweRFmhty2LqhA+CzE9lk7BqyL1CcUpLjxkGePMU0+yhCU+RMpisvCjvKSEkinjJGXUwzQtCj7tTpbGE+RMuDRvQmjQcFs4PpiV0rYK/L59qet2iRpCkHWJbWmrczUUsu5XWM2K9cyscOZXzIR9NeJs6HH2xZUV0ytVt8ZODM2XMI43lp2p7/DKFx3yaC+A16q8hVxw2WMI0inrWBIveXlrZdZadZp1Z8eK47G7uq8LiZAbPVgPqrzFau9QdbyszRpykiQhFBLbapJhq3TDpROidoI/nzvZSd71ewdjuCdyveKVuj+Q2K9/hID/28fPonfDN4M0dSfXRwTok/G/lU9H3+3gqfm7E3apqiWeTOGbN/7EH2jsfk8tQvTeLvSlRmyPCMRPEvhhMKj/K4d/KwTr7ojD1UoZdYiuUaB2B+RUJczf34STlBgeRco38GCtLpIQ1q6/9iW3caMLkoTQN0rZFuzjTv2YHPrxPAQlRI/GHUOJ7dIaLMajJL9rb09X+gd3WA5N3areTn7guN2EIDRvpluhGjQ37qqaR5GdK1H6GdcnHH1n7tCD+67d9x8voV3Si0PSJLZJT97mz/JGySPuyLPcJewRd+x5uUbvuLuxVzVKLP22bvZ28yg+GLLR1hrvrcGvSjWQz4ktXPsG8vPEoZ8hTy+ScdfXreXfeY4hiFriteFm6K1Jz++w+tqGSzNGFwlzd3sIVa3N+rp22m4HKceRwou34sfLbRAEwTYItp/Nvnr7yccfnW232+D3P/7838bPgiA4O/sLmozk7g==';

describe('project format', () => {
  it('opens a file saved by schema v1 through the 1 -> 2 migration', async () => {
    const snap = await decodeProject(fromB64(PROJECT_V1_BASE64));
    // Every v1 field is kept; the migration adds "never saved to a file".
    expect(plain(snap)).toEqual(plain(FIXTURE_SNAPSHOT()));
    expect(snap.fileStatus).toEqual({ savedAt: null, dirtySince: null });
  });

  it('opens a file saved by schema v2 (0.2.4)', async () => {
    const snap = await decodeProject(fromB64(PROJECT_V2_BASE64));
    expect(plain(snap)).toEqual(
      plain({
        ...FIXTURE_SNAPSHOT(),
        id: 'fixture-v2',
        fileStatus: { savedAt: 1764676800000, dirtySince: 1764680400000 },
      }),
    );
  });

  it('round-trips an Indexed project with two palettes (indices, duplicates, metadata)', async () => {
    const s = INDEXED_FIXTURE();
    const back = await decodeProject(await encodeProject(s));
    expect(plain(back)).toEqual(plain(s));
    expect(back.cels[0]!.indices).toEqual(s.cels[0]!.indices);
  });

  it('round-trips RGBA and Grayscale projects with several palettes', async () => {
    for (const colorMode of ['rgba', 'grayscale'] as const) {
      const s = {
        ...FIXTURE_SNAPSHOT(),
        colorMode,
        palettes: INDEXED_FIXTURE().palettes,
        activePalette: 1,
        paletteLock: true,
      };
      expect(plain(await decodeProject(await encodeProject(s)))).toEqual(plain(s));
    }
  });

  it('opens a file saved by schema v3 (0.4.0, Indexed with two palettes)', async () => {
    const snap = await decodeProject(fromB64(PROJECT_V3_BASE64));
    expect(plain(snap)).toEqual(
      plain({ ...INDEXED_FIXTURE(), fileStatus: { savedAt: 1764676800000, dirtySince: null } }),
    );
  });

  it('round-trips layers (groups, blend modes, hidden, locked, reference) in RGBA and Indexed', async () => {
    for (const indexed of [false, true]) {
      const s = LAYERED_FIXTURE(indexed);
      const back = await decodeProject(await encodeProject(s));
      expect(plain(back)).toEqual(plain(s));
      expect(back.layers[5]!.reference!.pixels).toEqual(s.layers[5]!.reference!.pixels);
      // through a live document and back (what Save does)
      const again = snapshotFromSession(sessionFromSnapshot(back));
      expect(plain(again)).toEqual(plain(s));
    }
  });

  it('opens a file saved by schema v4 (0.5.0, layers and groups)', async () => {
    const snap = await decodeProject(fromB64(PROJECT_V4_BASE64));
    expect(plain(snap)).toEqual(
      plain({ ...LAYERED_FIXTURE(), fileStatus: { savedAt: 1796385600000, dirtySince: null } }),
    );
  });

  it('older files open as normal, top-level layers (3 -> 4 migration)', async () => {
    const snap = await decodeProject(fromB64(PROJECT_V3_BASE64));
    for (const l of snap.layers) {
      expect(l).toMatchObject({ type: 'normal', locked: false, blendMode: 'normal', parent: -1 });
    }
  });

  it('rejects bad layer trees and bad reference layers', async () => {
    const bad = async (edit: (s: ReturnType<typeof LAYERED_FIXTURE>) => void) => {
      const s = LAYERED_FIXTURE();
      edit(s);
      await expect(decodeProject(await encodeProject(s))).rejects.toBeInstanceOf(FileError);
    };
    await bad((s) => void (s.layers[1]!.parent = 6)); // parent is not a group
    await bad((s) => void (s.layers[3]!.parent = 3)); // own parent
    await bad((s) => void (s.layers[6]!.type = 'background')); // background not at the bottom
    await bad((s) => void (s.layers[5]!.reference!.scale = 0));
    await bad((s) => void (s.layers[1]!.blendMode = 'nope' as never));
    await bad((s) => void (s.cels[3]!.layer = 3)); // cel on a group
    const s = LAYERED_FIXTURE();
    s.layers[6]!.name = 'a\u0000b\u202e' + 'x'.repeat(100);
    const back = await decodeProject(await encodeProject(s));
    expect(back.layers[6]!.name).toBe('ab' + 'x'.repeat(62));
  });

  it('rejects bad palettes in schema 3 files', async () => {
    const s = INDEXED_FIXTURE();
    const bad = { ...s, cels: [{ ...s.cels[0]!, indices: undefined }] };
    await expect(encodeProject(bad)).rejects.toThrow(RangeError);
  });

  it('reads and checks the header without decompressing', () => {
    const v2 = fromB64(PROJECT_V2_BASE64);
    expect(isProjectFile(v2)).toBe(true);
    expect(isProjectFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
    expect(readProjectHeader(v2)).toEqual({ version: 2, rawLength: expect.any(Number) });
    new DataView(v2.buffer).setUint16(4, PROJECT_SCHEMA_VERSION + 1, true);
    expect(() => readProjectHeader(v2)).toThrow(expect.objectContaining({ code: 'newer-version' }));
    expect(() => readProjectHeader(v2.subarray(0, 11))).toThrow(FileError);
  });

  it('round-trips every field and exact pixel values', async () => {
    const s = { ...FIXTURE_SNAPSHOT(), fileStatus: { savedAt: 5, dirtySince: 7 } };
    const bytes = await encodeProject(s);
    expect(new DataView(bytes.buffer).getUint16(4, true)).toBe(PROJECT_SCHEMA_VERSION);
    expect(plain(await decodeProject(bytes))).toEqual(plain(s));
  });

  it('refuses files from a newer version instead of half-reading them', async () => {
    const bytes = fromB64(PROJECT_V1_BASE64);
    new DataView(bytes.buffer).setUint16(4, PROJECT_SCHEMA_VERSION + 1, true);
    await expect(decodeProject(bytes)).rejects.toMatchObject({ code: 'newer-version' });
  });

  it('runs migrations in order from the file version to the current one', () => {
    const migrations = {
      1: (j: Record<string, unknown>) => ({ ...j, renamed: j.old, old: undefined }),
      2: (j: Record<string, unknown>) => ({ ...j, added: true }),
    };
    const out = migrateProjectJson({ schemaVersion: 1, old: 'x' }, 1, 3, migrations);
    expect(out).toMatchObject({ schemaVersion: 3, renamed: 'x', added: true });
    expect(() => migrateProjectJson({}, 1, 4, migrations)).toThrow(FileError);
  });

  it('rejects hostile files with a FileError', async () => {
    const code = async (b: Uint8Array) =>
      decodeProject(b).then(
        () => 'ok',
        (e: FileError) => e.code,
      );
    expect(await code(new Uint8Array(3))).toBe('corrupt');
    expect(await code(new TextEncoder().encode('not a project file'))).toBe('unsupported-format');
    const forge = async (
      json: unknown,
      blobs = new Uint8Array(0),
      rawLength?: number,
      version = 1,
    ) => {
      const j = new TextEncoder().encode(JSON.stringify(json));
      const raw = new Uint8Array(4 + j.length + blobs.length);
      new DataView(raw.buffer).setUint32(0, j.length, true);
      raw.set(j, 4);
      raw.set(blobs, 4 + j.length);
      const z = await zlibCompress((push) => push(raw));
      const out = new Uint8Array(12 + z.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, 0x44505850, true);
      dv.setUint16(4, version, true);
      dv.setUint32(8, rawLength ?? raw.length, true);
      out.set(z, 12);
      return out;
    };
    const base = {
      schemaVersion: 1,
      document: { id: 'x', name: 'x' },
      sprite: {
        width: 1,
        height: 1,
        colorMode: 'rgba',
        layers: [{ name: 'L', visible: true, opacity: 255 }],
        frames: [{ duration: 100 }],
        cels: [{ layer: 0, frame: 0, x: 0, y: 0, width: 1, height: 1, offset: 0, length: 4 }],
      },
      selection: null,
      view: { zoom: 1, panX: 0, panY: 0 },
      active: { layer: 0, frame: 0 },
    };
    expect(await code(await forge(base, new Uint8Array(4)))).toBe('ok');
    expect(await code(await forge(base, new Uint8Array(2)))).toBe('corrupt'); // blob out of range
    expect(await code(await forge(base, new Uint8Array(4), 2_000_000_000))).toBe('corrupt'); // raw cap
    const big = structuredClone(base);
    big.sprite.width = 5000;
    expect(await code(await forge(big, new Uint8Array(4)))).toBe('over-limits');
    const manyLayers = structuredClone(base);
    manyLayers.sprite.layers = Array.from({ length: 257 }, () => base.sprite.layers[0]!);
    expect(await code(await forge(manyLayers, new Uint8Array(4)))).toBe('over-limits');
    const manyFrames = structuredClone(base);
    manyFrames.sprite.frames = Array.from({ length: 1001 }, () => ({ duration: 100 }));
    expect(await code(await forge(manyFrames, new Uint8Array(4)))).toBe('over-limits');
    const negative = structuredClone(base);
    negative.sprite.height = -1;
    expect(await code(await forge(negative, new Uint8Array(4)))).toBe('corrupt');
    for (const junk of [null, 5, 'x', [], { sprite: 'x' }]) {
      expect(await code(await forge(junk))).toBe('corrupt');
    }
    const badStatus = { ...structuredClone(base), fileStatus: { savedAt: 'x', dirtySince: -3 } };
    const decoded = await decodeProject(await forge(badStatus, new Uint8Array(4)));
    expect(decoded.fileStatus).toEqual({ savedAt: null, dirtySince: null });
    const badCel = structuredClone(base);
    badCel.sprite.cels[0]!.layer = 3;
    expect(await code(await forge(badCel, new Uint8Array(4)))).toBe('corrupt');
    const v3 = {
      ...structuredClone(base),
      schemaVersion: 3,
      fileStatus: { savedAt: null, dirtySince: null },
      sprite: {
        ...structuredClone(base.sprite),
        colorMode: 'indexed',
        palettes: [{ name: 'P', colors: ['ff0000ff'] }],
        activePalette: 0,
        paletteLock: false,
        cels: [{ ...base.sprite.cels[0]!, length: 1 }],
      },
    };
    expect(await code(await forge(v3, new Uint8Array([0]), undefined, 3))).toBe('ok');
    const v3Decoded = await decodeProject(await forge(v3, new Uint8Array([0]), undefined, 3));
    expect([...v3Decoded.cels[0]!.pixels]).toEqual([0xff0000ff]);
    const badColor = structuredClone(v3);
    badColor.sprite.palettes[0]!.colors = ['<script>'];
    expect(await code(await forge(badColor, new Uint8Array([0]), undefined, 3))).toBe('corrupt');
    const tooMany = structuredClone(v3);
    tooMany.sprite.palettes[0]!.colors = new Array(257).fill('00000000');
    expect(await code(await forge(tooMany, new Uint8Array([0]), undefined, 3))).toBe('corrupt');
    const noPal = structuredClone(v3);
    noPal.sprite.palettes = [];
    expect(await code(await forge(noPal, new Uint8Array([0]), undefined, 3))).toBe('corrupt');
    const badMode = structuredClone(v3);
    badMode.sprite.colorMode = 'cmyk';
    expect(await code(await forge(badMode, new Uint8Array([0]), undefined, 3))).toBe(
      'unsupported-format',
    );
    const lying = structuredClone(base);
    lying.sprite.cels[0]!.width = 4096;
    lying.sprite.cels[0]!.height = 4096;
    expect(await code(await forge(lying, new Uint8Array(4)))).toBe('corrupt');
  });

  it('fuzz: truncated, bit-flipped and random bytes never escape as anything but a FileError', async () => {
    let seed = 0x9e3779b9;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0x100000000;
    };
    const valid = await encodeProject({
      ...FIXTURE_SNAPSHOT(),
      fileStatus: { savedAt: 1, dirtySince: null },
    });
    const inputs: Uint8Array[] = [];
    for (let n = 0; n < valid.length; n++) inputs.push(valid.slice(0, n)); // every truncation
    for (let i = 0; i < 300; i++) {
      const b = valid.slice();
      const flips = 1 + Math.floor(rand() * 4);
      for (let k = 0; k < flips; k++) b[Math.floor(rand() * b.length)]! ^= 1 << (rand() * 8);
      inputs.push(b);
    }
    for (let i = 0; i < 200; i++) {
      const b = new Uint8Array(Math.floor(rand() * 600));
      for (let k = 0; k < b.length; k++) b[k] = rand() * 256;
      if (i % 2 === 0 && b.length >= 12) b.set(valid.subarray(0, 12)); // valid header, junk body
      inputs.push(b);
    }
    let ok = 0;
    for (const b of inputs) {
      try {
        await decodeProject(b);
        ok++;
      } catch (e) {
        expect(e).toBeInstanceOf(FileError);
      }
    }
    expect(ok).toBeLessThan(inputs.length); // the corrupt ones really were refused
  });
});
