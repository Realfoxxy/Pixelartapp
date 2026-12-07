import { colorOfIndex } from '../core/colorMode';
import { isValidSpriteSize, MAX_FRAMES, MAX_LAYERS } from '../core/limits';
import {
  cleanMeta,
  cleanPaletteName,
  DB32,
  DB32_META,
  MAX_PALETTE_COLORS,
  MAX_PALETTES,
  type PaletteMeta,
} from '../core/palette';
import { isBlendMode, type BlendMode } from '../core/blend';
import { layersValid } from '../core/layers';
import {
  cleanLayerName,
  cleanSelectionName,
  cleanTagName,
  COLOR_MODES,
  LAYER_TYPES,
  MAX_FRAME_MS,
  MAX_TAG_REPEAT,
  MAX_NAMED_SELECTIONS,
  MAX_TAGS,
  TAG_DIRECTIONS,
  type ColorMode,
  type Layer,
  type LayerType,
  type TagDirection,
} from '../core/sprite';
import { defaultOnionSkin, sanitizeOnion, type OnionSkin } from '../core/playback';
import { FileError } from '../io/errors';
import { zlibCompress, zlibInflateCapped } from '../io/zlib';

/**
 * PixelPad project file (".pixelpad"; the same bytes are used for autosave). Layout (little-endian):
 *   "PXPD" | u16 schemaVersion | u16 0 | u32 rawLength | zlib(raw)
 *   raw = u32 jsonLength | JSON (UTF-8) | binary blobs (cel pixels, selection mask)
 * Cel blobs hold RGBA8 pixels, or one palette index per pixel in Indexed mode (schema 3+).
 * Schema 4+: layer types (group, reference, background), lock, blend mode, group nesting
 * (`parent` = index of the group layer, -1 = top level), reference images (RGBA8 blobs).
 * Schema 5+: tags (name, range, color, direction, repeat), onion skin settings, linked cels
 * (`link` = index of the cel whose image they share; no blob of their own) and empty cels (not
 * stored). Identical cel images are stored once (blob references may repeat).
 * Schema 6+: named selections (`sprite.selections`: name + sprite-sized 0/1 mask blob).
 * The JSON carries `schemaVersion` too. Older versions are upgraded by MIGRATIONS on load;
 * files from a newer app version are refused (never partially read).
 */
export const PROJECT_SCHEMA_VERSION = 6;
export const PROJECT_FILE_EXTENSION = 'pixelpad';
const MAGIC = 0x44505850; // "PXPD"
const HEADER = 12;
export const PROJECT_HEADER_BYTES = HEADER;
/** Cap on decompressed size (hostile files, mobile memory). */
export const MAX_PROJECT_RAW_BYTES = 1024 * 1024 * 1024;

/** Structured-clonable, self-contained document state (what autosave writes). */
export interface ProjectSnapshot {
  id: string;
  name: string;
  width: number;
  height: number;
  colorMode: ColorMode;
  /** Schema 3+: every palette of the project, in order (at least one). */
  palettes: SnapshotPalette[];
  activePalette: number;
  paletteLock: boolean;
  layers: SnapshotLayer[];
  frames: { duration: number }[];
  cels: {
    layer: number;
    frame: number;
    x: number;
    y: number;
    width: number;
    height: number;
    pixels: Uint32Array;
    /** Indexed mode only: palette index per pixel (the source of truth; pixels are derived). */
    indices?: Uint8Array;
    /**
     * Schema 5+: index (in `cels`, always earlier) of the cel whose image this linked cel shares.
     * Its pixels/indices are then that cel's arrays.
     */
    link?: number;
  }[];
  /** Schema 5+: frame tags. */
  tags: SnapshotTag[];
  /** Schema 5+: onion skin settings of the document. */
  onion: OnionSkin;
  selection: Uint8Array | null;
  /** Schema 6+: named selections (sprite-sized 0/1 masks). */
  selections: { name: string; mask: Uint8Array }[];
  view: { zoom: number; panX: number; panY: number };
  activeLayer: number;
  activeFrame: number;
  /** Project-file status (schema 2+): when last saved to a file, and since when changed after. */
  fileStatus: FileStatus;
}

