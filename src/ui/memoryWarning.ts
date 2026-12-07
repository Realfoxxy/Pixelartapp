import { MEMORY_WARNING_BYTES } from '../core/limits';
import { estimateMemoryBytes } from '../core/sprite';
import { translate } from '../i18n';
import type { DocumentSession } from '../state/documentSession';
import { useSettings } from '../state/settingsStore';
import { showToast } from './toastStore';

const MB = 1024 * 1024;

/**
 * Warns (toast) when the document's estimated memory (every non-empty, non-linked cel image once,
 * plus reference images) is above
 * MEMORY_WARNING_BYTES: mobile browsers kill tabs that use too much RAM.
 */
export function warnIfLargeMemory(doc: DocumentSession): void {
  const bytes = estimateMemoryBytes(doc.sprite);
  if (bytes <= MEMORY_WARNING_BYTES) return;
  const lang = useSettings.getState().uiLanguage;
  showToast(
    translate(lang, 'memory.warning', {
      mb: Math.round(bytes / MB),
      limit: MEMORY_WARNING_BYTES / MB,
    }),
  );
}
