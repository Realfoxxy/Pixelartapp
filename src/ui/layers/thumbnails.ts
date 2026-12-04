import type { PixelImage } from '../../core/image';
import { thumbnail } from '../../core/thumbnail';
import { paintWorker } from '../../workers/paintClient';

/** Longest side of a layer thumbnail in pixels. */
export const THUMB_MAX = 64;
/** Wait this long after the last change before re-rendering thumbnails (lazy). */
const DEBOUNCE_MS = 300;

interface Entry {
  thumb: PixelImage | null;
  stale: boolean;
  busy: boolean;
  /** Bumped per finished render (React token). */
  version: number;
}

/**
 * Layer thumbnails, rendered lazily in the paint worker: only images a visible row asks for,
 * only after changes settle, from a copy of the pixels (the document keeps its own). Cached per
 * image object; entries of dropped images are garbage-collected with them.
 */
class ThumbnailService {
  private entries = new WeakMap<PixelImage, Entry>();
  private wanted = new Set<PixelImage>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Current thumbnail (maybe stale) and its version; schedules a render when needed. */
  get(image: PixelImage): { thumb: PixelImage | null; version: number } {
    let e = this.entries.get(image);
    if (!e) {
      e = { thumb: null, stale: true, busy: false, version: 0 };
      this.entries.set(image, e);
    }
    if (e.stale && !e.busy) this.request(image);
    return { thumb: e.thumb, version: e.version };
  }

  /** Pixels of `image` changed. */
  invalidate(image: PixelImage): void {
    const e = this.entries.get(image);
    if (!e || e.stale) return;
    e.stale = true;
    this.request(image);
  }

  private request(image: PixelImage): void {
    this.wanted.add(image);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), DEBOUNCE_MS);
  }

  private flush(): void {
    this.timer = null;
    const list = [...this.wanted];
    this.wanted.clear();
    for (const image of list) {
      const e = this.entries.get(image);
      if (!e || e.busy) continue;
      e.busy = true;
      e.stale = false;
      void render(image).then((thumb) => {
        e.busy = false;
        e.thumb = thumb;
        e.version++;
        if (e.stale) this.request(image);
        for (const fn of this.listeners) fn();
      });
    }
  }
}

async function render(image: PixelImage): Promise<PixelImage> {
  const local = () => thumbnail(image, THUMB_MAX);
  if (typeof Worker === 'undefined') return local();
  const pixels = image.pixels.slice();
  try {
    return await paintWorker.call(
      'thumbnail',
      { width: image.width, height: image.height, pixels, max: THUMB_MAX },
      [pixels.buffer],
    );
  } catch {
    return local();
  }
}

export const thumbnails = new ThumbnailService();