export interface SnapshotTag {
  name: string;
  from: number;
  to: number;
  /** Packed RGBA (opaque). */
  color: number;
  direction: TagDirection;
  repeat: number;
}

export interface SnapshotLayer {
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  /** Index of the group layer this layer is in; -1 = top level. */
  parent: number;
  collapsed: boolean;
  /** Reference layers: the image (RGBA, also in Indexed mode) and how it is placed. */
  reference?: {
    x: number;
    y: number;
    scale: number;
    smooth: boolean;
    width: number;
    height: number;
    pixels: Uint32Array;
  };
}

/** A normal top-level layer (older files, tests). */
export const plainSnapshotLayer = (name: string, visible = true, opacity = 255): SnapshotLayer => ({
  name,
  type: 'normal',
  visible,
  locked: false,
  opacity,
  blendMode: 'normal',
  parent: -1,
  collapsed: false,
});

export interface SnapshotPalette {
  name: string;
  /** Packed straight RGBA (see color.ts). */
  colors: number[];
  meta: PaletteMeta;
}

export interface FileStatus {
  /** Time (ms since epoch) of the last save to a .pixelpad file; null = never. */
  savedAt: number | null;
  /** First change not yet saved to a file (ms since epoch); null = no such change. */
  dirtySince: number | null;
}

/** Progress callback: fraction done, 0–1. */
export type Progress = (fraction: number) => void;

interface BlobRef {
  offset: number;
  length: number;
}

interface LayerJsonV4 {
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  parent: number;
  collapsed: boolean;
  reference?: {
    x: number;
    y: number;
    scale: number;
    smooth: boolean;
    width: number;
    height: number;
  } & BlobRef;
}

interface TagJsonV5 {
  name: string;
  from: number;
  to: number;
  /** "rrggbb" */
  color: string;
  direction: TagDirection;
  repeat: number;
}

/**
 * JSON part of schema v5 (= v4 + tags, onion, cel links). JSON part of schema v4. v3 = layers are only { name, visible, opacity } (all normal, top
 * level); v2 = v3 without palettes, activePalette, paletteLock (colorMode always 'rgba');
 * v1 = v2 without `fileStatus`.
 */
interface ProjectJsonV4 {
  schemaVersion: 6;
  app: 'pixelpad';
  document: { id: string; name: string };
  sprite: {
    width: number;
    height: number;
    colorMode: ColorMode;
    /** Colors as "rrggbbaa" hex strings. */
    palettes: { name: string; colors: string[]; meta?: PaletteMeta }[];
    activePalette: number;
    paletteLock: boolean;
    layers: LayerJsonV4[];
    frames: { duration: number }[];
    cels: ({
      layer: number;
      frame: number;
      x: number;
      y: number;
      width: number;
      height: number;
      link?: number;
    } & Partial<BlobRef>)[];
    tags: TagJsonV5[];
    selections: ({ name: string } & BlobRef)[];
  };
  onion: OnionSkin;
  selection: BlobRef | null;
  view: { zoom: number; panX: number; panY: number };
  active: { layer: number; frame: number };
  fileStatus: FileStatus;
}

type Migration = (json: Record<string, unknown>) => Record<string, unknown>;

/**
 * MIGRATIONS[n] upgrades the JSON of schema n to schema n + 1. Every format change adds one entry
 * plus a test that opens a file saved by the older version (see projectFormat.test.ts).
 */
