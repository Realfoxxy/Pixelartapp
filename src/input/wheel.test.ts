import { describe, expect, it } from 'vitest';
import { STEP_PX, WheelAccumulator, wheelAction, type WheelLike } from './wheel';

const ev = (deltaY: number, mods: Partial<WheelLike> = {}): WheelLike => ({
  deltaX: 0,
  deltaY,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe('wheel input', () => {
  it('plain and Ctrl/Cmd wheel (trackpad pinch) zoom; Alt wheel changes the brush size', () => {
    expect(wheelAction(ev(10))).toBe('zoom');
    expect(wheelAction(ev(10, { ctrlKey: true }))).toBe('zoom');
    expect(wheelAction(ev(10, { metaKey: true }))).toBe('zoom');
    expect(wheelAction(ev(10, { altKey: true }))).toBe('brush');
    expect(wheelAction(ev(10, { altKey: true, ctrlKey: true }))).toBe('brush');
  });

  it('one mouse notch = one step in every delta mode', () => {
    const w = new WheelAccumulator();
    for (let i = 0; i < 3; i++) expect(w.feed(ev(-100))).toBe(1); // Chrome: 100 px per notch
    for (let i = 0; i < 3; i++) expect(w.feed(ev(120))).toBe(-1);
    for (let i = 0; i < 3; i++) expect(w.feed(ev(-3, { deltaMode: 1 }))).toBe(1); // Firefox
    expect(w.feed(ev(1, { deltaMode: 2 }))).toBe(-1); // pages
    expect(w.feed(ev(-STEP_PX))).toBe(1);
  });

  it('20 small fractional pinch deltas add up to whole zoom steps', () => {
    const w = new WheelAccumulator();
    let steps = 0;
    for (let i = 0; i < 20; i++) steps += w.feed(ev(-4.5, { ctrlKey: true })); // 90 px in total
    expect(steps).toBe(Math.floor((20 * 4.5) / STEP_PX)); // 2
    for (let i = 0; i < 20; i++) steps += w.feed(ev(-4.5, { ctrlKey: true })); // remainder kept
    expect(steps).toBe(Math.floor((40 * 4.5) / STEP_PX)); // 4
  });

  it('a change of direction or action starts a fresh sum', () => {
    const w = new WheelAccumulator();
    expect(w.feed(ev(-30))).toBe(0);
    expect(w.feed(ev(30))).toBe(0); // not cancelled out into a zoom-in
    expect(w.feed(ev(15))).toBe(-1);
    expect(w.feed(ev(-30))).toBe(0);
    expect(w.feed(ev(-30, { altKey: true }))).toBe(0); // brush does not inherit the zoom sum
    expect(w.feed(ev(-10, { altKey: true }))).toBe(1);
  });

  it('Alt + horizontal-only wheel still changes the brush size; zero and NaN are ignored', () => {
    const w = new WheelAccumulator();
    expect(w.feed({ ...ev(0, { altKey: true }), deltaX: -100 })).toBe(1);
    expect(w.feed({ ...ev(0), deltaX: -100 })).toBe(0); // horizontal scroll does not zoom
    expect(w.feed(ev(Number.NaN))).toBe(0);
  });
});
