import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HOLD_MIN_MOVE_PX,
  LONG_PRESS_MS,
  PointerController,
  type PointerHost,
  type PointerLike,
} from './pointerController';

let log: string[];
let view: { zoom: number; panX: number; panY: number };
let host: PointerHost;
let pc: PointerController;
let holdDelay: number;

beforeEach(() => {
  log = [];
  holdDelay = 0;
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
    beginStroke: (_x, _y, v, shift) => log.push(`begin ${v}${shift ? ' shift' : ''}`),
    moveStroke: () => {},
    endStroke: () => log.push('end'),
    cancelStroke: () => log.push('cancel'),
    hover: () => {},
    holdDelayMs: () => holdDelay,
    straighten: () => {
      log.push('straighten');
      return true;
    },
    pick: (x, y) => log.push(`pick ${x},${y}`),
    undo: () => log.push('undo'),
    redo: () => log.push('redo'),
  };
  pc = new PointerController(host, () => Date.now());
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

  it('is off while the tool needs a still hold itself (Spray, Hand, Zoom)', () => {
    host.longPressAllowed = () => false;
    pc.down(ev(1, 'touch', 10, 10, 0));
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    pc.up(ev(1, 'touch', 10, 10, 1200));
    expect(log).toEqual(['begin primary', 'end']);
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

describe('hold-to-straighten', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    holdDelay = 500;
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  /** Event at the fake clock's current time. */
  const at = (id: number, type: string, x: number, y: number) => ev(id, type, x, y, Date.now());

  it.each(['touch', 'pen'])('%s: moving, then holding still for the delay straightens', (type) => {
    pc.down(at(1, type, 10, 10));
    vi.advanceTimersByTime(100);
    pc.move(at(1, type, 40, 30));
    vi.advanceTimersByTime(300);
    pc.move(at(1, type, 43, 32)); // jitter within the stillness radius
    vi.advanceTimersByTime(199);
    expect(log).not.toContain('straighten');
    vi.advanceTimersByTime(1);
    expect(log).toEqual(['begin primary', 'straighten']);
    vi.advanceTimersByTime(2000);
    pc.move(at(1, type, 80, 80));
    pc.up(at(1, type, 80, 80));
    expect(log).toEqual(['begin primary', 'straighten', 'end']);
  });

  it('moving beyond the stillness radius restarts the wait', () => {
    pc.down(at(1, 'pen', 0, 0));
    pc.move(at(1, 'pen', 20, 0));
    vi.advanceTimersByTime(400);
    pc.move(at(1, 'pen', 30, 0));
    vi.advanceTimersByTime(400);
    expect(log).toEqual(['begin primary']);
    vi.advanceTimersByTime(100);
    expect(log).toEqual(['begin primary', 'straighten']);
  });

  it('a motionless long-press stays the eyedropper; no straighten before the stroke moved', () => {
    pc.down(at(1, 'touch', 10, 10));
    pc.move(at(1, 'touch', 10 + HOLD_MIN_MOVE_PX - 3, 10));
    vi.advanceTimersByTime(2000);
    expect(log).toEqual(['begin primary', 'cancel', 'pick 19,10']);
  });

  it('respects the configured delay and the off switch, and never fires for the mouse', () => {
    holdDelay = 800;
    pc.down(at(1, 'pen', 0, 0));
    pc.move(at(1, 'pen', 50, 0));
    vi.advanceTimersByTime(700);
    expect(log).not.toContain('straighten');
    vi.advanceTimersByTime(100);
    expect(log).toContain('straighten');
    pc.up(at(1, 'pen', 50, 0));
    log.length = 0;
    holdDelay = 0;
    pc.down(at(1, 'pen', 0, 0));
    pc.move(at(1, 'pen', 50, 0));
    vi.advanceTimersByTime(3000);
    pc.up(at(1, 'pen', 50, 0));
    holdDelay = 500;
    pc.down(at(2, 'mouse', 0, 0));
    pc.move(at(2, 'mouse', 50, 0));
    vi.advanceTimersByTime(3000);
    pc.up(at(2, 'mouse', 50, 0));
    expect(log).not.toContain('straighten');
  });

  it('a second finger during the hold ends the stroke and nothing fires later', () => {
    pc.down(at(1, 'touch', 10, 10));
    vi.advanceTimersByTime(350);
    pc.move(at(1, 'touch', 60, 10));
    vi.advanceTimersByTime(200);
    pc.down(at(2, 'touch', 200, 10));
    vi.advanceTimersByTime(2000);
    expect(log).toEqual(['begin primary', 'end']);
  });

  it('lifting before the delay does not straighten', () => {
    pc.down(at(1, 'pen', 0, 0));
    pc.move(at(1, 'pen', 50, 0));
    vi.advanceTimersByTime(300);
    pc.up(at(1, 'pen', 50, 0));
    vi.advanceTimersByTime(2000);
    expect(log).toEqual(['begin primary', 'end']);
  });
});

describe('Shift line', () => {
  it('passes Shift at pointerdown for mouse and pen, never for touch', () => {
    pc.down({ ...ev(1, 'mouse', 0, 0, 0), shiftKey: true });
    pc.up(ev(1, 'mouse', 0, 0, 10));
    pc.down({ ...ev(2, 'pen', 0, 0, 20), shiftKey: true });
    pc.up(ev(2, 'pen', 0, 0, 30));
    pc.down(ev(3, 'mouse', 0, 0, 40));
    pc.up(ev(3, 'mouse', 0, 0, 50));
    expect(log).toEqual([
      'begin primary shift',
      'end',
      'begin primary shift',
      'end',
      'begin primary',
      'end',
    ]);
  });
});
