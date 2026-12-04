import { DB32, DB32_META } from '../core/palette';
import type { ProjectSnapshot } from './projectFormat';

/**
 * Test data: the document stored in the frozen schema-v1 file in projectFormat.test.ts (as it
 * opens today: older files get the default palette through the 2 -> 3 migration).
 */
export const FIXTURE_SNAPSHOT = (): ProjectSnapshot => {
  const px = new Uint32Array([
    0x00000000, 0xff0000ff, 0x80402010, 0x01020304, 0x00ffffff, 0xfffefdfc,
  ]);
  return {
    id: 'fixture-v1',
    name: 'Hero şövalye',
    width: 3,
    height: 2,
    colorMode: 'rgba',
    palettes: [{ name: 'Default', colors: [...DB32], meta: { ...DB32_META } }],
    activePalette: 0,
    paletteLock: false,
    layers: [
      { name: 'Body', visible: true, opacity: 255 },
      { name: 'FX', visible: false, opacity: 128 },
    ],
    frames: [{ duration: 100 }, { duration: 250 }],
    cels: [
      { layer: 0, frame: 0, x: 0, y: 0, width: 3, height: 2, pixels: px },
      { layer: 1, frame: 1, x: 0, y: 0, width: 3, height: 2, pixels: px.slice().reverse() },
    ],
    selection: new Uint8Array([1, 0, 0, 0, 1, 1]),
    view: { zoom: 12, panX: -5, panY: 7.5 },
    activeLayer: 1,
    activeFrame: 1,
    fileStatus: { savedAt: null, dirtySince: null },
  };
};

/**
 * Test data for schema 3: an Indexed project with two palettes (a duplicate color, a transparent
 * entry, a semi-transparent entry) whose indices use both duplicates.
 */
export const INDEXED_FIXTURE = (): ProjectSnapshot => {
  const characters = [0x00000000, 0xff3a2bbe, 0xff3a2bbe, 0x80aa5500, 0xffffffff];
  const indices = new Uint8Array([0, 1, 2, 3, 4, 1]);
  const pixels = Uint32Array.from(indices, (i) => characters[i]!);
  return {
    ...FIXTURE_SNAPSHOT(),
    id: 'fixture-v3',
    name: 'Indexed hero',
    colorMode: 'indexed',
    palettes: [
      { name: 'Characters', colors: characters, meta: { author: 'Me', licence: 'CC0' } },
      { name: 'UI', colors: [0xff000000, 0xff00ff00], meta: {} },
    ],
    activePalette: 0,
    paletteLock: true,
    cels: [
      { layer: 0, frame: 0, x: 0, y: 0, width: 3, height: 2, pixels, indices },
      {
        layer: 1,
        frame: 1,
        x: 0,
        y: 0,
        width: 3,
        height: 2,
        pixels: pixels.slice().reverse(),
        indices: indices.slice().reverse(),
      },
    ],
  };
};
