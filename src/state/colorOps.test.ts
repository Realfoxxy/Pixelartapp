import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { createPalette, moveEntries, removeEntries } from '../core/palette';
import { rectSelection } from '../core/selection';
import { decodeProject, encodeProject } from '../storage/projectFormat';
import {
  addPalette,
  adjustActiveCel,
  CelPreview,
  convertColorMode,
  editActivePalette,
  remapSprite,
  setActiveColors,
  setPaletteLock,
  switchPalette,
} from './colorOps';
import { DocumentSession } from './documentSession';
import { sessionFromProjectFile, snapshotForFile } from './projectFile';

const RED = packRgba(255, 0, 0, 255);
const GREEN = packRgba(0, 255, 0, 255);
const BLUE = packRgba(0, 0, 255, 255);
const NEAR_RED = packRgba(240, 20, 10, 255);

/** 4x2 sprite: RED GREEN BLUE transparent / NEAR_RED x4, palette [RED, GREEN, BLUE]. */
function doc(): DocumentSession {
  const d = DocumentSession.create('t', 4, 2);
  d.activeCel.image.pixels.set([RED, GREEN, BLUE, 0, NEAR_RED, NEAR_RED, NEAR_RED, NEAR_RED]);
  addPalette(d, createPalette('Mine', [RED, GREEN, BLUE]));
  d.history.clear();
  return d;
}

function paint(d: DocumentSession, i: number, color: number) {
  const img = d.activeCel.image;
  d.recorder.begin(img);
  img.pixels[i] = d.constrainColor(color);
  d.recorder.touch(i % img.width, Math.floor(i / img.width), 1, 1);
  const cmd = d.recorder.finish('paint', d.conform);
  if (cmd) d.pushApplied(cmd);
}

