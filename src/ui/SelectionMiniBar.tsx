import { useEffect } from 'react';
import type { Floating } from '../state/floating';
import { useEditor, useSessionRevision } from '../state/editorStore';
import { showToast } from './toastStore';
import { useT } from '../state/settingsStore';
import { ActionButton } from './ActionButton';

const notified = new WeakSet<Floating>();

/**
 * On-canvas mini bar, shown whenever a selection exists (or a transform / quick mask is open):
 * Deselect, Invert, Move and Transform without a keyboard; during a transform it holds large
 * Apply / Cancel buttons. Sits in the top-left corner of the canvas area: always reachable,
 * and outside a fitted sprite, so it never hides a transform handle at the default zoom.
 */
export function SelectionMiniBar() {
  const t = useT();
  const session = useEditor((s) => s.session);
  const tool = useEditor((s) => s.tool);
  useSessionRevision(session);
  const transforming = session.floating !== null && session.pendingEdit !== null;
  const quick = session.quickMask !== null;
  const fl = session.floating;
  // A RotSprite rotation of a selection over 512x512 used fast nearest instead: say so once.
  useEffect(() => {
    if (fl?.rotspriteFallback && !notified.has(fl)) {
      notified.add(fl);
      showToast(t('transform.rotspriteFallback'));
    }
  });
  if (!transforming && !quick && session.selection.mask === null) return null;
  return (
    <div className="sel-minibar" role="toolbar" aria-label={t('selectionBar.label')}>
      {transforming ? (
        <>
          <ActionButton id="transform.apply" className="btn primary big">
            <span>{t('transform.apply')}</span>
          </ActionButton>
          <ActionButton id="transform.cancel" className="btn big">
            <span>{t('transform.cancel')}</span>
          </ActionButton>
        </>
      ) : quick ? (
        <ActionButton id="select.quickMask" className="btn primary big" active>
          <span>{t('select.quickMask')}</span>
        </ActionButton>
      ) : (
        <>
          <ActionButton id="select.none" />
          <ActionButton id="select.invert" />
          <ActionButton id="tool.move" active={tool === 'move'} />
          <ActionButton id="edit.transform" />
        </>
      )}
    </div>
  );
}
