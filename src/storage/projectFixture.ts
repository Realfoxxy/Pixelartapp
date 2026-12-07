import { DB32, DB32_META } from '../core/palette';
import { defaultOnionSkin } from '../core/playback';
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
    // Older schemas (v1–v4) had no tags or onion settings: they open with none / the defaults.
    tags: [],
    onion: defaultOnionSkin(),
    selection: new Uint8Array([1, 0, 0, 0, 1, 1]),
    // Older schemas (v1–v5) had no named selections.
    selections: [],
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

/**
 * A project file saved by schema v3 (PixelPad 0.4.0; palettes, color mode, Indexed pixels):
 * INDEXED_FIXTURE. NEVER regenerate this string.
 */
export const PROJECT_V3_BASE64 =
  'UFhQRAMAAABoAwAAeJyVUtFq2zAUtZt+yDjP6nCcOQl66wqDwgpjZaNj5EGxrmox2TKynCYL/vchxUkT1pfqQVx0zz' +
  '3nXN37fZIke3RlRbX4Sa7TtgGfMYi2BUert2RaIcEgbdnX1HjwPbQEh9Jb3zu62czA0IiawHHfSNqS/FCRsxgYutZp' +
  'T6HkRUtfReaK9HPlwXOG0hrrHqwMpfpQCoZWGPKeOvDf+yPxXSWcKD25DmNZSCMbDxjWlK9nQqnLMMuKQohlAKjxYM' +
  'VQkxfBleh9ZR04HggMRpfUlFHuLsMwsJP8j/s3ZEcBpWL4yjoMKwZRer2hb4dWwLNTW19t+Qfcu54YjNiRu+jzs5U7' +
  'MGx0p9eGjjjbilL7HXheFGeuvjydQ5Uw3Tl2mi+DEeVEPf6l7J3wccDTLAs8rw95kQVwSeYAjc6i7Vgfo228d/F+c5' +
  'xWqY58zBtqngNgHmRGsumJbPoOsvk52SrsFBkqD673J9Q0v9DERtNLyP+1tj5kW9E8gd8UMfoFvvhYDMcxBeT/JgcG' +
  'pQ09euH7LkA6sSF5G9QW80/zxXwZ14BBaud3jzquTtMbMwxJejW5TtPryVWapEmSpOk/BioKzw==';

/**
 * Test data for schema 5 (0.6.0): two layers, three frames with their own durations, linked cels
 * (layer 0, frames 1 and 2 share frame 0's image), an empty cel (layer 1, frame 1), two tags and
 * non-default onion skin settings.
 */
export const TIMELINE_FIXTURE = (): ProjectSnapshot => {
  const a = new Uint32Array([0xff0000ff, 0x80402010, 0, 0xff00ff00, 0x01020304, 0xfffefdfc]);
  const b = new Uint32Array([0, 0xffffffff, 0x7f7f7f7f, 0, 0, 0xff000000]);
  const c = new Uint32Array([0xff112233, 0, 0, 0, 0, 0xff332211]);
  return {
    ...FIXTURE_SNAPSHOT(),
    id: 'fixture-v5',
    name: 'Walk cycle',
    layers: [plainSnapshotLayer('Body'), plainSnapshotLayer('Shadow', true, 160)],
    frames: [{ duration: 80 }, { duration: 120 }, { duration: 300 }],
    cels: [
      { layer: 0, frame: 0, x: 0, y: 0, width: 3, height: 2, pixels: a },
      { layer: 0, frame: 1, x: 0, y: 0, width: 3, height: 2, pixels: a, link: 0 },
      { layer: 0, frame: 2, x: 0, y: 0, width: 3, height: 2, pixels: a, link: 0 },
      { layer: 1, frame: 0, x: 0, y: 0, width: 3, height: 2, pixels: b },
      { layer: 1, frame: 2, x: 0, y: 0, width: 3, height: 2, pixels: c },
    ],
    tags: [
      { name: 'walk', from: 0, to: 2, color: 0xff3c4ce7, direction: 'pingpong', repeat: 2 },
      { name: 'idle', from: 2, to: 2, color: 0xff5ec96f, direction: 'reverse', repeat: 0 },
    ],
    onion: {
      enabled: true,
      before: 2,
      after: 1,
      opacity: 120,
      falloff: 0.5,
      tint: false,
      limitToTag: true,
    },
    selection: null,
    selections: [],
    activeLayer: 0,
    activeFrame: 2,
    fileStatus: { savedAt: 1796990400000, dirtySince: null },
  };
};

/**
 * TIMELINE_FIXTURE saved by schema v5 (PixelPad 0.6.0). NEVER regenerate this string: it proves
 * that files written by 0.6.0 still open after later format changes.
 */