export const MIGRATIONS: Record<number, Migration> = {
  // 1 -> 2 (0.2.4): project-file status did not exist; v1 data was never saved to a file.
  1: (j) => ({ ...j, fileStatus: { savedAt: null, dirtySince: null } }),
  // 2 -> 3 (0.4.0): palettes and color modes. Older projects were RGBA and get the default palette.
  2: (j) => {
    const sprite = j.sprite && typeof j.sprite === 'object' ? j.sprite : {};
    return {
      ...j,
      sprite: {
        ...sprite,
        palettes: [{ name: 'Default', colors: DB32.map(colorToHex8), meta: DB32_META }],
        activePalette: 0,
        paletteLock: false,
      },
    };
  },
  // 3 -> 4 (0.5.0): layer types, lock, blend modes, groups. Older layers are normal, top level.
  3: (j) => {
    const sprite = (j.sprite && typeof j.sprite === 'object' ? j.sprite : {}) as Record<
      string,
      unknown
    >;
    const layers = Array.isArray(sprite.layers) ? (sprite.layers as unknown[]) : sprite.layers;
    return {
      ...j,
      sprite: {
        ...sprite,
        layers: Array.isArray(layers)
          ? layers.map((l) =>
              l && typeof l === 'object'
                ? {
                    ...l,
                    type: 'normal',
                    locked: false,
                    blendMode: 'normal',
                    parent: -1,
                    collapsed: false,
                  }
                : l,
            )
          : layers,
      },
    };
  },
  // 4 -> 5 (0.6.0): tags, onion skin, linked cels. Older projects have no tags and keep their
  // frames (every saved project has at least one frame; a missing list becomes one 100 ms frame).
  4: (j) => {
    const sprite = (j.sprite && typeof j.sprite === 'object' ? j.sprite : {}) as Record<
      string,
      unknown
    >;
    const frames =
      Array.isArray(sprite.frames) && sprite.frames.length > 0
        ? sprite.frames
        : [{ duration: 100 }];
    return { ...j, sprite: { ...sprite, frames, tags: [] }, onion: defaultOnionSkin() };
  },
  // 5 -> 6 (0.7.0): named selections. Older projects have none.
  5: (j) => {
    const sprite = (j.sprite && typeof j.sprite === 'object' ? j.sprite : {}) as Record<
      string,
      unknown
    >;
    return { ...j, sprite: { ...sprite, selections: [] } };
  },
};

/** "rrggbb" (lower case) of a packed opaque color. */
const colorToHex6 = (c: number): string => colorToHex8(c).slice(0, 6);

function hex6ToColor(s: unknown): number | null {
  return typeof s === 'string' && /^[0-9a-fA-F]{6}$/.test(s) ? hex8ToColor(`${s}ff`) : null;
}

/** FNV-1a hash of bytes (finds identical cel images to store once). */
function hashBytes(b: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i]!, 0x01000193);
  return h >>> 0;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** "rrggbbaa" (lower case) of a packed color. */
function colorToHex8(c: number): string {
  const b = (c >>> 0).toString(16).padStart(8, '0'); // aabbggrr
  return b.slice(6, 8) + b.slice(4, 6) + b.slice(2, 4) + b.slice(0, 2);
}

function hex8ToColor(s: unknown): number | null {
  if (typeof s !== 'string' || !/^[0-9a-fA-F]{8}$/.test(s)) return null;
  const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
  return ((n(6) << 24) | (n(4) << 16) | (n(2) << 8) | n(0)) >>> 0;
}

export function migrateProjectJson(
  json: Record<string, unknown>,
  from: number,
  to = PROJECT_SCHEMA_VERSION,
  migrations: Record<number, Migration> = MIGRATIONS,
): Record<string, unknown> {
  let out = json;
  for (let v = from; v < to; v++) {
    const m = migrations[v];
    if (!m) throw new FileError('corrupt', `no migration from schema ${v}`);
    out = { ...m(out), schemaVersion: v + 1 };
  }
  return out;
}

