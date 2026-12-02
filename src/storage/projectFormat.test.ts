import { describe, expect, it } from 'vitest';
import { FileError } from '../io/errors';
import { zlibCompress } from '../io/zlib';
import { FIXTURE_SNAPSHOT } from './projectFixture';
import {
  decodeProject,
  encodeProject,
  migrateProjectJson,
  PROJECT_SCHEMA_VERSION,
} from './projectFormat';

/**
 * A project file saved by schema v1 (PixelPad 0.2.0). NEVER regenerate this string: it proves that
 * files written by older versions still open. When the schema changes, add a new frozen file for
 * the new version and keep this one.
 */
const PROJECT_V1_BASE64 =
  'UFhQRAEAAABrAgAAeJyVkU1OwzAQhV3gAByhemsXNaGByivEArFhi0CoCzeZNJacOHKc0lBF4ibcggsgbgUEOYUCgg0Lj0Yz37z5cbDD2BpVnFEuL8lWyhQQAYcsSwiUakW6lAk4EhPXORUOYg2VQCBVK1dbGi0DcBQyJwickzXD54enx6XUDaHlqEqrHPmiW5W4DOKQIyO1yBxEyBEbbeyFSXyxXcwlOLRsyFYQN+tP1VOTNOBYqkrNNUE4WxOHKWWsXAMRRlHLt/DZ1Xc0lbr6zgbhtJ1xpFbmtOmR1Fa6zdbjsdf5CoTR2MMx6Q3aTwYx/qjvvVVvm97+uaFJ04pcn9dULDwQTnyfD7Vgqxb8Qy2c/JCb+UuTpngz+HrLTaZf3FHrD0O3Pn9nTO6vwVHK4gpiFPXeNcTxQdRyyNipZf9tv8dsW8YY6xjr9ocn93u7O4Ou69jL61vnn/d9zOe6HmNs4N/gHR0WxkY=';

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const plain = (s: Awaited<ReturnType<typeof decodeProject>>) => ({
  ...s,
  cels: s.cels.map((c) => ({ ...c, pixels: [...c.pixels] })),
  selection: s.selection ? [...s.selection] : null,
});

describe('project format', () => {
  it('opens a file saved by schema v1 (migration test skeleton)', async () => {
    const snap = await decodeProject(fromB64(PROJECT_V1_BASE64));
    expect(plain(snap)).toEqual(plain(FIXTURE_SNAPSHOT()));
  });

  it('round-trips every field and exact pixel values', async () => {
    const s = FIXTURE_SNAPSHOT();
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
    const forge = async (json: unknown, blobs = new Uint8Array(0), rawLength?: number) => {
      const j = new TextEncoder().encode(JSON.stringify(json));
      const raw = new Uint8Array(4 + j.length + blobs.length);
      new DataView(raw.buffer).setUint32(0, j.length, true);
      raw.set(j, 4);
      raw.set(blobs, 4 + j.length);
      const z = await zlibCompress((push) => push(raw));
      const out = new Uint8Array(12 + z.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, 0x44505850, true);
      dv.setUint16(4, 1, true);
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
    expect(await code(await forge(big, new Uint8Array(4)))).toBe('corrupt');
    const badCel = structuredClone(base);
    badCel.sprite.cels[0]!.layer = 3;
    expect(await code(await forge(badCel, new Uint8Array(4)))).toBe('corrupt');
    const lying = structuredClone(base);
    lying.sprite.cels[0]!.width = 4096;
    lying.sprite.cels[0]!.height = 4096;
    expect(await code(await forge(lying, new Uint8Array(4)))).toBe('corrupt');
  });
});
