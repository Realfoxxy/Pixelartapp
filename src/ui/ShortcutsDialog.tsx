import { useMemo, useState } from 'react';
import { ACTION_GROUPS, ACTIONS, type ActionGroup } from '../actions/registry';
import { formatShortcut, formatWheel } from '../actions/shortcut';
import type { StringKey } from '../i18n';
import { useT } from '../state/settingsStore';
import { isMac } from './ActionButton';
import { Dialog } from './Dialog';

const GROUP_LABEL: Record<ActionGroup, StringKey> = {
  tools: 'group.tools',
  view: 'group.view',
  color: 'group.color',
  palette: 'group.palette',
  adjust: 'group.adjust',
  file: 'group.file',
  edit: 'group.edit',
  select: 'group.select',
  layer: 'group.layer',
  timeline: 'group.timeline',
};

/** "Keyboard shortcuts": generated from the action registry, grouped and searchable. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const mac = isMac();
  const rows = useMemo(
    () =>
      ACTIONS.filter((a) => a.shortcuts.length > 0 || (a.wheel?.length ?? 0) > 0).map((a) => ({
        action: a,
        label: t(a.label),
        keys: [
          ...a.shortcuts.map((sc) => formatShortcut(sc, mac)),
          ...(a.wheel ?? []).map((w) =>
            formatWheel(w, mac, t(w.dir === 'up' ? 'shortcuts.wheelUp' : 'shortcuts.wheelDown')),
          ),
        ],
        hold: a.holdOnly || a.release !== undefined,
      })),
    [t, mac],
  );
  const q = query.trim().toLocaleLowerCase();
  const shown = q
    ? rows.filter(
        (r) =>
          r.label.toLocaleLowerCase().includes(q) ||
          r.keys.some((k) => k.toLocaleLowerCase().includes(q)),
      )
    : rows;

  return (
    <Dialog title={t('action.shortcuts')} onClose={onClose}>
      <input
        type="search"
        className="shortcut-search"
        placeholder={t('shortcuts.search')}
        aria-label={t('shortcuts.search')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="shortcut-list">
        {ACTION_GROUPS.map((g) => {
          const items = shown.filter((r) => r.action.group === g);
          if (items.length === 0) return null;
          return (
            <section key={g} className="shortcut-group" aria-label={t(GROUP_LABEL[g])}>
              <h3 className="section-title">{t(GROUP_LABEL[g])}</h3>
              <table className="shortcut-table">
                <tbody>
                  {items.map((r) => (
                    <tr key={r.action.id} data-action={r.action.id}>
                      <td>{r.label}</td>
                      <td className="shortcut-keys">
                        {r.keys.map((k, i) => (
                          <span key={i}>
                            {i > 0 && ' / '}
                            <kbd>{k}</kbd>
                          </span>
                        ))}
                        {r.hold && <span className="shortcut-hold"> ({t('shortcuts.hold')})</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })}
        {shown.length === 0 && <p className="dialog-text">{t('shortcuts.none')}</p>}
      </div>
      <p className="hint">{t('shortcuts.hint')}</p>
      <div className="dialog-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Dialog>
  );
}
