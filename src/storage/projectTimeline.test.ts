import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { getCel } from '../core/sprite';
import { addLayer } from '../state/layerOps';
import { DocumentSession } from '../state/documentSession';
import { sessionFromSnapshot, snapshotFromSession } from '../state/projectSnapshot';
import {
  addTag,
  clearCels,
  duplicateFrames,
  setActiveFrame,
  setDuration,
  updateTag,
} from '../state/timelineOps';
import { convertColorMode } from '../state/colorOps';
import { FileError } from '../io/errors';
import { PROJECT_V5_BASE64, TIMELINE_FIXTURE } from './projectFixture';
import { decodeProject, encodeProject, readProjectHeader } from './projectFormat';

/**
 * A multi-layer animation: layer 1 has frames 0–2 linked plus an unlinked frame 3, layer 2 has
 * an empty cel on frame 2, two tags, non-default durations and onion settings.
 */
async function animation(indexed: boolean): Promise<DocumentSession> {
  const doc = DocumentSession.create('Walk', 4, 3);
  const a = doc.activeCel.image.pixels;
  a[0] = packRgba(255, 0, 0, 255);
  a[5] = packRgba(0, 0, 255, 128);
  duplicateFrames(doc, true); // frame 1 linked to 0
  duplicateFrames(doc, true); // frame 2 linked too
  duplicateFrames(doc); // frame 3: independent copy
  getCel(doc.sprite, doc.activeLayerId, 3)!.image.pixels[1] = packRgba(0, 255, 0, 255);
  addLayer(doc);
  for (let f = 0; f < 4; f++) {
    const c = getCel(doc.sprite, doc.activeLayerId, f);
    if (c) c.image.pixels[2] = packRgba(10 * f, 20, 30, 255);
  }
  setActiveFrame(doc, 2);
  clearCels(doc); // empty cel: not stored
  setDuration(doc, 80, { from: 0, to: 1 });
  setDuration(doc, 300, { from: 3, to: 3 });
  doc.frameSelection = { from: 0, to: 3 };
  const walk = addTag(doc, { name: 'walk' })!;
  updateTag(doc, walk.id, { ...walk, direction: 'pingpong', repeat: 3 });
  doc.frameSelection = { from: 2, to: 3 };
  addTag(doc, { name: 'jump ü', color: packRgba(1, 2, 3, 255) });
  doc.frameSelection = null;
  doc.onion = { ...doc.onion, enabled: true, before: 2, after: 3, tint: false, limitToTag: true };
  if (indexed) expect(await convertColorMode(doc, 'indexed', 'none')).toBe(true);
  return doc;
}

/** Comparable form of a document (images by value, links as identity groups). */
function plain(doc: DocumentSession) {
  const sp = doc.sprite;
  const ids = new Map<object, number>();
  const cels = [...sp.cels.values()]
    .map((c) => {
      if (!ids.has(c.image)) ids.set(c.image, ids.size);
      return {
        layer: sp.layers.findIndex((l) => l.id === c.layerId),
        frame: c.frame,
        image: ids.get(c.image),
        pixels: Array.from(c.image.pixels),
        indices: c.image.indices ? Array.from(c.image.indices) : null,
      };
    })
    .sort((x, y) => x.layer - y.layer || x.frame - y.frame);
  return {
    colorMode: sp.colorMode,
    frames: sp.frames,
    cels,
    tags: sp.tags.map((t) => ({ ...t, id: undefined })),
    onion: doc.onion,
    active: [sp.layers.findIndex((l) => l.id === doc.activeLayerId), doc.activeFrame],
  };
}