export const PROJECT_V5_BASE64 =
  'UFhQRAUAAABQBwAAeJydVd+L4zYQTtuDvvb+gzBPLWgPR7Ll2E/t0afSwsIe/UHJgyyPEhHFMrKcbLqE7R/eXq6Skuzt7hXaHbD5LGm+mZG+kV99OZncwSBXuBE/oxu07aAuCIi+hxp6fYumFy0QaK0cN9h5qO9At1CD0rd+dHi1LYBAJzYINfwizHoq99IgHAgMvdMeg8NOt34FNSOwQr1ceagpAWmNdT/ZNji6ZSOAQC8Meo8D1L/fnTm/RyVG4+HkEOYgi6YUEKCUZiyPMC/onMkIOWcVm0U4VwVnTYStKmeUJ1iJjCeIKFklIlSNoiyNVhUWRQrBRYMsQVZWOccUreEVVREWNG9oyoFRJlmVoGKqPI1mPJvTtLbhiCkzzqpGnRiUbDGtlU3bqFSFOllIpxFtU6aC8hLnCfKKC55SL6qCFylEyXM6T6NCMsroqeKi5CzBsmwacdqdqsxPUHAVy1wQ2KAX4eDE6FfWhVMQu+6t090SHRAwWmInw+lcj43RwwrbabOf+hVOk8dUhcchTscBp19fBx39YHXnw8S4+QYOh0XIzustXqdDhzq7COBHK9dQK2EGJGDEHt0jSby17R4I+H0fvjrrNsIAga0edGMQau/G4GflGtsLje2F1H4PNS0KAo3Brj2J70LQCxcVfjWLYjOiHy4EB3IJf7MSrd29PIEZz16SwIKAcmJz6o52dMLHbp1nIbeH7xl9MsCyLDhLNMk1bmjc7sgX0W187+P7k91qlRrQx3mD3TIsoHmI84xt9h/YjO7WUGef9Kcv8p+9qBqa/0s5s/+Vzpkunz+iWxDwYvlIujth1qGznd1EOm8f7kKoActcMhlaVDuU6fig192yt90SCDjsUYSYH8lRtwYvlPQZJVeyKvAJpcMtugE/YswOiwMB28X5O8BONCZoL0m5QWVd2gyh/GmDHgRNw+kJY6xSUGdvCgJeBx2fO1hvtH9n34ll4gv/BjTnZLrRmNA7uAuB/7ChjBkNzdD9CvVVEdFvUJdvisP5zggrnwvnQEBpgzde+HEISwaxxfY7D/WsrHhVZXn8b8St8PsbHa+wEP5wOE4mx6+m3/45CXacHF998flnf/39/hg//7H7+/v7yYMdGbw+Tp7Ya2DHD7pKOZY=';

/**
 * Test data for schema 6: the walk cycle with two named selections (one with a non-ASCII name)
 * and an active selection.
 */
export const SELECTIONS_FIXTURE = (): ProjectSnapshot => ({
  ...TIMELINE_FIXTURE(),
  id: 'fixture-v6',
  name: 'Named selections',
  selection: new Uint8Array([0, 1, 1, 0, 0, 1]),
  selections: [
    { name: 'character face', mask: new Uint8Array([1, 1, 0, 0, 0, 0]) },
    { name: 'gölge', mask: new Uint8Array([0, 0, 0, 1, 1, 1]) },
  ],
});

/**
 * SELECTIONS_FIXTURE saved by schema v6 (PixelPad 0.7.0). NEVER regenerate this string: it
 * proves that files written by 0.7.0 still open after later format changes.
 */
export const PROJECT_V6_BASE64 =
  'UFhQRAYAAADlBwAAeJydVVGP4zQQbgGJV+4fVPMEUvaU2onT5AlOPKEDrbQnBEL74Djj1lo3jhynu2VVLW/3j+4P8LeAgu202+4eEqylRp/tmc/f2DPT959PJvfQixWu+Y9oe2VaqFgCvOuggk7doe54Awk0RgxrbB1U96AaqECqOzdYvNgwSKDla4QKfuBrbGY9ahROmbaHXQJ9Z5VD73arGreCiiawQrVcOahIAsJoY783jXe3y5pDAh3X6Bz2UP1yf2D+FiUftIPRwe9BGoaUkAAhJKVZgFlOFlQEyBgt6TzAhcwZrQNsZDEnLMKSpyxCREFLHqCsJaFxtSwxz+MRjNdII6RFmTGMp9WsJDLAnGQ1iRoooYKWEUoqi3E1ZemCRNuaIUZljJa1HBmkaDDairqpZYxCjsPLqXlTFzGgrMBFhKxknEXpeZmzPB5RsIws4ioXlFAyRpwXjEZYFHXNx9spi2yEnMkQ5nUCa3TcPxwf3MpY/wr8tn1jVbtECwloJbAV/nUuh1qrfoXNrN7O3Apn0WMm/c8izoYeZ19e+mz6zqjW+Y1h/RXsdtdenVMbvIyPDlV6TIC3RtxAJbnuMQHNt2jPUuKNabaQgNt2ftYau+YaEtioXtUaoXJ28H5G3GBzpDEdF8ptoSJ5nkCtsW3G5DsSdNyGPL+Yh2TTvOuPBLvkePzVijfm9uUC5ix9iYDrBKTl67E6msFyF2p2kXptj/M5ebJA09Q7C9TRNVxouO7AF9Bd+G7D96PVaqTs0YV9je3SG5DMn/OMbf4f2LRqb6BKP+pPXuQ/f1E0JPuXcOb/S86BLluc0V0n4PjyLHVvub7xlW3NOtA589gLoQIsMkGFL1FlYycNvbhddqZdQgIWO+T+zJN0VI3GIyV5RsmkKHN8Qmlxg7bHE8aQIif9+0SzWHHLhUM7k1x4n0O4BXkMl50oWv7+QS/PDBenhte7BEwbhNwDtrzWPsljzdQojY23zqUbX+KxcohPE661kRKq9HWegFO+YA6tQq2Ve2fe8WXk252E5A876FlkZ8Jho/DW7/9q/B3Oia/E9ieoLvKAfoaqeJ3vDg3LWz7P2l0CUmm8ctwNvTfp+QabbxxU86JkZZlm4U8rvIPbXqnQP9tB691uP5nsv5h9/dvEj/1k/9mnn0z/+POvfZj+Mx4eHh4mj2NP4dV+8mS8ArqfTsfJdDqd+Mn0bzkhZaE=';
