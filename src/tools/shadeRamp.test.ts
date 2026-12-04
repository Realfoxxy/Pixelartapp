import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { createPalette } from '../core/palette';
import { addPalette } from '../state/colorOps';
import { DocumentSession } from '../state/documentSession';
import { shadeRampOf } from './stroke';
import { defaultToolOptions } from './toolOptions';

describe('shading ramp from the palette', () => {
  const c = (v: number) => packRgba(v, v, v, 255);
  const doc = DocumentSession.create('t', 2, 2);
  addPalette(doc, createPalette('Greys', [c(0), c(50), c(100), c(150)]));

  it('uses the tool ramp while the toggle is off', () => {
    const o = { ...defaultToolOptions(), shadeRamp: [c(7)] };
    expect(shadeRampOf(doc, o)).toEqual([c(7)]);
  });

  it('takes swatches from..to of the active palette (reversed range = reversed ramp)', () => {
    const o = {
      ...defaultToolOptions(),
      shadeUsePalette: true,
      shadePaletteFrom: 1,
      shadePaletteTo: 3,
    };
    expect(shadeRampOf(doc, o)).toEqual([c(50), c(100), c(150)]);
    expect(shadeRampOf(doc, { ...o, shadePaletteFrom: 9, shadePaletteTo: 2 })).toEqual([
      c(150),
      c(100),
    ]);
  });
});
