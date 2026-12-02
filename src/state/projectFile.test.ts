import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { AutosaveStore } from '../storage/autosaveStore';
import { MemoryDir } from '../storage/binaryDir';
import { decodeProject, encodeProject } from '../storage/projectFormat';
import { Autosave } from './autosave';
import { DocumentManager } from './documentManager';
import { DocumentSession } from './documentSession';
import {
  needsFileReminder,
  projectFileName,
  sessionFromProjectFile,
  snapshotForFile,
} from './projectFile';

/** Semi-transparent and edge-case colors (straight alpha, packed little-endian RGBA). */
const EDGE = [
  0x00000000, 0xffffffff, 0x010000ff, 0x00382210, 0x80326432, 0xfe030201, 0x00ffffff, 0x7f808080,
  0x4000ff00, 0x281e140a, 0xfdfcfbfa, 0xff000000,
];

function edit(doc: DocumentSession, i: number, color: number) {
  const img = doc.activeCel.image;
  doc.recorder.begin(img);
  img.pixels[i] = color;
  doc.recorder.touch(i % img.width, Math.floor(i / img.width), 1, 1);
  doc.pushApplied(doc.recorder.finish('edit')!);
}

const DAY = 24 * 60 * 60 * 1000;

describe('.pixelpad project file', () => {
  it('save -> open round trip is pixel-identical and keeps name, size, view and selection', async () => {
    const doc = DocumentSession.create('Knight / şövalye', 4, 3);
    doc.activeCel.image.pixels.set(EDGE);
    doc.markChanged();
    doc.setSelection(rectSelection(4, 3, { x: 1, y: 0, w: 2, h: 2 }));
    Object.assign(doc.view, { zoom: 17, panX: -12, panY: 33.5 });

    const bytes = await encodeProject(snapshotForFile(doc, 1000));
    const opened = sessionFromProjectFile(await decodeProject(bytes));

    expect(Array.from(opened.activeCel.image.pixels)).toEqual(EDGE);
    expect(opened.name).toBe('Knight / şövalye');
    expect([opened.sprite.width, opened.sprite.height]).toEqual([4, 3]);
    expect({ ...opened.view }).toEqual({ zoom: 17, panX: -12, panY: 33.5, initialized: true });
    expect(Array.from(opened.selection.mask!)).toEqual(Array.from(doc.selection.mask!));
    // A new tab: new id (no clash with the open original or its autosave), matches its file.
    expect(opened.id).not.toBe(doc.id);
    expect(opened.unsavedToFile).toBe(false);
    expect(opened.fileSavedAt).toBe(1000);
    expect(opened.persistVersion).toBeGreaterThan(0); // autosaved, survives a reload
  });

  it('file names are the sanitized document name + .pixelpad', () => {
    expect(projectFileName('Hero')).toBe('Hero.pixelpad');
    expect(projectFileName('../a/b:c')).toBe('_a_b_c.pixelpad');
    expect(projectFileName('x.pixelpad')).toBe('x.pixelpad');
    expect(projectFileName('  ')).toBe('sprite.pixelpad');
  });

  it('tracks changes not saved to a file; only a confirmed save of that content clears them', () => {
    const doc = DocumentSession.create('a', 2, 2);
    expect(doc.unsavedToFile).toBe(false);
    edit(doc, 0, 0xff0000ff);
    expect(doc.unsavedToFile).toBe(true);
    const first = doc.dirtySince!;

    const version = doc.contentVersion;
    edit(doc, 1, 0xff00ff00); // changed while the file was being written
    doc.markSavedToFile(version, 50);
    expect(doc.fileSavedAt).toBe(50);
    expect(doc.dirtySince).toBe(first); // still unsaved, and since the first change

    doc.markSavedToFile(doc.contentVersion, 60);
    expect(doc.unsavedToFile).toBe(false);
    doc.undo(); // undo is a change too
    expect(doc.unsavedToFile).toBe(true);
  });

  it('reminds only after 3 days of unsaved-to-file changes', () => {
    const doc = DocumentSession.create('a', 2, 2);
    expect(needsFileReminder(doc, 10 * DAY)).toBe(false);
    edit(doc, 0, 0xff0000ff);
    const t0 = doc.dirtySince!;
    expect(needsFileReminder(doc, t0 + 3 * DAY - 1)).toBe(false);
    expect(needsFileReminder(doc, t0 + 3 * DAY)).toBe(true);
    doc.markSavedToFile(doc.contentVersion);
    expect(needsFileReminder(doc, t0 + 30 * DAY)).toBe(false);
  });

  it('autosave keeps the file status across reloads; a save to file is autosaved too', async () => {
    const dir = new MemoryDir();
    const a = DocumentSession.create('a', 2, 2);
    const b = DocumentSession.create('b', 2, 2);
    const docs = new DocumentManager([a, b]);
    edit(a, 0, 0xff0000ff);
    edit(b, 0, 0xff0000ff);
    const saver = new Autosave(new AutosaveStore(dir), docs);
    await saver.flush();
    b.markSavedToFile(b.contentVersion, 1234);
    await saver.flush(); // file status alone must be written

    const fresh = new DocumentManager(DocumentSession.create('blank', 2, 2));
    await new Autosave(new AutosaveStore(dir), fresh).restore();
    const [ra, rb] = fresh.documents;
    expect(ra!.dirtySince).toBe(a.dirtySince);
    expect(ra!.fileSavedAt).toBeNull();
    expect(rb!.unsavedToFile).toBe(false);
    expect(rb!.fileSavedAt).toBe(1234);
  });
});