export async function encodeProject(
  s: ProjectSnapshot,
  onProgress?: Progress,
): Promise<Uint8Array> {
  let offset = 0;
  const blobs: Uint8Array[] = [];
  const add = (b: Uint8Array): BlobRef => {
    blobs.push(b);
    const ref = { offset, length: b.byteLength };
    offset += b.byteLength;
    return ref;
  };
  // Identical images (e.g. duplicated frames) are stored once: later cels reuse the blob.
  const byHash = new Map<number, { bytes: Uint8Array; ref: BlobRef }[]>();
  const addImage = (b: Uint8Array): BlobRef => {
    const h = hashBytes(b);
    const list = byHash.get(h) ?? [];
    for (const e of list) if (sameBytes(e.bytes, b)) return e.ref;
    const ref = add(b);
    list.push({ bytes: b, ref });
    byHash.set(h, list);
    return ref;
  };
  const indexed = s.colorMode === 'indexed';
  const json: ProjectJsonV4 = {
    schemaVersion: 6,
    app: 'pixelpad',
    document: { id: s.id, name: s.name },
    sprite: {
      width: s.width,
      height: s.height,
      colorMode: s.colorMode,
      palettes: s.palettes.map((p) => ({
        name: p.name,
        colors: p.colors.map(colorToHex8),
        meta: { ...p.meta },
      })),
      activePalette: s.activePalette,
      paletteLock: s.paletteLock,
      layers: s.layers.map((l) => ({
        name: l.name,
        type: l.type,
        visible: l.visible,
        locked: l.locked,
        opacity: l.opacity,
        blendMode: l.blendMode,
        parent: l.parent,
        collapsed: l.collapsed,
        ...(l.reference
          ? {
              reference: {
                x: l.reference.x,
                y: l.reference.y,
                scale: l.reference.scale,
                smooth: l.reference.smooth,
                width: l.reference.width,
                height: l.reference.height,
                ...add(bytesOfPixels(l.reference.pixels)),
              },
            }
          : {}),
      })),
      frames: s.frames.map((f) => ({ duration: f.duration })),
      cels: s.cels.map((c) => ({
        layer: c.layer,
        frame: c.frame,
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        ...(c.link !== undefined
          ? { link: c.link }
          : addImage(indexed ? indicesOf(c) : bytesOfPixels(c.pixels))),
      })),
      tags: s.tags.map((t) => ({
        name: t.name,
        from: t.from,
        to: t.to,
        color: colorToHex6(t.color),
        direction: t.direction,
        repeat: t.repeat,
      })),
      selections: s.selections.map((n) => ({ name: n.name, ...add(n.mask) })),
    },
    onion: { ...s.onion },
    selection: s.selection ? add(s.selection) : null,
    view: { ...s.view },
    active: { layer: s.activeLayer, frame: s.activeFrame },
    fileStatus: { savedAt: s.fileStatus.savedAt, dirtySince: s.fileStatus.dirtySince },
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const lenBytes = new Uint8Array(4);
  new DataView(lenBytes.buffer).setUint32(0, jsonBytes.length, true);
  const rawLength = 4 + jsonBytes.length + offset;
  if (rawLength > MAX_PROJECT_RAW_BYTES) throw new RangeError('project too large to save');
  const z = await zlibCompress(async (push) => {
    await push(lenBytes);
    await push(jsonBytes);
    let done = 4 + jsonBytes.length;
    for (const b of blobs) {
      await push(b.slice());
      done += b.byteLength;
      onProgress?.(done / rawLength);
    }
  });
  const out = new Uint8Array(HEADER + z.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint16(4, PROJECT_SCHEMA_VERSION, true);
  dv.setUint32(8, rawLength, true);
  out.set(z, HEADER);
  return out;
}

const bytesOfPixels = (p: Uint32Array): Uint8Array =>
  new Uint8Array(p.buffer, p.byteOffset, p.byteLength);

const indicesOf = (c: ProjectSnapshot['cels'][number]): Uint8Array => {
  if (!c.indices || c.indices.length !== c.width * c.height) {
    throw new RangeError('indexed cel without indices');
  }
  return c.indices;
};

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const fail = (why: string): never => {
  throw new FileError('corrupt', why);
};

const isFiniteIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Reference layer display scale limits. */
export const MIN_REF_SCALE = 1 / 64;
export const MAX_REF_SCALE = 64;

/** Layer objects (ids = indices) of snapshot layers, for structure checks and rebuilding. */
export function layersFromSnapshot(layers: readonly SnapshotLayer[], ids?: string[]): Layer[] {
  const id = (i: number) => ids?.[i] ?? `L${i}`;
  return layers.map((l, i) => ({
    id: id(i),
    name: l.name,
    type: l.type,
    visible: l.visible,
    locked: l.locked,
    opacity: l.opacity,
    blendMode: l.blendMode,
    parentId: l.parent < 0 ? null : id(l.parent),
    collapsed: l.collapsed,
  }));
}

/** True if `bytes` starts with the project-file magic (used to route dropped/opened files). */
export function isProjectFile(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true) === MAGIC
  );
}

