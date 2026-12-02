import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LONG_PRESS_MS,
  PointerController,
  type PointerHost,
  type PointerLike,
} from './pointerController';

let log: string[];
let view: { zoom: number; panX: number; panY: number };
let host: PointerHost;
let pc: PointerController;

beforeEach(() => {
  log = [];
  view = { zoom: 4, panX: 0, panY: 0 };
  host = {
    dpr: 1,
    clientToDevice: (x, y, out) => {
      out.x = x;
      out.y = y;
    },
    getView: () => view,
    setView: (zoom, panX, panY) => {
      view = { zoom, panX, panY };
      log.push(`view ${zoom}`);
    },
    beginStroke: (_x, _y, v) => log.push(`begin ${v}`),
    moveStroke: () => {},
    endStroke: () => log.push('end'),
    cancelStroke: () => log.push('cancel'),
    hover: () => {},
    pick: (x, y) => log.push(`pick ${x},${y}`),
    undo: () => log.push('undo'),
    redo: () => log.push('redo'),
  };
  pc = new PointerController(host);
});

const ev = (
  id: number,
  type: string,
  x: number,
  y: number,
  t: number,
  button = 0,
  buttons = 1,
): PointerLike => ({
  pointerId: id,
  pointerType: type,
  clientX: x,
  clientY: y,
  button,
  buttons,
  timeStamp: t,
});

describe('PointerController', () => {
  it('one finger draws when no pen has been seen', () => {
    pc.down(ev(1, 'touch', 10, 10, 0));
    pc.move(ev(1, 'touch', 50, 10, 50));
    pc.up(ev(1, 'touch', 50, 10, 400));
    expect(log).toEqual(['begin primary', 'end']);
  });

  it('palm rejection: after a pen is seen, touch never draws', () => {
    pc.down(ev(9, 'pen', 0, 0, 0));
    pc.up(ev(9, 'pen', 0, 0, 10));
    log.length = 0;
    pc.down(ev(1, 'touch', 10, 10, 100));
    pc.move(ev(1, 'touch', 60, 10, 150));
    pc.up(ev(1, 'touch', 60, 10, 600));
    expect(log.some((l) => l.startsWith('begin'))).toBe(false);
    expect(log).toContain('view 4'); // it panned instead
  });

  it('a pen landing cancels a touch stroke (palm started drawing first)', () => {
    pc.down(ev(1, 'touch', 10, 10, 0));
    pc.down(ev(9, 'pen', 20, 20, 50));
    expect(log).toEqual(['begin primary', 'cancel', 'begin primary']);
  });

  it('second finger shortly after a stroke started cancels it; quick 2-finger tap = undo', () => {
    pc.down(ev(1, 'touch', 10, 10, 0));
    pc.down(ev(2, 'touch', 80, 10, 60));
    pc.up(ev(1, 'touch', 10, 10, 150));
    pc.up(ev(2, 'touch', 80, 10, 160));
    expect(log).toEqual(['begin primary', 'cancel', 'undo']);
  });

  it('a second finger after the cancel window commits the stroke and does not undo', () => {
    pc.down(ev(1, 'touch', 10, 10, 0));
    pc.move(ev(1, 'touch', 30, 10, 200));
    pc.down(ev(2, 'touch', 80, 10, 500));
    pc.up(ev(1, 'touch', 30, 10, 520));
    pc.up(ev(2, 'touch', 80, 10, 530));
    expect(log).toEqual(['begin primary', 'end']);
  });

  it('3-finger tap = redo', () => {
    pc.down(ev(9, 'pen', 0, 0, 0));
    pc.up(ev(9, 'pen', 0, 0, 1));
    log.length = 0;
    pc.down(ev(1, 'touch', 10, 10, 1000));
    pc.down(ev(2, 'touch', 50, 10, 1020));
    pc.down(ev(3, 'touch', 90, 10, 1040));
    for (const id of [1, 2, 3]) pc.up(ev(id, 'touch', 10 + (id - 1) * 40, 10, 1150));
    expect(log).toEqual(['redo']);
  });

  it('a pinch is never read as undo, and zooms', () => {
    pc.down(ev(1, 'touch', 100, 100, 0));
    pc.down(ev(2, 'touch', 200, 100, 20));
    pc.move(ev(2, 'touch', 300, 100, 80));
    pc.up(ev(1, 'touch', 100, 100, 150));
    pc.up(ev(2, 'touch', 300, 100, 160));
    expect(log).not.toContain('undo');
    expect(view.zoom).toBe(8);
  });

  it('a slow 2-finger touch is not a tap', () => {
    pc.down(ev(1, 'touch', 10, 10, 0));
    pc.down(ev(2, 'touch', 80, 10, 40));
    pc.up(ev(1, 'touch', 10, 10, 700));
    pc.up(ev(2, 'touch', 80, 10, 710));
    expect(log).toEqual(['begin primary', 'cancel']);
  });

  it('mouse: right button draws secondary, middle pans, space+left pans', () => {
    pc.down(ev(1, 'mouse', 0, 0, 0, 2, 2));
    pc.up(ev(1, 'mouse', 0, 0, 10, 2, 0));
    pc.down(ev(1, 'mouse', 0, 0, 20, 1, 4));
    pc.move(ev(1, 'mouse', 5, 7, 30, -1, 4));
    pc.up(ev(1, 'mouse', 5, 7, 40, 1, 0));
    pc.spaceDown = true;
    pc.down(ev(1, 'mouse', 0, 0, 50, 0, 1));
    pc.move(ev(1, 'mouse', 3, 3, 60, -1, 1));
    pc.up(ev(1, 'mouse', 3, 3, 70, 0, 0));
    expect(log.filter((l) => l.startsWith('begin'))).toEqual(['begin secondary']);
    expect(view).toEqual({ zoom: 4, panX: 8, panY: 10 });
  });

  it('pen eraser end erases', () => {
    pc.down(ev(9, 'pen', 0, 0, 0, 5, 32));
    expect(log).toEqual(['begin erase']);
  });
});

