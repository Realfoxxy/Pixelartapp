import { MAX_IMPORT_FILE_BYTES } from '../core/limits';
import type { PixelImage } from '../core/image';
import { ioWorker } from '../io/ioClient';
import { isFileError } from '../io/errors';
import type { ClipData } from '../state/clipboard';

/**
 * The system clipboard is read ONLY from a user gesture (the Paste action, a paste event):
 * never polled. Only PNG images are taken, at most 20 MB and 4096x4096; they are decoded in
 * the IO worker with the pixel-fidelity rules (own PNG decoder, no canvas, no premultiply).
 */
export type SystemPasteError = 'denied' | 'noImage' | 'tooBig' | 'badImage';

async function decodePng(bytes: Uint8Array): Promise<PixelImage | SystemPasteError> {
  if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) return 'tooBig';
  try {
    const { format, image } = await ioWorker.call('decodeImage', { bytes }, [bytes.buffer]);
    return format === 'png' ? image : 'noImage';
  } catch (e) {
    if (isFileError(e) && (e.code === 'too-large-file' || e.code === 'too-large-dimensions')) {
      return 'tooBig';
    }
    return 'badImage';
  }
}

/** Clipboard data for a decoded image: the whole image, placed at (0, 0). */
export function clipOfImage(image: PixelImage): ClipData {
  return {
    width: image.width,
    height: image.height,
    x: 0,
    y: 0,
    pixels: image.pixels,
    mask: new Uint8Array(image.width * image.height).fill(1),
    palette: [],
    colorMode: 'rgba',
  };
}

/** Reads a PNG from the system clipboard (asks the browser; call from a user gesture). */
export async function readSystemClipboard(): Promise<ClipData | SystemPasteError> {
  const cb = navigator.clipboard as Clipboard | undefined;
  if (!cb || typeof cb.read !== 'function') return 'denied';
  let items: ClipboardItems;
  try {
    items = await cb.read();
  } catch {
    return 'denied';
  }
  for (const item of items) {
    if (!item.types.includes('image/png')) continue;
    const blob = await item.getType('image/png');
    if (blob.size > MAX_IMPORT_FILE_BYTES) return 'tooBig';
    const img = await decodePng(new Uint8Array(await blob.arrayBuffer()));
    return typeof img === 'string' ? img : clipOfImage(img);
  }
  return 'noImage';
}

/** A PNG file from a paste event (browser Edit > Paste), or null when it carries none. */
export async function clipFromPasteEvent(
  e: ClipboardEvent,
): Promise<ClipData | SystemPasteError | null> {
  const files = Array.from(e.clipboardData?.files ?? []);
  const png = files.find((f) => f.type === 'image/png');
  if (!png) return null;
  if (png.size > MAX_IMPORT_FILE_BYTES) return 'tooBig';
  const img = await decodePng(new Uint8Array(await png.arrayBuffer()));
  return typeof img === 'string' ? img : clipOfImage(img);
}
