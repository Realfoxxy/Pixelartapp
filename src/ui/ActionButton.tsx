import { useSyncExternalStore } from 'react';
import { getAction, isActionEnabled, runAction, type ActionId } from '../actions/registry';
import { formatShortcut } from '../actions/shortcut';
import type { StringKey } from '../i18n';
import { useEditor, useSessionRevision } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import { useAppUi } from './appUiStore';

export const isMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');

/** Tooltip text: "Label (Shortcut)". */
export function actionTitle(t: (k: StringKey) => string, id: ActionId): string {
  const a = getAction(id);
  const label = t(a.label);
  const sc = a.shortcuts[0];
  return sc ? `${label} (${formatShortcut(sc, isMac())})` : label;
}

/** Re-renders when anything an action's enabled() reads may have changed. */
function useActionEnabled(id: ActionId): boolean {
  const session = useEditor((s) => s.session);
  useSessionRevision(session);
  useEditor((s) => s.viewport);
  useAppUi((s) => s.files);
  const docs = useEditor((s) => s.docs);
  useSyncExternalStore(
    (cb) => docs.onChange(cb),
    () => docs.revision,
  );
  return isActionEnabled(getAction(id));
}

/** A toolbar icon button for a registry action (label, icon, shortcut tooltip, enabled state). */
export function ActionButton({
  id,
  active,
  children,
  className = 'btn icon',
  disabled = false,
}: {
  id: ActionId;
  /** Extra disabled condition on top of the action's own (e.g. brush already at max). */
  disabled?: boolean;
  /** Shows the button as pressed (toggle / current tool). */
  active?: boolean;
  /** Extra content after the icon. */
  children?: React.ReactNode;
  className?: string;
}) {
  const t = useT();
  const a = getAction(id);
  const enabled = useActionEnabled(id);
  const Icon = a.icon;
  return (
    <button
      type="button"
      className={`${className}${active ? ' active' : ''}`}
      title={actionTitle(t, id)}
      aria-label={t(a.label)}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled || !enabled}
      data-action={id}
      onClick={() => runAction(id)}
    >
      {Icon && <Icon />}
      {children}
    </button>
  );
}
