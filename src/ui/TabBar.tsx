import type { DocumentSession } from '../state/documentSession';
import { useDocuments, useEditor, useSessionRevision } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import { useAppUi } from './appUiStore';
import { ConfirmDialog } from './ConfirmDialog';
import { CloseIcon } from './icons';

/**
 * One tab per open document. Closing a non-blank sprite asks first. `inline`: inside the top
 * bar (landscape), which saves a whole row of canvas height.
 */
export function TabBar({ inline = false }: { inline?: boolean }) {
  const t = useT();
  const docs = useDocuments();
  const activate = useEditor((s) => s.activateDocument);
  const close = useEditor((s) => s.closeDocument);
  const confirming = useAppUi((s) => s.closing);
  const requestClose = useAppUi((s) => s.requestClose);
  const cancelClose = useAppUi((s) => s.cancelClose);
  const active = docs.active;
  useSessionRevision(active); // size label follows Canvas Size / undo

  return (
    <nav className={`tabbar${inline ? ' inline' : ''}`} aria-label={t('tabs.label')}>
      <div className="tabs" role="tablist">
        {docs.documents.map((doc) => (
          <Tab
            key={doc.id}
            doc={doc}
            active={doc === active}
            onActivate={() => activate(doc.id)}
            onClose={() => requestClose(doc)}
          />
        ))}
      </div>
      {confirming && (
        <ConfirmDialog
          title={t('tabs.confirmTitle')}
          message={t('tabs.confirmBody', { name: confirming.name })}
          confirmLabel={t('common.closeSprite')}
          danger
          onConfirm={() => close(confirming.id)}
          onClose={cancelClose}
        />
      )}
    </nav>
  );
}

/** One tab; re-renders on its own document's changes (unsaved-to-file marker). */
function Tab({
  doc,
  active,
  onActivate,
  onClose,
}: {
  doc: DocumentSession;
  active: boolean;
  onActivate: () => void;
  onClose: () => void;
}) {
  const t = useT();
  useSessionRevision(doc);
  const unsaved = doc.unsavedToFile;
  return (
    <div className={`tab${active ? ' active' : ''}`}>
      <button
        type="button"
        role="tab"
        className="tab-main"
        aria-selected={active}
        title={`${doc.name} · ${doc.sprite.width}×${doc.sprite.height}${unsaved ? ` · ${t('tabs.unsaved')}` : ''}`}
        onClick={onActivate}
      >
        {unsaved && <span className="tab-unsaved" role="img" aria-label={t('tabs.unsaved')} />}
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
        onClick={onClose}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
