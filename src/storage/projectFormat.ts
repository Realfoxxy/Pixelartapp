import { isValidSpriteSize, MAX_FRAMES, MAX_LAYERS } from '../core/limits';
import { FileError } from '../io/errors';
import { zlibCompress, zlibInflateCapped } from '../io/zlib';

/**
 * PixelPad project file (".pixelpad"; the same bytes are used for autosave). Layout (little-endian):
 *   "PXPD" | u16 schemaVersion | u16 0 | u32 rawLength | zlib(raw)
 *   raw = u32 jsonLength | JSON (UTF-8) | binary blobs (cel pixels, selection mask)
 * The JSON carries `schemaVersion` too. Older versions are upgraded by MIGRATIONS on load;
 * files from a newer app version are refused (never partially read).
 */
export const PROJECT_SCHEMA_VERSION = 2;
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
  colorMode: 'rgba';
  layers: { name: string; visible: boolean; opacity: number }[];
  frames: { duration: number }[];
  cels: {
    layer: number;
    frame: number;
    x: number;
    y: number;
    width: number;
    height: number;
    pixels: Uint32Array;
  }[];
  selection: Uint8Array | null;
  view: { zoom: number; panX: number; panY: number };
  activeLayer: number;
  activeFrame: number;
  /** Project-file status (schema 2+): when last saved to a file, and since when changed after. */
  fileStatus: FileStatus;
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

/** JSON part of schema v2 (v1 = the same without `fileStatus`). */
interface ProjectJsonV2 {
  schemaVersion: 2;
  app: 'pixelpad';
  document: { id: string; name: string };
  sprite: {
    width: number;
    height: number;
    colorMode: 'rgba';
    layers: { name: string; visible: boolean; opacity: number }[];
    frames: { duration: number }[];
    cels: ({
      layer: number;
      frame: number;
      x: number;
      y: number;
      width: number;
      height: number;
    } & BlobRef)[];
  };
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
};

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
  const json: ProjectJsonV2 = {
    schemaVersion: 2,
    app: 'pixelpad',
    document: { id: s.id, name: s.name },
    sprite: {
      width: s.width,
      height: s.height,
      colorMode: s.colorMode,
      layers: s.layers.map((l) => ({ name: l.name, visible: l.visible, opacity: l.opacity })),
      frames: s.frames.map((f) => ({ duration: f.duration })),
      cels: s.cels.map((c) => ({
        layer: c.layer,
        frame: c.frame,
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        ...add(new Uint8Array(c.pixels.buffer, c.pixels.byteOffset, c.pixels.byteLength)),
      })),
    },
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

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const fail = (why: string): never => {
  throw new FileError('corrupt', why);
};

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
  ) as unknown as ProjectJsonV2;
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
  if (sp.colorMode !== 'rgba') throw new FileError('unsupported-format', 'color mode');
  if (!Array.isArray(sp.layers) || sp.layers.length < 1) fail('bad layers');
  if (sp.layers.length > MAX_LAYERS) overLimits('layers');
  if (!Array.isArray(sp.frames) || sp.frames.length < 1) fail('bad frames');
  if (sp.frames.length > MAX_FRAMES) overLimits('frames');
  if (!Array.isArray(sp.cels) || sp.cels.length > sp.layers.length * sp.frames.length)
    fail('bad cels');
  const layers = sp.layers.map((l) => {
    if (
      !l ||
      typeof l.name !== 'string' ||
      typeof l.visible !== 'boolean' ||
      !isInt(l.opacity, 0, 255)
    ) {
      fail('bad layer');
    }
    return { name: l.name.slice(0, 200), visible: l.visible, opacity: l.opacity };
  });
  const frames = sp.frames.map((f) => {
    if (!f || !isInt(f.duration, 1, 65535)) fail('bad frame');
    return { duration: f.duration };
  });
  const seen = new Set<string>();
  const cels = sp.cels.map((c) => {
    if (!c || !isInt(c.layer, 0, layers.length - 1) || !isInt(c.frame, 0, frames.length - 1))
      fail('bad cel');
    if (
      !isValidSpriteSize(c.width, c.height) ||
      !isInt(c.x, -65536, 65536) ||
      !isInt(c.y, -65536, 65536)
    ) {
      fail('bad cel geometry');
    }
    const key = `${c.layer}:${c.frame}`;
    if (seen.has(key)) fail('duplicate cel');
    seen.add(key);
    const bytes = blob(c, c.width * c.height * 4);
    return {
      layer: c.layer,
      frame: c.frame,
      x: c.x,
      y: c.y,
      width: c.width,
      height: c.height,
      pixels: new Uint32Array(bytes.buffer),
    };
  });
  const selection = j.selection ? blob(j.selection, sp.width * sp.height) : null;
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
    colorMode: 'rgba',
    layers,
    frames,
    cels,
    selection,
    view,
    activeLayer: isInt(j.active?.layer, 0, layers.length - 1) ? j.active.layer : 0,
    activeFrame: isInt(j.active?.frame, 0, frames.length - 1) ? j.active.frame : 0,
    fileStatus: {
      savedAt: time(fs && typeof fs === 'object' ? fs.savedAt : null),
      dirtySince: time(fs && typeof fs === 'object' ? fs.dirtySince : null),
    },
  };
}
