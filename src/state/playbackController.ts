import { create } from 'zustand';
import { MAX_SPEED, MIN_SPEED, Player, playRange } from '../core/playback';
import type { DocumentSession } from './documentSession';
import { activeTag } from './timelineOps';

/** Time source (injected in tests: a fake clock, never wall-clock time). */
export interface Clock {
  now(): number;
  requestFrame(cb: () => void): number;
  cancelFrame(id: number): void;
}

const browserClock: Clock = {
  now: () => performance.now(),
  requestFrame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (id) => cancelAnimationFrame(id),
};

/**
 * Plays a document's animation: requestAnimationFrame + performance.now, elapsed time fed to a
 * Player (accumulated, so frame durations are exact; no setInterval drift). Plays the tag around
 * the active frame, or all frames. Stops when a stroke starts (drawing pauses playback).
 */
export class PlaybackLoop {
  private doc: DocumentSession | null = null;
  private player: Player | null = null;
  private last = 0;
  private raf = 0;
  loop = true;
  speed = 1;
  onStop: (() => void) | null = null;

  constructor(private readonly clock: Clock = browserClock) {}

  get playing(): boolean {
    return this.doc !== null;
  }

  start(doc: DocumentSession): void {
    this.stop();
    if (doc.sprite.frames.length < 2 || doc.recorder.active) return;
    doc.pendingEdit?.commit();
    const range = playRange(doc.sprite, activeTag(doc));
    this.player = new Player(range, doc.activeFrame, (f) => doc.sprite.frames[f]?.duration ?? 100);
    this.doc = doc;
    doc.playing = true;
    this.last = this.clock.now();
    // Show the start frame (the active one if it is in the range, else the range start).
    this.show(this.player.frame);
    this.raf = this.clock.requestFrame(this.tick);
  }

  stop(): void {
    const doc = this.doc;
    if (!doc) return;
    this.clock.cancelFrame(this.raf);
    this.doc = null;
    this.player = null;
    doc.playing = false;
    doc.emitLayers(); // onion skin back
    this.onStop?.();
  }

  private show(frame: number): void {
    const doc = this.doc!;
    if (doc.activeFrame === frame) return;
    doc.activeFrame = frame;
    doc.emitLayers();
  }

  private readonly tick = () => {
    const doc = this.doc;
    const player = this.player;
    if (!doc || !player) return;
    // Drawing pauses playback; so does any change of the frame list.
    if (doc.recorder.active || doc.sprite.frames.length < 2) {
      this.stop();
      return;
    }
    const now = this.clock.now();
    const step = player.advance(now - this.last, this.speed, this.loop);
    this.last = now;
    this.show(step.frame);
    if (step.done) {
      this.stop();
      return;
    }
    this.raf = this.clock.requestFrame(this.tick);
  };
}

/** Playback settings and state for the UI (not saved; onion skin lives in the document). */
interface PlaybackState {
  playing: boolean;
  loop: boolean;
  speed: number;
  toggle(doc: DocumentSession): void;
  stop(): void;
  setLoop(on: boolean): void;
  setSpeed(speed: number): void;
}

export const playback = new PlaybackLoop();

export const usePlayback = create<PlaybackState>((set) => {
  playback.onStop = () => set({ playing: false });
  return {
    playing: false,
    loop: true,
    speed: 1,
    toggle: (doc) => {
      if (playback.playing) playback.stop();
      else {
        playback.start(doc);
        set({ playing: playback.playing });
      }
    },
    stop: () => playback.stop(),
    setLoop: (loop) => {
      playback.loop = loop;
      set({ loop });
    },
    setSpeed: (speed) => {
      const s = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
      playback.speed = s;
      set({ speed: s });
    },
  };
});
