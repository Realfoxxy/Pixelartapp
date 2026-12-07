import { useEffect } from 'react';
import { useT } from '../state/settingsStore';
import { dialogStack } from './dialogStack';
import { ProgressDialog } from './ProgressDialog';

/**
 * Blocks input while work runs in a worker (a large transform): a transparent backdrop takes
 * every pointer, the keyboard sees a "dialog" (no shortcuts), and after 300 ms a message shows.
 */
export function BusyOverlay() {
  const t = useT();
  useEffect(() => dialogStack.push({ close: () => {}, confirm: () => true }), []);
  return (
    <div className="busy-backdrop">
      <ProgressDialog label={t('busy.working')} value={NaN} />
    </div>
  );
}
