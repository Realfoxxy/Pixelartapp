import {
  MAX_FRAMES,
  MAX_IMPORT_FILE_BYTES,
  MAX_LAYERS,
  MAX_PROJECT_FILE_BYTES,
  MAX_SPRITE_SIZE,
} from '../core/limits';
import type { StringKey } from '../i18n';
import { isFileError } from '../io/errors';

type T = (key: StringKey, params?: Record<string, string | number>) => string;

const PROJECT_KEYS: Partial<Record<string, StringKey>> = {
  'unsupported-format': 'projectError.unsupported-format',
  corrupt: 'projectError.corrupt',
  'decode-failed': 'projectError.decode-failed',
};

/** User-facing (translated, plain-text) message for any image or project file read error. */
export function fileErrorMessage(t: T, err: unknown, kind: 'image' | 'project' = 'image'): string {
  const code = isFileError(err) ? err.code : 'decode-failed';
  const key = (kind === 'project' && PROJECT_KEYS[code]) || (`fileError.${code}` as const);
  return t(key, {
    mb: (kind === 'project' ? MAX_PROJECT_FILE_BYTES : MAX_IMPORT_FILE_BYTES) / (1024 * 1024),
    max: MAX_SPRITE_SIZE,
    frames: MAX_FRAMES,
    layers: MAX_LAYERS,
  });
}