describe('color modes and palettes on a document', () => {
  it('converts to Indexed (transparent entry appended) and back, undoable', async () => {
    const d = doc();
    const orig = d.activeCel.image.pixels.slice();
    expect(await convertColorMode(d, 'indexed', 'none')).toBe(true);
    expect(d.sprite.colorMode).toBe('indexed');
    expect(d.palette.colors).toEqual([RED, GREEN, BLUE, 0]);
    const img = d.activeCel.image;
    expect([...img.indices!]).toEqual([0, 1, 2, 3, 0, 0, 0, 0]);
    expect([...img.pixels]).toEqual([RED, GREEN, BLUE, 0, RED, RED, RED, RED]);
    d.undo();
    expect(d.sprite.colorMode).toBe('rgba');
    expect(d.activeCel.image.pixels).toEqual(orig);
    expect(d.palette.colors).toEqual([RED, GREEN, BLUE]);
  });

  it('Indexed: editing a palette entry recolors every pixel using it; undo restores', async () => {
    const d = doc();
    await convertColorMode(d, 'indexed', 'none');
    const purple = packRgba(128, 0, 128, 255);
    setActiveColors(d, 'Edit color', [purple, GREEN, BLUE, 0]);
    const px = d.activeCel.image.pixels;
    expect([...px]).toEqual([purple, GREEN, BLUE, 0, purple, purple, purple, purple]);
    d.undo();
    expect(d.activeCel.image.pixels[0]).toBe(RED);
  });

  it('Indexed: moving and removing entries keeps the pixels’ colors', async () => {
    const d = doc();
    await convertColorMode(d, 'indexed', 'none');
    const before = d.activeCel.image.pixels.slice();
    editActivePalette(d, 'Move', moveEntries(d.palette.colors, [0], 3));
    expect(d.palette.colors).toEqual([GREEN, BLUE, RED, 0]);
    expect(d.activeCel.image.pixels).toEqual(before);
    expect(d.activeCel.image.indices![0]).toBe(2);
    editActivePalette(d, 'Remove', removeEntries(d.palette.colors, [1])); // BLUE goes
    expect(d.activeCel.image.pixels[2]).not.toBe(BLUE);
    d.undo();
    d.undo();
    expect(d.activeCel.image.pixels).toEqual(before);
    expect(d.activeCel.image.indices![0]).toBe(0);
  });

  it('Indexed: strokes snap to the palette and record indices (undo restores them)', async () => {
    const d = doc();
    await convertColorMode(d, 'indexed', 'none');
    paint(d, 3, packRgba(10, 10, 250, 255));
    expect(d.activeCel.image.pixels[3]).toBe(BLUE);
    expect(d.activeCel.image.indices![3]).toBe(2);
    d.undo();
    expect(d.activeCel.image.indices![3]).toBe(3);
    expect(d.activeCel.image.pixels[3]).toBe(0);
  });

  it('switching palettes in Indexed mode is a palette swap', async () => {
    const d = doc();
    await convertColorMode(d, 'indexed', 'none');
    addPalette(d, createPalette('Swap', [BLUE, RED, GREEN, 0]));
    expect(d.activeCel.image.pixels[0]).toBe(BLUE);
    switchPalette(d, 1);
    expect(d.activeCel.image.pixels[0]).toBe(RED);
  });

  it('palette lock snaps tool colors; grayscale makes them grey', async () => {
    const d = doc();
    expect(d.constrainColor(NEAR_RED)).toBe(NEAR_RED);
    setPaletteLock(d, true);
    expect(d.constrainColor(NEAR_RED)).toBe(RED);
    expect(d.history.canUndo).toBe(false);
    setPaletteLock(d, false);
    await convertColorMode(d, 'grayscale', 'none');
    paint(d, 3, RED);
    expect(d.activeCel.image.pixels[3]).toBe(packRgba(76, 76, 76, 255));
  });

  it('remap and adjustments leave pixels outside the selection untouched', async () => {
    const d = doc();
    d.setSelection(rectSelection(4, 2, { x: 0, y: 1, w: 2, h: 1 }));
    const before = d.activeCel.image.pixels.slice();
    expect(await remapSprite(d, 'floyd')).toBe(true);
    const after = d.activeCel.image.pixels;
    for (const i of [0, 1, 2, 3, 6, 7]) expect(after[i]).toBe(before[i]);
    expect(after[4]).toBe(RED);
    expect(after[5]).toBe(RED);
    d.undo();
    expect(d.activeCel.image.pixels).toEqual(before);

    adjustActiveCel(d, 'Invert', { kind: 'invert' });
    const inv = d.activeCel.image.pixels;
    for (const i of [0, 1, 2, 3, 6, 7]) expect(inv[i]).toBe(before[i]);
    expect(inv[4]).not.toBe(before[4]);
  });

  it('a cancelled preview restores pixels and records nothing', async () => {
    const d = doc();
    const before = d.activeCel.image.pixels.slice();
    const p = new CelPreview(d, 'HSL');
    p.update({ kind: 'hsl', hue: 120, saturation: 0, lightness: 0 });
    expect(d.activeCel.image.pixels).not.toEqual(before);
    p.cancel();
    expect(d.activeCel.image.pixels).toEqual(before);
    expect(d.history.canUndo).toBe(false);
  });

  it('save -> open: Indexed project with two palettes is identical (pixels, indices, palettes)', async () => {
    const d = doc();
    await convertColorMode(d, 'indexed', 'floyd');
    setPaletteLock(d, true);
    const bytes = await encodeProject(snapshotForFile(d, 1));
    const back = sessionFromProjectFile(await decodeProject(bytes));
    expect(back.sprite.colorMode).toBe('indexed');
    expect(back.sprite.paletteLock).toBe(true);
    expect(back.sprite.activePalette).toBe(1);
    expect(back.sprite.palettes.map((p) => [p.name, p.colors])).toEqual(
      d.sprite.palettes.map((p) => [p.name, p.colors]),
    );
    expect(back.activeCel.image.pixels).toEqual(d.activeCel.image.pixels);
    expect(back.activeCel.image.indices).toEqual(d.activeCel.image.indices);
  });
});
