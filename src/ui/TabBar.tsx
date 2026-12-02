import { useState } from 'react';
import { isSpriteBlank } from '../core/sprite';
import type { DocumentSession } from '../state/documentSession';
import { useDocuments, useEditor, useSessionRevision } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import { ConfirmDialog } from './ConfirmDialog';
import { CloseIcon } from './icons';

/** One tab per open document. Closing a non-blank sprite asks first. */
export function TabBar() {
  const t = useT();
  const docs = useDocuments();
  const activate = useEditor((s) => s.activateDocument);
  const close = useEditor((s) => s.closeDocument);
  const [confirming, setConfirming] = useState<DocumentSession | null>(null);
  const active = docs.active;
  useSessionRevision(active); // size label follows Canvas Size / undo

  const requestClose = (doc: DocumentSession) => {
    if (isSpriteBlank(doc.sprite) && !doc.history.canUndo) close(doc.id);
    else setConfirming(doc);
  };

  return (
    <nav className="tabbar" aria-label={t('tabs.label')}>
      <div className="tabs" role="tablist">
        {docs.documents.map((doc) => (
          <div key={doc.id} className={`tab${doc === active ? ' active' : ''}`}>
            <button
              type="button"
              role="tab"
              className="tab-main"
              aria-selected={doc === active}
              title={`${doc.name} · ${doc.sprite.width}×${doc.sprite.height}`}
              onClick={() => activate(doc.id)}
            >
              <span className="tab-name">{doc.name}</span>
              <span className="tab-size mono">
                {doc.sprite.width}×{doc.sprite.height}
              </span>
            </button>
            <button
              type="button"
              className="tab-close"
              title={t('tabs.close', { name: doc.name })}
              aria-label={t('tabs.close', { name: doc.name })}
              onClick={() => requestClose(doc)}
            >
              <CloseIcon />
            </button>
          </div>
        ))}
      </div>
      {confirming && (
        <ConfirmDialog
          title={t('tabs.confirmTitle')}
          message={t('tabs.confirmBody', { name: confirming.name })}
          confirmLabel={t('common.closeSprite')}
          danger
          onConfirm={() => close(confirming.id)}
          onClose={() => setConfirming(null)}
        />
      )}
    </nav>
  );
}