describe('long-press eyedropper', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a still finger held 500 ms cancels the stroke and picks, and keeps picking while moving', () => {
    pc.down(ev(1, 'touch', 10, 10, 0));
    pc.move(ev(1, 'touch', 13, 12, 100)); // small jitter is allowed
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(log).toEqual(['begin primary', 'cancel', 'pick 13,12']);
    pc.move(ev(1, 'touch', 40, 40, 700));
    pc.up(ev(1, 'touch', 40, 40, 800));
    expect(log).toEqual(['begin primary', 'cancel', 'pick 13,12', 'pick 40,40']);
  });

  it('moving, lifting or a second finger before 500 ms prevents the pick', () => {
    pc.down(ev(1, 'touch', 10, 10, 0));
    pc.move(ev(1, 'touch', 30, 10, 100));
    vi.advanceTimersByTime(1000);
    pc.up(ev(1, 'touch', 30, 10, 1100));
    pc.down(ev(2, 'touch', 10, 10, 2000));
    pc.up(ev(2, 'touch', 10, 10, 2100));
    vi.advanceTimersByTime(1000);
    pc.down(ev(3, 'touch', 10, 10, 4000));
    pc.down(ev(4, 'touch', 60, 10, 4100));
    vi.advanceTimersByTime(1000);
    expect(log.filter((l) => l.startsWith('pick'))).toEqual([]);
  });

  it('is disabled once a pen has been used (a resting palm must not pick)', () => {
    pc.down(ev(9, 'pen', 0, 0, 0));
    pc.up(ev(9, 'pen', 0, 0, 10));
    pc.down(ev(1, 'touch', 10, 10, 100));
    vi.advanceTimersByTime(1000);
    expect(log.filter((l) => l.startsWith('pick'))).toEqual([]);
  });
});
