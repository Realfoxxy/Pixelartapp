import { describe, expect, it } from 'vitest';
import { rectSelection } from '../core/selection';
import { fromAscii, toAscii } from '../test/ascii';
import { paintOps } from '../workers/paintOps';
import { DocumentSession } from './documentSession';
import { cancelFloating, liftSelection, startTransform, WORKER_TRANSFORM_AREA } from './floating';
import { patchAffine } from './transformOps';

describe('large transforms render off the UI thread', () => {
  it('Apply of a big transform uses the worker renderer; same pixels as on this thread', async () => {
    const n = 300; // 300 x 300 > WORKER_TRANSFORM_AREA
    expect(n * n).toBeGreaterThan(WORKER_TRANSFORM_AREA);
    const run = async (offThread: boolean) => {
      const d = DocumentSession.create('t', n, n);
      const px = d.activeCel.image.pixels;
      for (let i = 0; i < px.length; i++) px[i] = i % 7 === 0 ? 0xff0000ff : 0xff00ff00;
      d.setSelection(rectSelection(n, n, { x: 0, y: 0, w: n, h: n }));
      const jobs: number[] = [];
      const busy: boolean[] = [];
      let done!: () => void;
      const finished = new Promise<void>((r) => (done = r));
      const fl = startTransform(
        d,
        {
          scope: 'cel',
          label: 'T',
          holeColor: 0,
          algo: 'rotsprite',
          cleanup: false,
          ...(offThread
            ? {
                renderOffThread: async (js) => {
                  jobs.push(js.length);
                  return js.map((j) => paintOps.renderFloat(j));
                },
                busy: (on: boolean) => busy.push(on),
              }
            : {}),
        },
        () => done(),
      )!;
      patchAffine(fl, { angle: 90 });
      d.pendingEdit!.commit();
      await finished;
      return {
        pixels: Array.from(d.activeCel.image.pixels),
        jobs,
        busy,
        undo: d.history.undoCount,
      };
    };
    const a = await run(true);
    const b = await run(false);
    expect(a.jobs).toEqual([1]);
    expect(a.busy).toEqual([true, false]);
    expect(a.pixels).toEqual(b.pixels);
    expect(a.undo).toBe(b.undo);
  });

  it('cancel never runs the worker', () => {
    const d = DocumentSession.create('t', 2, 1);
    d.activeCel.image.pixels.set(fromAscii(['r.']).pixels);
    d.setSelection(rectSelection(2, 1, { x: 0, y: 0, w: 1, h: 1 }));
    const fl = liftSelection(d, { scope: 'cel', label: 'T', holeColor: 0 })!;
    d.setFloating(fl);
    cancelFloating(d);
    expect(toAscii(d.activeCel.image)).toEqual(['r.']);
  });
});
