/** Hard limits from CLAUDE.md (security: hostile files, mobile memory). */
export const MAX_SPRITE_SIZE = 4096;
export const MAX_FRAMES = 1000;
export const MAX_LAYERS = 256;
export const MEMORY_WARNING_BYTES = 512 * 1024 * 1024;

export function isValidSpriteSize(width: number, height: number): boolean {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= MAX_SPRITE_SIZE &&
    height <= MAX_SPRITE_SIZE
  );
}

/** Parses a user-typed dimension. Returns an integer in 1–MAX_SPRITE_SIZE, or null. */
export function parseDimension(text: string): number | null {
  const s = text.trim();
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= MAX_SPRITE_SIZE ? n : null;
}

/** Largest image file accepted by Open (checked before reading or decoding). */
export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;

/** Largest .pixelpad file accepted by Open (compressed; decompressed size is capped separately). */
export const MAX_PROJECT_FILE_BYTES = 256 * 1024 * 1024;
