import { useLayoutUi } from './layout/layoutStore';
import { useEditor, useSessionRevision } from '../state/editorStore';
import { useSettings, useT } from '../state/settingsStore';
import { ActionButton } from './ActionButton';
import { TabBar } from './TabBar';

/** Top toolbar. Every button is a registry action (same handler and shortcut as the keyboard). */
export function TopBar() {
  const t = useT();
  const session = useEditor((s) => s.session);
  const editing = useLayoutUi((s) => s.editing);
  const landscape = useLayoutUi((s) => s.orientation === 'landscape');
  const gridVisible = useSettings((s) => s.gridVisible);
  useSessionRevision(session);
  return (
    <header className="topbar">
      <ActionButton id="file.new" />
      <ActionButton id="file.open" />
      <ActionButton id="file.saveProject" />
      <ActionButton id="file.openProject" />
      <ActionButton id="file.export" />
      <ActionButton id="edit.canvasSize" />
      <span className="sep" />
      <ActionButton id="edit.undo" />
      <ActionButton id="edit.redo" />
      <span className="sep" />
      <ActionButton id="view.zoomOut" />
      <span className="zoom-label mono">{session.view.zoom}x</span>
      <ActionButton id="view.zoomIn" />
      <ActionButton id="view.fit" />
      <ActionButton id="view.grid" active={gridVisible} />
      {landscape ? <TabBar inline /> : <span className="spacer" />}
      {editing && <ActionButton id="view.resetLayout" />}
      <ActionButton id="view.editLayout" active={editing} className="btn layout-toggle">
        {editing && <span>{t('layout.done')}</span>}
      </ActionButton>
      <ActionButton id="view.shortcuts" />
      <ActionButton id="file.settings" />
    </header>
  );
}
