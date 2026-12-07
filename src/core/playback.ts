import type { Sprite, Tag, TagDirection } from './sprite';

/**
 * Animation playback (pure, no DOM, no timers). The caller feeds elapsed time from
 * requestAnimationFrame + performance.now; time is accumulated, so frame durations are exact
 * on average and never drift (no setInterval).
 */

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const;
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;

export interface PlayRange {
  from: number;
  to: number;
  direction: TagDirection;
  /** Passes before playback stops when not looping; 0 = forever. */
  repeat: number;
}

/** What plays: the active tag, or every frame forward. */
export function playRange(sp: Sprite, tag: Tag | null): PlayRange {
  if (tag) {
    const last = sp.frames.length - 1;
    const from = Math.max(0, Math.min(last, tag.from));
    return {
      from,
      to: Math.max(from, Math.min(last, tag.to)),
      direction: tag.direction,
      repeat: tag.repeat,
    };
  }
  return { from: 0, to: sp.frames.length - 1, direction: 'forward', repeat: 0 };
}

/**
 * Frame order of one pass. Ping-pong does not repeat the end frames: 0 1 2 3 2 1 | 0 1 2 3 ...
 */
export function passFrames(r: PlayRange): number[] {
  const up: number[] = [];
  for (let f = r.from; f <= r.to; f++) up.push(f);
  const down = up.slice().reverse();
  switch (r.direction) {
    case 'forward':
      return up;
    case 'reverse':
      return down;
    case 'pingpong':
      return [...up, ...down.slice(1, -1)];
    case 'pingpongReverse':
      return [...down, ...up.slice(1, -1)];
  }
}

export interface Step {
  frame: number;
  /** Playback reached its end (not looping, repeats done): stop. */
  done: boolean;
}

/**
 * One playback run. `advance` consumes elapsed time frame by frame using each frame's own
 * duration (read at the moment the frame ends, so edits during playback apply at once).
 */
export class Player {
  private seq: number[];
  private pos: number;
  private pass = 0;
  private acc = 0;

  constructor(
    private readonly range: PlayRange,
    startFrame: number,
    private readonly duration: (frame: number) => number,
  ) {
    this.seq = passFrames(range);
    const i = this.seq.indexOf(startFrame);
    this.pos = i >= 0 ? i : 0;
  }

  get frame(): number {
    return this.seq[this.pos]!;
  }

  /** Adds `ms` of real time at `speed` (0.25–4). Returns the frame to show now. */
  advance(ms: number, speed: number, loop: boolean): Step {
    if (!(ms > 0)) return { frame: this.frame, done: false };
    const s = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
    this.acc += ms * s;
    // After a long pause (hidden tab), skip whole cycles instead of looping through them.
    const cycle = this.seq.reduce((t, f) => t + Math.max(1, this.duration(f)), 0);
    if (loop && this.acc > cycle * 4) this.acc %= cycle;
    for (;;) {
      const d = Math.max(1, this.duration(this.frame));
      if (this.acc < d) return { frame: this.frame, done: false };
      this.acc -= d;
      if (this.pos + 1 < this.seq.length) {
        this.pos++;
        continue;
      }
      this.pass++;
      const passes = Math.max(1, this.range.repeat);
      if (!loop && this.pass >= passes) {
        this.acc = 0;
        return { frame: this.frame, done: true };
      }
      this.pos = 0;
    }
  }
}

export interface OnionSkin {
  enabled: boolean;
  /** Frames shown before / after the current one (0–8). */
  before: number;
  after: number;
  /** Opacity of the nearest onion frame (0–255); each further frame is `falloff` times that. */
  opacity: number;
  /** 0.1–1: opacity factor per extra frame of distance. */
  falloff: number;
  /** Past frames tinted red, future frames blue. */
  tint: boolean;
  /** Only frames inside the active tag. */
  limitToTag: boolean;
}

export const MAX_ONION_FRAMES = 8;

export const defaultOnionSkin = (): OnionSkin => ({
  enabled: false,
  before: 1,
  after: 1,
  opacity: 96,
  falloff: 0.6,
  tint: true,
  limitToTag: false,
});

/** Validates untrusted onion settings (project files). */
export function sanitizeOnion(raw: unknown): OnionSkin {
  const d = defaultOnionSkin();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return d;
  const o = raw as Record<string, unknown>;
  const int = (v: unknown, lo: number, hi: number, def: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def;
  const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
  return {
    enabled: bool(o.enabled, d.enabled),
    before: int(o.before, 0, MAX_ONION_FRAMES, d.before),
    after: int(o.after, 0, MAX_ONION_FRAMES, d.after),
    opacity: int(o.opacity, 0, 255, d.opacity),
    falloff:
      typeof o.falloff === 'number' && Number.isFinite(o.falloff)
        ? Math.min(1, Math.max(0.1, o.falloff))
        : d.falloff,
    tint: bool(o.tint, d.tint),
    limitToTag: bool(o.limitToTag, d.limitToTag),
  };
}

export interface OnionFrame {
  frame: number;
  /** Negative = past, positive = future. */
  distance: number;
  /** 0–255 */
  opacity: number;
}

/** The onion frames to draw around `current`, farthest first (drawn bottom to top). */
export function onionFrames(
  sp: Sprite,
  current: number,
  o: OnionSkin,
  tag: Tag | null,
): OnionFrame[] {
  if (!o.enabled) return [];
  const lo = o.limitToTag && tag ? tag.from : 0;
  const hi = o.limitToTag && tag ? tag.to : sp.frames.length - 1;
  const out: OnionFrame[] = [];
  const add = (d: number) => {
    const f = current + d;
    if (f < lo || f > hi) return;
    const opacity = Math.round(o.opacity * Math.pow(o.falloff, Math.abs(d) - 1));
    if (opacity > 0) out.push({ frame: f, distance: d, opacity });
  };
  for (let d = Math.max(o.before, o.after); d >= 1; d--) {
    if (d <= o.before) add(-d);
    if (d <= o.after) add(d);
  }
  return out;
}
