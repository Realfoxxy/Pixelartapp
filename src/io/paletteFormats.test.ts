import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { FileError } from './errors';
import { filterLibrary, loadPaletteLibrary } from './paletteLibrary';
import {
  encodePalette,
  MAX_PALETTE_FILE_BYTES,
  PALETTE_FORMATS,
  parseAse,
  parsePaletteFile,
} from './paletteFormats';

const enc = (s: string) => new TextEncoder().encode(s);
const COLORS = [
  packRgba(0, 0, 0, 255),
  packRgba(255, 255, 255, 255),
  packRgba(190, 74, 47, 255),
  packRgba(1, 2, 3, 255),
];

describe('palette files', () => {
  it('every format round-trips opaque colors exactly', async () => {
    for (const f of PALETTE_FORMATS) {
      const bytes = await encodePalette(f, 'Mine', COLORS);
      const p = await parsePaletteFile(bytes);
      expect(p.format, f).toBe(f);
      expect(p.colors, f).toEqual(COLORS);
      if (f === 'gpl' || f === 'ase') expect(p.name).toBe('Mine');
    }
  });

  it('png and gpl (Channels: RGBA) and hex keep alpha', async () => {
    const withAlpha = [...COLORS, packRgba(10, 20, 30, 128), 0];
    for (const f of ['png', 'gpl', 'hex'] as const) {
      const p = await parsePaletteFile(await encodePalette(f, 'A', withAlpha));
      expect(p.colors, f).toEqual(withAlpha);
    }
  });

  it('reads Lospec .hex text, GIMP and JASC files written by other apps', async () => {
    const hex = await parsePaletteFile(enc('\uFEFFbe4a2f\r\n#D77643\n\n; comment\nead4aa\n'));
    expect(hex.colors).toEqual([
      packRgba(0xbe, 0x4a, 0x2f, 255),
      packRgba(0xd7, 0x76, 0x43, 255),
      packRgba(0xea, 0xd4, 0xaa, 255),
    ]);
    const gpl = await parsePaletteFile(
      enc('GIMP Palette\nName: Test <b>\nColumns: 4\n# x\n  0   0   0\tBlack\n255 255 255 White\n'),
    );
    expect(gpl.name).toBe('Test <b>');
    expect(gpl.colors).toEqual(COLORS.slice(0, 2));
    const pal = await parsePaletteFile(enc('JASC-PAL\r\n0100\r\n2\r\n0 0 0\r\n255 255 255\r\n'));
    expect(pal.colors).toEqual(COLORS.slice(0, 2));
  });

  it('truncates over 256 colors with a flag', async () => {
    const text = Array.from({ length: 300 }, (_, i) =>
      (i * 101).toString(16).padStart(6, '0'),
    ).join('\n');
    const p = await parsePaletteFile(enc(text));
    expect(p.colors).toHaveLength(256);
    expect(p.truncated).toBe(true);
  });

  it('rejects files over 1 MB and junk with a FileError', async () => {
    await expect(
      parsePaletteFile(new Uint8Array(MAX_PALETTE_FILE_BYTES + 1)),
    ).rejects.toMatchObject({
      code: 'too-large-file',
    });
    for (const junk of ['', 'hello world', 'GIMP Palette\n1 2', 'JASC-PAL\n0100\nx\n', '#12345']) {
      await expect(parsePaletteFile(enc(junk))).rejects.toBeInstanceOf(FileError);
    }
    const ase = await encodePalette('ase', 'x', COLORS);
    for (let n = 0; n < ase.length; n++) {
      try {
        parseAse(ase.slice(0, n));
      } catch (e) {
        expect(e).toBeInstanceOf(FileError);
      }
    }
    const bad = ase.slice();
    new DataView(bad.buffer).setUint32(14, 0x7fffffff); // block length far past the end
    expect(() => parseAse(bad)).toThrow(FileError);
  });

  it('the built-in library has names, licences and valid colors', async () => {
    const lib = await loadPaletteLibrary();
    expect(lib.length).toBeGreaterThanOrEqual(10);
    for (const p of lib) {
      expect(p.colors.length).toBeGreaterThan(0);
      expect(p.colors.length).toBeLessThanOrEqual(256);
      expect(p.meta.licence).toBeTruthy();
    }
    const e32 = lib.find((p) => p.id === 'endesga-32')!;
    expect(e32.colors).toHaveLength(32);
    expect(filterLibrary(lib, 'endesga', [], false).map((p) => p.id)).toEqual(['endesga-32']);
    expect(filterLibrary(lib, '', ['pico-8'], true).map((p) => p.id)).toEqual(['pico-8']);
    expect(filterLibrary(lib, '', ['cga-16'], false)[0]!.id).toBe('cga-16');
  });
});