/**
 * Validates the 12-byte header without decompressing anything. `rawLength` is an upper bound of
 * the memory the decoded project needs (inflation stops there), so callers can warn first.
 */
export function readProjectHeader(bytes: Uint8Array): { version: number; rawLength: number } {
  if (bytes.length < HEADER) fail('project too short');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) throw new FileError('unsupported-format', 'not a project');
  const version = dv.getUint16(4, true);
  if (version > PROJECT_SCHEMA_VERSION) throw new FileError('newer-version', `schema ${version}`);
  if (version < 1) fail('bad schema version');
  if (dv.getUint16(6, true) !== 0) fail('bad header');
  const rawLength = dv.getUint32(8, true);
  if (rawLength < 4 || rawLength > MAX_PROJECT_RAW_BYTES) fail('bad raw length');
  return { version, rawLength };
}

/** Parses and validates a project file (treated as hostile input). */
export async function decodeProject(
  bytes: Uint8Array,
  onProgress?: Progress,
): Promise<ProjectSnapshot> {
  const { version, rawLength } = readProjectHeader(bytes);
  const raw = await zlibInflateCapped([bytes.subarray(HEADER)], rawLength, onProgress);
  const rdv = new DataView(raw.buffer);
  const jsonLength = rdv.getUint32(0, true);
  if (4 + jsonLength > raw.length) fail('JSON length out of range');
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(raw.subarray(4, 4 + jsonLength)),
    );
  } catch {
    fail('bad JSON');
  }
  if (!parsed || typeof parsed !== 'object') fail('bad JSON');
  const j = migrateProjectJson(
    parsed as Record<string, unknown>,
    version,
  ) as unknown as ProjectJsonV4;
  const blobBase = 4 + jsonLength;
  const blob = (ref: BlobRef | undefined, expected: number): Uint8Array => {
    if (!ref || !isInt(ref.offset, 0, rawLength) || ref.length !== expected)
      fail('bad blob reference');
    const start = blobBase + ref!.offset;
    if (start + expected > raw.length) fail('blob out of range');
    return raw.slice(start, start + expected);
  };

  const sp = j.sprite;
  if (!sp || typeof sp !== 'object') fail('bad sprite');
  const overLimits = (why: string): never => {
    throw new FileError('over-limits', why);
  };
  if (isInt(sp.width, 1, 0xffffffff) && isInt(sp.height, 1, 0xffffffff)) {
    if (!isValidSpriteSize(sp.width, sp.height)) overLimits('sprite size');
  } else fail('bad sprite size');
  if (!(COLOR_MODES as readonly unknown[]).includes(sp.colorMode)) {
    throw new FileError('unsupported-format', 'color mode');
  }
  const indexed = sp.colorMode === 'indexed';
  if (!Array.isArray(sp.palettes) || sp.palettes.length < 1 || sp.palettes.length > MAX_PALETTES)
    fail('bad palettes');
  const palettes: SnapshotPalette[] = sp.palettes.map((p) => {
    if (!p || typeof p.name !== 'string' || !Array.isArray(p.colors)) fail('bad palette');
    if (p.colors.length > MAX_PALETTE_COLORS) fail('palette too long');
    const colors = p.colors.map((h) => hex8ToColor(h) ?? fail('bad palette color'));
    const meta = p.meta && typeof p.meta === 'object' ? cleanMeta(p.meta) : {};
    return { name: cleanPaletteName(p.name), colors, meta };
  });
  const activePalette = isInt(sp.activePalette, 0, palettes.length - 1) ? sp.activePalette : 0;
  if (!Array.isArray(sp.layers) || sp.layers.length < 1) fail('bad layers');
  if (sp.layers.length > MAX_LAYERS) overLimits('layers');
  if (!Array.isArray(sp.frames) || sp.frames.length < 1) fail('bad frames');
  if (sp.frames.length > MAX_FRAMES) overLimits('frames');
  if (!Array.isArray(sp.cels) || sp.cels.length > sp.layers.length * sp.frames.length)
    fail('bad cels');
  const layers: SnapshotLayer[] = sp.layers.map((l) => {
    if (
      !l ||
      typeof l.name !== 'string' ||
      typeof l.visible !== 'boolean' ||
      !isInt(l.opacity, 0, 255) ||
      !(LAYER_TYPES as readonly unknown[]).includes(l.type) ||
      !isBlendMode(l.blendMode) ||
      !isInt(l.parent, -1, sp.layers.length - 1)
    ) {
      fail('bad layer');
    }
    const out: SnapshotLayer = {
      name: cleanLayerName(l.name),
      type: l.type,
      visible: l.visible,
      locked: l.locked === true,
      opacity: l.opacity,
      blendMode: l.blendMode,
      parent: l.parent,
      collapsed: l.collapsed === true,
    };
    if (l.type === 'reference') {
      const r = l.reference;
      if (
        !r ||
        !isValidSpriteSize(r.width, r.height) ||
        !isFiniteIn(r.x, -65536, 65536) ||
        !isFiniteIn(r.y, -65536, 65536) ||
        !isFiniteIn(r.scale, MIN_REF_SCALE, MAX_REF_SCALE)
      ) {
        fail('bad reference layer');
      }
      const bytes = blob(r, r!.width * r!.height * 4);
      out.reference = {
        x: r!.x,
        y: r!.y,
        scale: r!.scale,
        smooth: r!.smooth === true,
        width: r!.width,
        height: r!.height,
        pixels: new Uint32Array(bytes.buffer),
      };
    }
    return out;
  });
  if (!layersValid(layersFromSnapshot(layers))) fail('bad layer tree');
  const frames = sp.frames.map((f) => {
    if (!f || !isInt(f.duration, 1, MAX_FRAME_MS)) fail('bad frame');
    return { duration: f.duration };
  });
  const seen = new Set<string>();
  const cels: ProjectSnapshot['cels'] = [];
  sp.cels.forEach((c, index) => {
    if (!c || !isInt(c.layer, 0, layers.length - 1) || !isInt(c.frame, 0, frames.length - 1))
      fail('bad cel');
    if (
      !isValidSpriteSize(c.width, c.height) ||
      !isInt(c.x, -65536, 65536) ||
      !isInt(c.y, -65536, 65536)
    ) {
      fail('bad cel geometry');
    }
    const lt = layers[c.layer]!.type;
    if (lt === 'group' || lt === 'reference') fail('cel on a layer without pixels');
    const key = `${c.layer}:${c.frame}`;
    if (seen.has(key)) fail('duplicate cel');
    seen.add(key);
    const base = {
      layer: c.layer,
      frame: c.frame,
      x: c.x,
      y: c.y,
      width: c.width,
      height: c.height,
    };
    if (c.link !== undefined) {
      // Linked cel: shares an earlier cel's image (that one is never a link itself).
      if (!isInt(c.link, 0, index - 1)) fail('bad cel link');
      const t = cels[c.link]!;
      if (t.link !== undefined || t.width !== c.width || t.height !== c.height)
        fail('bad cel link');
      cels.push({
        ...base,
        pixels: t.pixels,
        ...(t.indices ? { indices: t.indices } : {}),
        link: c.link,
      });
      return;
    }
    if (indexed) {
      const indices = blob(c as BlobRef, c.width * c.height);
      const colors = palettes[activePalette]!.colors;
      const pixels = new Uint32Array(indices.length);
      for (let i = 0; i < indices.length; i++) pixels[i] = colorOfIndex(colors, indices[i]!);
      cels.push({ ...base, pixels, indices });
      return;
    }
    const bytes = blob(c as BlobRef, c.width * c.height * 4);
    cels.push({ ...base, pixels: new Uint32Array(bytes.buffer) });
  });
  if (!Array.isArray(sp.tags) || sp.tags.length > MAX_TAGS) fail('bad tags');
  const tags: SnapshotTag[] = sp.tags.map((t) => {
    if (!t || typeof t.name !== 'string' || !isInt(t.from, 0, frames.length - 1)) fail('bad tag');
    if (!isInt(t.to, t.from, frames.length - 1)) fail('bad tag');
    const color = hex6ToColor(t.color) ?? fail('bad tag color');
    return {
      name: cleanTagName(t.name),
      from: t.from,
      to: t.to,
      color,
      direction: (TAG_DIRECTIONS as readonly unknown[]).includes(t.direction)
        ? t.direction
        : 'forward',
      repeat: isInt(t.repeat, 0, MAX_TAG_REPEAT) ? t.repeat : 0,
    };
  });
  const selection = j.selection ? blob(j.selection, sp.width * sp.height) : null;
  if (!Array.isArray(sp.selections) || sp.selections.length > MAX_NAMED_SELECTIONS) {
    fail('bad named selections');
  }
  const selections = sp.selections.map((n) => {
    if (!n || typeof n.name !== 'string') fail('bad named selection');
    const mask = blob(n, sp.width * sp.height);
    // Masks are 0/1: any other byte value is normalised (never trusted as-is).
    for (let i = 0; i < mask.length; i++) if (mask[i]! > 1) mask[i] = 1;
    return { name: cleanSelectionName(n.name), mask };
  });
  const v = j.view;
  const view =
    v && isInt(v.zoom, 1, 64) && Number.isFinite(v.panX) && Number.isFinite(v.panY)
      ? { zoom: v.zoom, panX: v.panX, panY: v.panY }
      : { zoom: 1, panX: 0, panY: 0 };
  const doc = j.document;
  if (!doc || typeof doc.id !== 'string' || typeof doc.name !== 'string') fail('bad document');
  const fs = j.fileStatus as Partial<FileStatus> | null | undefined;
  const time = (t: unknown): number | null =>
    typeof t === 'number' && Number.isFinite(t) && t >= 0 ? t : null;
  return {
    id: doc.id.slice(0, 64),
    name: doc.name.slice(0, 200),
    width: sp.width,
    height: sp.height,
    colorMode: sp.colorMode,
    palettes,
    activePalette,
    paletteLock: sp.paletteLock === true,
    layers,
    frames,
    cels,
    tags,
    onion: sanitizeOnion(j.onion),
    selection,
    selections,
    view,
    activeLayer: isInt(j.active?.layer, 0, layers.length - 1) ? j.active.layer : 0,
    activeFrame: isInt(j.active?.frame, 0, frames.length - 1) ? j.active.frame : 0,
    fileStatus: {
      savedAt: time(fs && typeof fs === 'object' ? fs.savedAt : null),
      dirtySince: time(fs && typeof fs === 'object' ? fs.dirtySince : null),
    },
  };
}
