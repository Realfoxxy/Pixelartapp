import { useState } from 'react';
import { MAX_MODIFY_PX, type ModifyShape } from '../core/selectionOps';
import { MAX_NAMED_SELECTIONS, MAX_SELECTION_NAME } from '../core/sprite';
import { useEditor, useSessionRevision } from '../state/editorStore';
import {
  deleteNamedSelection,
  loadNamedSelection,
  modifySelection,
  renameNamedSelection,
  saveNamedSelection,
  type ModifyKind,
} from '../state/selectionActions';
import { useT } from '../state/settingsStore';
import { toolOptionsOf } from '../state/toolState';
import { Dialog } from './Dialog';
import { Segmented } from './optionControls';

/** Expand / contract / border the selection by N px (square or round), one undo step. */
export function ModifySelectionDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const [kind, setKind] = useState<ModifyKind>('expand');
  const [n, setN] = useState(1);
  const [shape, setShape] = useState<ModifyShape>('square');
  const ok = () => {
    modifySelection(doc, kind, n, shape);
    onClose();
  };
  return (
    <Dialog title={t('select.modify')} onClose={onClose} onConfirm={ok}>
      <div className="dialog-stack">
        <Segmented
          value={kind}
          items={[
            { value: 'expand', label: t('select.expand') },
            { value: 'contract', label: t('select.contract') },
            { value: 'border', label: t('select.border') },
          ]}
          onChange={setKind}
        />
        <label className="field">
          <span>{t('select.modifyBy')} (px)</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_MODIFY_PX}
            value={n}
            onChange={(e) => {
              const v = Math.round(Number(e.target.value));
              if (Number.isFinite(v)) setN(Math.max(1, Math.min(MAX_MODIFY_PX, v)));
            }}
          />
        </label>
        <Segmented
          value={shape}
          items={[
            { value: 'square', label: t('select.shapeSquare') },
            { value: 'circle', label: t('select.shapeCircle') },
          ]}
          onChange={setShape}
        />
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={doc.selection.mask === null}
            onClick={ok}
          >
            {t('common.ok')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Saved (named) selections of the document: save the current selection under a name, load one
 * again (with the current Select mode), rename or delete. Names are user text, shown as text.
 */
export function NamedSelectionsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const list = doc.sprite.selections;
  const [name, setName] = useState(`${t('select.defaultName')} ${list.length + 1}`);
  const full = list.length >= MAX_NAMED_SELECTIONS;
  const save = () => {
    if (saveNamedSelection(doc, name)) setName(`${t('select.defaultName')} ${list.length + 2}`);
  };
  return (
    <Dialog title={t('select.namedTitle')} onClose={onClose}>
      <div className="dialog-stack">
        <div className="named-save">
          <label className="field">
            <span>{t('select.nameLabel')}</span>
            <input
              type="text"
              value={name}
              maxLength={MAX_SELECTION_NAME}
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn primary"
            disabled={doc.selection.mask === null || full}
            onClick={save}
          >
            {t('select.save')}
          </button>
        </div>
        {full && <p className="hint">{t('select.namedMax', { max: MAX_NAMED_SELECTIONS })}</p>}
        {list.length === 0 ? (
          <p className="hint">{t('select.namedEmpty')}</p>
        ) : (
          <ul className="named-list">
            {list.map((n) => (
              <li key={n.id}>
                <input
                  type="text"
                  aria-label={t('select.nameLabel')}
                  defaultValue={n.name}
                  maxLength={MAX_SELECTION_NAME}
                  spellCheck={false}
                  onBlur={(e) => renameNamedSelection(doc, n.id, e.target.value)}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    loadNamedSelection(doc, n.id, toolOptionsOf().selectMode);
                    onClose();
                  }}
                >
                  {t('select.load')}
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label={`${t('select.delete')}: ${n.name}`}
                  onClick={() => deleteNamedSelection(doc, n.id)}
                >
                  {t('select.delete')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
