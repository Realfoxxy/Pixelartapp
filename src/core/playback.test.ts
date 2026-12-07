import { describe, expect, it } from 'vitest';
import {
  onionFrames,
  passFrames,
  Player,
  playRange,
  sanitizeOnion,
  defaultOnionSkin,
  type PlayRange,
} from './playback';
import { createSprite } from './sprite';
import { addTag, insertFrame } from './timeline';

const range = (direction: PlayRange['direction'], repeat = 0): PlayRange => ({
  from: 1,
  to: 4,
  direction,
  repeat,
});

describe('playback order', () => {
  it('forward, reverse, ping-pong (end frames once), ping-pong reverse', () => {
    expect(passFrames(range('forward'))).toEqual([1, 2, 3, 4]);
    expect(passFrames(range('reverse'))).toEqual([4, 3, 2, 1]);
    expect(passFrames(range('pingpong'))).toEqual([1, 2, 3, 4, 3, 2]);
    expect(passFrames(range('pingpongReverse'))).toEqual([4, 3, 2, 1, 2, 3]);
    expect(passFrames({ from: 2, to: 2, direction: 'pingpong', repeat: 0 })).toEqual([2]);
  });
});

/** Fake clock: feeds the player fixed time steps (no wall-clock time). */
function run(p: Player, steps: number[], loop = true, speed = 1) {
  return steps.map((ms) => p.advance(ms, speed, loop).frame);
}

describe('Player (fake clock)', () => {
  const durations = [100, 200, 50, 100, 100];
  const dur = (f: number) => durations[f]!;

  it('each frame lasts exactly its own duration; time accumulates (no drift)', () => {
    const p = new Player({ from: 0, to: 4, direction: 'forward', repeat: 0 }, 0, dur);
    expect(run(p, [99, 1])).toEqual([0, 1]); // frame 0 ends at exactly 100 ms
    expect(run(p, [199, 1])).toEqual([1, 2]);
    // 16.7 ms rAF ticks: fractions carry over, so after 3 ticks (50.1 ms) frame 2 has ended.
    expect(run(p, [16.7, 16.7, 16.7])).toEqual([2, 2, 3]);
    // Over many cycles the total time matches the sum of durations exactly.
    const q = new Player({ from: 0, to: 4, direction: 'forward', repeat: 0 }, 0, dur);
    let shown = 0;
    for (let i = 0; i < 5500; i++) {
      // 10 cycles of 550 ms in 1 ms ticks: back on frame 0 at the start of each cycle.
      if (q.advance(1, 1, true).frame === 0) shown++;
    }
    expect(shown).toBe(10 * 100);
  });

  it('a big jump crosses several frames at once', () => {
    const p = new Player({ from: 0, to: 4, direction: 'forward', repeat: 0 }, 0, dur);
    expect(p.advance(355, 1, true).frame).toBe(3); // 100 + 200 + 50 = 350 → frame 3
  });

  it('speed 0.25x–4x scales time', () => {
    const p = new Player({ from: 0, to: 4, direction: 'forward', repeat: 0 }, 0, dur);
    expect(p.advance(25, 4, true).frame).toBe(1); // 25 ms at 4x = 100 ms
    const q = new Player({ from: 0, to: 4, direction: 'forward', repeat: 0 }, 0, dur);
    expect(q.advance(399, 0.25, true).frame).toBe(0);
    expect(q.advance(1, 0.25, true).frame).toBe(1);
  });

  it('ping-pong tag, repeat 2, no loop: stops after two passes', () => {
    const d = () => 10;
    const p = new Player(range('pingpong', 2), 1, d);
    const seq = run(p, Array(11).fill(10), false);
    expect(seq).toEqual([2, 3, 4, 3, 2, 1, 2, 3, 4, 3, 2]);
    expect(p.advance(10, 1, false)).toEqual({ frame: 2, done: true });
  });

  it('loop repeats forever and starts from the current frame when inside the range', () => {
    const p = new Player(range('forward'), 3, () => 10);
    expect(run(p, Array(5).fill(10))).toEqual([4, 1, 2, 3, 4]);
  });
});

describe('play range and onion skin', () => {
  it('plays the active tag, else all frames', () => {
    const sp = createSprite(2, 2);
    for (let i = 0; i < 5; i++) insertFrame(sp, 1);
    expect(playRange(sp, null)).toEqual({ from: 0, to: 5, direction: 'forward', repeat: 0 });
    const t = addTag(sp, { name: 'walk', from: 1, to: 3, direction: 'pingpong', repeat: 3 })!;
    expect(playRange(sp, t)).toEqual({ from: 1, to: 3, direction: 'pingpong', repeat: 3 });
  });

  it('onion frames: N before/after, opacity falloff, limited to the tag', () => {
    const sp = createSprite(2, 2);
    for (let i = 0; i < 9; i++) insertFrame(sp, 1);
    const o = {
      ...defaultOnionSkin(),
      enabled: true,
      before: 2,
      after: 1,
      opacity: 100,
      falloff: 0.5,
    };
    expect(onionFrames(sp, 5, o, null)).toEqual([
      { frame: 3, distance: -2, opacity: 50 },
      { frame: 4, distance: -1, opacity: 100 },
      { frame: 6, distance: 1, opacity: 100 },
    ]);
    const tag = addTag(sp, { name: 't', from: 4, to: 5 })!;
    expect(onionFrames(sp, 5, { ...o, limitToTag: true }, tag).map((f) => f.frame)).toEqual([4]);
    expect(onionFrames(sp, 5, { ...o, enabled: false }, null)).toEqual([]);
    expect(onionFrames(sp, 0, o, null).map((f) => f.frame)).toEqual([1]);
  });

  it('untrusted onion settings are validated', () => {
    expect(sanitizeOnion({ before: 99, opacity: -5, falloff: 7, tint: 'yes' })).toMatchObject({
      before: 8,
      opacity: 0,
      falloff: 1,
      tint: true,
    });
    expect(sanitizeOnion(null)).toEqual(defaultOnionSkin());
  });
});