describe('project file schema 5: frames, linked and empty cels, tags, onion skin', () => {
  for (const indexed of [false, true]) {
    it(`saves -> opens identical (${indexed ? 'Indexed' : 'RGBA'})`, async () => {
      const doc = await animation(indexed);
      const back = sessionFromSnapshot(
        await decodeProject(await encodeProject(snapshotFromSession(doc))),
      );
      expect(plain(back)).toEqual(plain(doc));
      // Links survive as shared images; the empty cel stays empty.
      const l0 = back.sprite.layers[0]!.id;
      const l1 = back.sprite.layers[1]!.id;
      expect(getCel(back.sprite, l0, 2)!.image).toBe(getCel(back.sprite, l0, 0)!.image);
      expect(getCel(back.sprite, l0, 3)!.image).not.toBe(getCel(back.sprite, l0, 0)!.image);
      expect(getCel(back.sprite, l1, 2)).toBeUndefined();
      expect(back.sprite.tags.map((t) => t.name)).toEqual(['walk', 'jump ü']);
    });
  }

  it('identical images are stored once (duplicated frames cost almost nothing on disk)', async () => {
    const doc = DocumentSession.create('d', 64, 64);
    doc.activeCel.image.pixels.forEach((_, i, p) => (p[i] = (i * 2654435761) >>> 0));
    const one = readProjectHeader(await encodeProject(snapshotFromSession(doc))).rawLength;
    for (let i = 0; i < 9; i++) duplicateFrames(doc); // 9 independent copies
    expect(getCel(doc.sprite, doc.activeLayerId, 1)!.image).not.toBe(
      doc.sprite.cels.values().next().value!.image,
    );
    const ten = readProjectHeader(await encodeProject(snapshotFromSession(doc))).rawLength;
    expect(ten - one).toBeLessThan(64 * 64 * 4);
    // ...and still open as independent cels.
    const back = sessionFromSnapshot(
      await decodeProject(await encodeProject(snapshotFromSession(doc))),
    );
    const id = back.activeLayerId;
    expect(getCel(back.sprite, id, 1)!.image).not.toBe(getCel(back.sprite, id, 2)!.image);
    expect(Array.from(getCel(back.sprite, id, 9)!.image.pixels)).toEqual(
      Array.from(doc.activeCel.image.pixels),
    );
  });

  it('rejects hostile links and tags', async () => {
    const code = (b: Promise<unknown>) =>
      b.then(
        () => 'ok',
        (e: FileError) => e.code,
      );
    const doc = await animation(false);
    const snap = snapshotFromSession(doc);
    const linked = snap.cels.findIndex((c) => c.link !== undefined);
    expect(linked).toBeGreaterThan(0);
    for (const bad of [linked, linked + 5, -1, 0.5]) {
      const s = snapshotFromSession(doc);
      s.cels[linked]!.link = bad;
      expect(await code(encodeProject(s).then(decodeProject))).toBe('corrupt');
    }
    for (const tag of [
      { from: 0, to: 99 },
      { from: 3, to: 1 },
      { from: -1, to: 0 },
    ]) {
      const s = snapshotFromSession(doc);
      Object.assign(s.tags[0]!, tag);
      expect(await code(encodeProject(s).then(decodeProject))).toBe('corrupt');
    }
    // Tag names are cleaned user text; unknown directions fall back to forward.
    const s = snapshotFromSession(doc);
    s.tags[0]!.name = '\u0000<img src=x>‮' + 'x'.repeat(300);
    s.tags[0]!.direction = 'evil' as never;
    const back = await decodeProject(await encodeProject(s));
    expect(back.tags[0]!.name.startsWith('<img src=x>')).toBe(true);
    expect(back.tags[0]!.name.length).toBeLessThanOrEqual(64);
    expect(back.tags[0]!.direction).toBe('forward');
  });

  it('opens the frozen schema-5 file (0.6.0): links, empty cel, tags, onion', async () => {
    const bytes = Uint8Array.from(atob(PROJECT_V5_BASE64), (c) => c.charCodeAt(0));
    const snap = await decodeProject(bytes);
    const want = TIMELINE_FIXTURE();
    expect(snap.tags).toEqual(want.tags);
    expect(snap.onion).toEqual(want.onion);
    expect(snap.frames).toEqual(want.frames);
    expect(snap.cels.map((c) => [c.layer, c.frame, c.link, Array.from(c.pixels)])).toEqual(
      want.cels.map((c) => [c.layer, c.frame, c.link, Array.from(c.pixels)]),
    );
    const doc = sessionFromSnapshot(snap);
    const l0 = doc.sprite.layers[0]!.id;
    expect(getCel(doc.sprite, l0, 2)!.image).toBe(getCel(doc.sprite, l0, 0)!.image);
    expect(getCel(doc.sprite, doc.sprite.layers[1]!.id, 1)).toBeUndefined();
    expect(doc.activeFrame).toBe(2);
  });
});

describe('worker transfer of a snapshot with linked cels', () => {
  it('lists every buffer once (a duplicate makes postMessage throw)', async () => {
    const { snapshotTransfer } = await import('./workerProjectStorage');
    const doc = DocumentSession.create('t', 2, 2);
    duplicateFrames(doc, true);
    duplicateFrames(doc, true);
    const snap = snapshotFromSession(doc);
    expect(snap.cels).toHaveLength(3);
    const buffers = snapshotTransfer(snap);
    expect(buffers).toHaveLength(1);
    // structuredClone with the transfer list is what postMessage does.
    const copy = structuredClone(snap, { transfer: buffers });
    expect(copy.cels[2]!.pixels).toBe(copy.cels[0]!.pixels);
  });
});
