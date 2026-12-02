/** Why a file could not be read. Each code has a translated message in /src/i18n. */
export type FileErrorCode =
  | 'unsupported-format'
  | 'corrupt'
  | 'too-large-file'
  | 'too-large-dimensions'
  | 'decode-failed'
  | 'newer-version'
  /** Project over the app limits (4096x4096, frames, layers). */
  | 'over-limits';

/** A clear, user-facing failure (never a crash). `detail` is for logs only, never shown as HTML. */
export class FileError extends Error {
  constructor(
    readonly code: FileErrorCode,
    readonly detail = '',
  ) {
    super(`${code}${detail ? `: ${detail}` : ''}`);
    this.name = 'FileError';
  }
}

export const isFileError = (e: unknown): e is FileError =>
  e instanceof Error && e.name === 'FileError' && 'code' in e;
