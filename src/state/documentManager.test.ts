import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { DocumentManager } from './documentManager';
import { DocumentSession } from './documentSession';

const make = (name: string) => DocumentSession.create(name, 8, 8);

describe('DocumentManager', () => {
  it('opens tabs after the active one and activates them', () => {
    const a = make('a');
    const m = new DocumentManager(a);
    const b = make('b');
    const c = make('c');
    m.open(b);
    m.activate(a.id);
    m.open(c);
    expect(m.documents.map((d) => d.name)).toEqual(['a', 'c', 'b']);
    expect(m.active).toBe(c);
  });

  it('keeps undo history, selection and view separate per document', () => {
    const a = make('a');
    const b = make('b');
    const m = new DocumentManager([a, b]);
    a.setSelection(rectSelection(8, 8, { x: 0, y: 0, w: 2, h: 2 }));
    a.view.zoom = 12;
    m.activate(b.id);
    expect(m.active.history.canUndo).toBe(false);
    expect(m.active.selection.mask).toBeNull();
    expect(m.active.view.zoom).toBe(1);
    m.active.undo();
    expect(a.selection.mask).not.toBeNull();
    expect(a.id).not.toBe(b.id);
  });

  it('closing moves the active index sensibly and never leaves zero documents', () => {
    const [a, b, c] = [make('a'), make('b'), make('c')];
    const m = new DocumentManager([a, b, c]);
    m.activate(c.id);
    m.close(a.id, () => make('new'));
    expect(m.active).toBe(c);
    m.close(c.id, () => make('new'));
    expect(m.active).toBe(b);
    m.close(b.id, () => make('fresh'));
    expect(m.documents).toHaveLength(1);
    expect(m.active.name).toBe('fresh');
    expect(m.close('nope', () => make('x'))).toBeUndefined();
  });

  it('activateRelative moves to the previous/next tab and wraps around', () => {
    const [a, b, c] = [make('a'), make('b'), make('c')];
    const m = new DocumentManager([a, b, c]);
    m.activateRelative(1);
    expect(m.active).toBe(b);
    m.activateRelative(-1);
    m.activateRelative(-1);
    expect(m.active).toBe(c);
    m.activateRelative(1);
    expect(m.active).toBe(a);
  });
});
