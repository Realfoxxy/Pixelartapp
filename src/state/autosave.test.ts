import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { rectSelection } from '../core/selection';
import { AutosaveStore } from '../storage/autosaveStore';
import { MemoryDir } from '../storage/binaryDir';
import type { ProjectSnapshot } from '../storage/projectFormat';
import { Autosave } from './autosave';
import { DocumentManager } from './documentManager';
import { DocumentSession } from './documentSession';

const RED = packRgba(255, 0, 0, 128);

function edit(doc: DocumentSession, i: number, color = RED) {
  const img = doc.activeCel.image;
  doc.recorder.begin(img);
  img.pixels[i] = color;
  doc.recorder.touch(i % img.width, Math.floor(i / img.width), 1, 1);
  doc.pushApplied(doc.recorder.finish('edit')!);
}

describe('Autosave', () => {
  it('saves changed documents and restores them (pixels, selection, view, order, active tab)', async () => {
    const dir = new MemoryDir();
    const a = DocumentSession.create('Alpha', 4, 4);
    const b = DocumentSession.create('Beta', 2, 2);
    const docs = new DocumentManager([a, b]);
    edit(a, 5);
    edit(b, 0, 0x01020300); // RGB under alpha 0 survives
    a.setSelection(rectSelection(4, 4, { x: 1, y: 1, w: 2, h: 2 }));
    a.view.zoom = 9;
    docs.activate(a.id);
    const saver = new Autosave(new AutosaveStore(dir), docs);
    await saver.flush();

    const fresh = new DocumentManager(DocumentSession.create('blank', 32, 32));
    const loader = new Autosave(new AutosaveStore(dir), fresh);
    expect(await loader.restore()).toEqual({ restored: 2, failed: 0 });
    expect(fresh.documents.map((d) => d.name)).toEqual(['Alpha', 'Beta']);
    expect(fresh.active.name).toBe('Alpha');
    expect(fresh.active.id).toBe(a.id);
    expect([...fresh.active.activeCel.image.pixels]).toEqual([...a.activeCel.image.pixels]);
    expect(fresh.documents[1]!.activeCel.image.pixels[0]).toBe(0x01020300);
    expect([...fresh.active.selection.mask!]).toEqual([...a.selection.mask!]);
    expect(fresh.active.view.zoom).toBe(9);
  });

  it('writes only documents that changed, and skips untouched blank ones', async () => {
    const dir = new MemoryDir();
    class Counting extends AutosaveStore {
      writes = 0;
      override async writeDocument(snap: ProjectSnapshot) {
        this.writes++;
        await super.writeDocument(snap);
      }
    }
    const counting = new Counting(dir);
    const writes = () => counting.writes;
    const a = DocumentSession.create('a', 4, 4);
    const blank = DocumentSession.create('blank', 4, 4);
    const docs = new DocumentManager([a, blank]);
    const saver = new Autosave(counting, docs);
    await saver.flush();
    expect(writes()).toBe(0);
    edit(a, 1);
    await saver.flush();
    await saver.flush();
    expect(writes()).toBe(1);
    a.undo();
    await saver.flush();
    expect(writes()).toBe(2);
  });

  it('closing a tab deletes its autosave; restore keeps a blank tab that was edited', async () => {
    const dir = new MemoryDir();
    const a = DocumentSession.create('a', 4, 4);
    const b = DocumentSession.create('b', 4, 4);
    const docs = new DocumentManager([a, b]);
    edit(a, 1);
    edit(b, 1);
    const saver = new Autosave(new AutosaveStore(dir), docs);
    saver.start(1_000_000);
    await saver.flush();
    docs.close(b.id, () => DocumentSession.create('x', 1, 1));
    await saver.flush();
    saver.stop();
    expect(await dir.list('autosave')).toEqual(expect.not.arrayContaining([b.id]));

    const mine = DocumentSession.create('mine', 4, 4);
    edit(mine, 2);
    const fresh = new DocumentManager(mine);
    await new Autosave(new AutosaveStore(dir), fresh).restore();
    expect(fresh.documents.map((d) => d.name)).toEqual(['mine', 'a']);
  });

  it('a failed write keeps the previous autosave loadable', async () => {
    const dir = new MemoryDir();
    const a = DocumentSession.create('a', 4, 4);
    const docs = new DocumentManager(a);
    const errors: unknown[] = [];
    const saver = new Autosave(new AutosaveStore(dir), docs, { onError: (e) => errors.push(e) });
    edit(a, 1);
    await saver.flush();
    edit(a, 2);
    dir.failNextWrite = 'torn';
    await saver.flush();
    expect(errors).toHaveLength(1);
    const fresh = new DocumentManager(DocumentSession.create('blank', 1, 1));
    await new Autosave(new AutosaveStore(dir), fresh).restore();
    const px = fresh.active.activeCel.image.pixels;
    expect([px[1], px[2]]).toEqual([RED, 0]);
  });
});
