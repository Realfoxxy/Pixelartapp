import { DB32, DB32_META } from '../core/palette';
import { plainSnapshotLayer, type ProjectSnapshot, type SnapshotLayer } from './projectFormat';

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
    layers: [plainSnapshotLayer('Body'), plainSnapshotLayer('FX', false, 128)],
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

/**
 * Test data for schema 4: groups (nested, collapsed, with opacity and blend mode), every layer
 * type, hidden and locked layers, blend modes, and a reference layer with a semi-transparent
 * image. `indexed` stores the same cels as palette indices.
 */
export const LAYERED_FIXTURE = (indexed = false): ProjectSnapshot => {
  const base = indexed ? INDEXED_FIXTURE() : FIXTURE_SNAPSHOT();
  const px = base.cels[0]!;
  const layer = (name: string, extra: Partial<SnapshotLayer>): SnapshotLayer => ({
    ...plainSnapshotLayer(name),
    ...extra,
  });
  const cel = (l: number) => ({
    ...px,
    layer: l,
    frame: 0,
    pixels: px.pixels.slice(),
    ...(px.indices ? { indices: px.indices.slice() } : {}),
  });
  return {
    ...base,
    id: indexed ? 'fixture-v4-indexed' : 'fixture-v4',
    name: 'Layers & groups',
    frames: [{ duration: 100 }],
    layers: [
      layer('Background', { type: 'background' }),
      layer('Shadow', { parent: 3, blendMode: 'multiply', opacity: 90, locked: true }),
      layer('Glow', { parent: 3, blendMode: 'colorDodge', visible: false }),
      layer('FX group', { type: 'group', parent: 4, opacity: 200, blendMode: 'screen' }),
      layer('Outer group', { type: 'group', collapsed: true }),
      layer('Photo', {
        type: 'reference',
        opacity: 100,
        locked: true,
        reference: {
          x: -1.5,
          y: 2,
          scale: 0.25,
          smooth: true,
          width: 2,
          height: 1,
          pixels: new Uint32Array([0x80112233, 0xff445566]),
        },
      }),
      layer('Ink', { blendMode: 'luminosity' }),
    ],
    cels: [cel(0), cel(1), cel(2), cel(6)],
    activeLayer: 6,
    activeFrame: 0,
  };
};
