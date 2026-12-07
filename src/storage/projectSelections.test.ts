import { describe, expect, it } from 'vitest';
import { FileError } from '../io/errors';
import { rectSelection } from '../core/selection';
import { DocumentSession } from '../state/documentSession';
import { sessionFromSnapshot, snapshotFromSession } from '../state/projectSnapshot';
import { saveNamedSelection } from '../state/selectionActions';
import { convertColorMode } from '../state/colorOps';
import { PROJECT_V5_BASE64, PROJECT_V6_BASE64, SELECTIONS_FIXTURE } from './projectFixture';
import { decodeProject, encodeProject, MIGRATIONS } from './projectFormat';

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

describe('project schema 6: named selections', () => {
  it('round-trips named selections (RGBA and Indexed) through a session', async () => {
    for (const mode of ['rgba', 'indexed'] as const) {
      const d = DocumentSession.create('t', 4, 3);
      if (mode === 'indexed') expect(await convertColorMode(d, 'indexed', 'none')).toBe(true);
      d.setSelection(rectSelection(4, 3, { x: 1, y: 0, w: 2, h: 2 }));
      expect(saveNamedSelection(d, 'character face')).toBe(true);
      d.setSelection(rectSelection(4, 3, { x: 0, y: 2, w: 4, h: 1 }));
      expect(saveNamedSelection(d, '  gölge\u0007 ')).toBe(true);
      const snap = await decodeProject(await encodeProject(snapshotFromSession(d)));
      expect(snap.selections.map((n) => n.name)).toEqual(['character face', 'gölge']);
      const back = sessionFromSnapshot(snap);
      expect(Array.from(back.sprite.selections[0]!.mask)).toEqual(
        Array.from(d.sprite.selections[0]!.mask),
      );
      expect(back.sprite.selections[1]!.mask.length).toBe(12);
    }
  });

  it('opens the frozen schema-6 file (0.7.0)', async () => {
    const snap = await decodeProject(b64(PROJECT_V6_BASE64));
    const want = SELECTIONS_FIXTURE();
    expect(snap.selections.map((n) => [n.name, Array.from(n.mask)])).toEqual(
      want.selections.map((n) => [n.name, Array.from(n.mask)]),
    );
    expect(Array.from(snap.selection!)).toEqual(Array.from(want.selection!));
    expect(snap.tags).toEqual(want.tags);
  });

  it('older files (0.6.x schema 5) open with no named selections (5 -> 6)', async () => {
    const snap = await decodeProject(b64(PROJECT_V5_BASE64));
    expect(snap.selections).toEqual([]);
    expect(MIGRATIONS[5]!({ sprite: { width: 1 } })).toEqual({
      sprite: { width: 1, selections: [] },
    });
  });

  it('rejects hostile named selections; normalises mask bytes', async () => {
    const good = SELECTIONS_FIXTURE();
    good.selections[0]!.mask[0] = 7;
    const snap = await decodeProject(await encodeProject(good));
    expect(snap.selections[0]!.mask[0]).toBe(1);
    const tooMany = SELECTIONS_FIXTURE();
    tooMany.selections = Array.from({ length: 65 }, () => ({
      name: 'x',
      mask: new Uint8Array(6),
    }));
    await expect(decodeProject(await encodeProject(tooMany))).rejects.toBeInstanceOf(FileError);
    const wrongSize = SELECTIONS_FIXTURE();
    wrongSize.selections[0] = { name: 'x', mask: new Uint8Array(5) };
    await expect(decodeProject(await encodeProject(wrongSize))).rejects.toBeInstanceOf(FileError);
  });
});
