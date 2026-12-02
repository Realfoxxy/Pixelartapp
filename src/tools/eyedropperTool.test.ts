import { describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { DocumentSession } from '../state/documentSession';
import { createEyedropperTool } from './eyedropperTool';

describe('eyedropper tool', () => {
  it('picks exact values while dragging, ignores the outside, records no undo step', () => {
    const s = DocumentSession.create('t', 2, 1);
    const C = packRgba(10, 20, 30, 40);
    s.activeCel.image.pixels[1] = C;
    const picked: number[] = [];
    const tool = createEyedropperTool();
    tool.down(
      {
        session: s,
        color: 0,
        brushSize: 1,
        brushShape: 'square',
        mask: null,
        onPickColor: (c) => picked.push(c),
      },
      0,
      0,
    );
    tool.move(1, 0);
    tool.move(5, 0);
    tool.up();
    expect(picked).toEqual([0, C]);
    expect(s.history.canUndo).toBe(false);
  });
});
