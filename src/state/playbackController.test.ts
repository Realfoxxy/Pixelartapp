import { describe, expect, it } from 'vitest';
import { DocumentSession } from './documentSession';
import { PlaybackLoop, type Clock } from './playbackController';
import { addTag, duplicateFrames, setActiveFrame, setDuration } from './timelineOps';

/** Fake clock: time only moves when the test says so; frames run one at a time. */
function fakeClock() {
  let t = 1000;
  let pending: (() => void) | null = null;
  const clock: Clock = {
    now: () => t,
    requestFrame: (cb) => {
      pending = cb;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  };
  /** Advances time by `ms` and runs the next animation frame. */
  const tick = (ms: number) => {
    t += ms;
    const cb = pending;
    pending = null;
    cb?.();
  };
  return { clock, tick, idle: () => pending === null };
}

function walk(n: number): DocumentSession {
  const doc = DocumentSession.create('w', 2, 2);
  for (let i = 1; i < n; i++) duplicateFrames(doc);
  setActiveFrame(doc, 0);
  return doc;
}

describe('playback loop (requestAnimationFrame + performance.now, fake clock)', () => {
  it('shows each frame for exactly its duration, 60 Hz ticks included', () => {
    const doc = walk(3);
    setDuration(doc, 100, { from: 0, to: 2 });
    const { clock, tick } = fakeClock();
    const p = new PlaybackLoop(clock);
    p.start(doc);
    expect(doc.playing).toBe(true);
    const seen: number[] = [];
    for (let i = 0; i < 60; i++) {
      tick(1000 / 60);
      seen.push(doc.activeFrame);
    }
    // 1 s at 300 ms per loop: frames 0,1,2 each ~6 ticks of 16.7 ms, no drift after 3 loops.
    expect(seen.filter((f) => f === 0).length).toBeGreaterThanOrEqual(20);
    expect(seen.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 1]);
    p.stop();
    expect(doc.playing).toBe(false);
  });

  it('plays only the active tag, ping-pong, and stops when not looping after its repeats', () => {
    const doc = walk(6);
    doc.frameSelection = { from: 2, to: 4 };
    const tag = addTag(doc, { name: 'jump', direction: 'pingpong', repeat: 1 })!;
    expect(tag.from).toBe(2);
    doc.frameSelection = null;
    setActiveFrame(doc, 3);
    const { clock, tick, idle } = fakeClock();
    const p = new PlaybackLoop(clock);
    p.loop = false;
    p.start(doc);
    const seen = [doc.activeFrame];
    for (let i = 0; i < 6; i++) {
      tick(100);
      seen.push(doc.activeFrame);
    }
    // One pass (2 3 4 3) from the active frame, then it stops on the pass's last frame.
    expect(seen.slice(0, 4)).toEqual([3, 4, 3, 3]);
    expect(p.playing).toBe(false);
    expect(idle()).toBe(true);
  });

  it('speed scales time; drawing pauses playback', () => {
    const doc = walk(4);
    const { clock, tick } = fakeClock();
    const p = new PlaybackLoop(clock);
    p.speed = 4;
    p.start(doc);
    tick(25); // 100 ms at 4x
    expect(doc.activeFrame).toBe(1);
    doc.recorder.begin(doc.activeCel.image); // a stroke starts
    tick(25);
    expect(p.playing).toBe(false);
    expect(doc.activeFrame).toBe(1);
    doc.recorder.cancel();
  });
});
