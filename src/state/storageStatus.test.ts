import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { AutosaveStore } from '../storage/autosaveStore';
import { MemoryDir } from '../storage/binaryDir';
import type { ProjectSnapshot } from '../storage/projectFormat';
import { FakeLocks } from '../storage/fakeLocks';
import { useEditor } from './editorStore';
import { flushAutosave, initAutosave, useStorageStatus } from './storageStatus';

class Spy extends AutosaveStore {
  writes = 0;
  reads = 0;
  override async writeDocument(s: ProjectSnapshot) {
    this.writes++;
    await super.writeDocument(s);
  }
  override async readAll() {
    this.reads++;
    return super.readAll();
  }
}

describe('autosave in a second browser tab', () => {
  it('does not restore or save while another tab holds the lock, then takes over', async () => {
    const locks = new FakeLocks();
    await locks.forTab(1).request('pixelpad-autosave', {}, () => undefined); // tab 1 is open
    const store = new Spy(new MemoryDir());
    await initAutosave(store, locks.forTab(2));
    expect(useStorageStatus.getState()).toMatchObject({
      autosave: 'locked',
      showLockedNotice: true,
    });

    // Edit in this (second) tab: nothing may be written while the other tab owns autosave.
    const doc = useEditor.getState().session;
    const img = doc.activeCel.image;
    doc.recorder.begin(img);
    img.pixels[0] = packRgba(1, 2, 3, 4);
    doc.recorder.touch(0, 0, 1, 1);
    doc.pushApplied(doc.recorder.finish('edit')!);
    await flushAutosave();
    expect([store.reads, store.writes]).toEqual([0, 0]);

    // The other tab closes: this tab takes over, restores and saves its own edits.
    locks.closeTab(1);
    await expect.poll(() => useStorageStatus.getState().autosave).toBe('on');
    expect(useStorageStatus.getState().showLockedNotice).toBe(false);
    await flushAutosave();
    expect(store.reads).toBe(1);
    expect(store.writes).toBe(1);
  });
});
