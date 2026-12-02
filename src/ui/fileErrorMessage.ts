import { MAX_IMPORT_FILE_BYTES, MAX_SPRITE_SIZE } from '../core/limits';
import type { StringKey } from '../i18n';
import { isFileError } from '../io/errors';

type T = (key: StringKey, params?: Record<string, string | number>) => string;

/** User-facing (translated, plain-text) message for any file read error. */
export function fileErrorMessage(t: T, err: unknown): string {
  const code = isFileError(err) ? err.code : 'decode-failed';
  return t(`fileError.${code}`, {
    mb: MAX_IMPORT_FILE_BYTES / (1024 * 1024),
    max: MAX_SPRITE_SIZE,
  });
}
