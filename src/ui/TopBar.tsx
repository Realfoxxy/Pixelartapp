import { useLayoutUi } from './layout/layoutStore';
import { useEditor, useSessionRevision } from '../state/editorStore';
import { useSettings, useT } from '../state/settingsStore';
import {
  CanvasSizeIcon,
  ExportIcon,
  FitIcon,
  GridIcon,
  LayoutIcon,
  NewIcon,
  OpenIcon,
  OpenProjectIcon,
  RedoIcon,
  ResetLayoutIcon,
  SaveIcon,
  SettingsIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './icons';

export function TopBar({
  onNew,
  onOpen,
  onSaveProject,
  onOpenProject,
  onExport,
  onCanvasSize,
  onSettings,
  onResetLayout,
}: {
  onNew: () => void;
  onOpen: () => void;
  onSaveProject: () => void;
  onOpenProject: () => void;
  onExport: () => void;
  onCanvasSize: () => void;
  onSettings: () => void;
  onResetLayout: () => void;
}) {
  const t = useT();
  const session = useEditor((s) => s.session);
  const viewport = useEditor((s) => s.viewport);
  const editing = useLayoutUi((s) => s.editing);
  const setEditing = useLayoutUi((s) => s.setEditing);
  const gridVisible = useSettings((s) => s.gridVisible);
  const toggleGrid = useSettings((s) => s.toggleGrid);
  useSessionRevision(session);
  return (
    <header className="topbar">
      <button
        type="button"
        className="btn icon"
        title={t('file.new')}
        aria-label={t('file.new')}
        onClick={onNew}
      >
        <NewIcon />
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('file.open')}
        aria-label={t('file.open')}
        onClick={onOpen}
      >
        <OpenIcon />
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('file.saveProject')}
        aria-label={t('file.saveProject')}
        onClick={onSaveProject}
      >
        <SaveIcon />
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('file.openProject')}
        aria-label={t('file.openProject')}
        onClick={onOpenProject}
      >
        <OpenProjectIcon />
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('file.export')}
        aria-label={t('file.export')}
        onClick={onExport}
      >
        <ExportIcon />
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('image.canvasSize')}
        aria-label={t('image.canvasSize')}
        onClick={onCanvasSize}
      >
        <CanvasSizeIcon />
      </button>
      <span className="sep" />
      <button
        type="button"
        className="btn icon"
        title={t('action.undo')}
        aria-label={t('action.undo')}
        disabled={!session.history.canUndo}
        onClick={() => session.undo()}
      >
        <UndoIcon />
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('action.redo')}
        aria-label={t('action.redo')}
        disabled={!session.history.canRedo}
        onClick={() => session.redo()}
      >
        <RedoIcon />
      </button>
      <span className="sep" />
      <button
        type="button"
        className="btn icon"
        title={t('view.zoomOut')}
        aria-label={t('view.zoomOut')}
        onClick={() => viewport?.zoomStep(-1)}
      >
        <ZoomOutIcon />
      </button>
      <span className="zoom-label mono">{session.view.zoom}x</span>
      <button
        type="button"
        className="btn icon"
        title={t('view.zoomIn')}
        aria-label={t('view.zoomIn')}
        onClick={() => viewport?.zoomStep(1)}
      >
        <ZoomInIcon />
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('view.fit')}
        aria-label={t('view.fit')}
        onClick={() => viewport?.fit()}
      >
        <FitIcon />
      </button>
      <button
        type="button"
        className={`btn icon${gridVisible ? ' active' : ''}`}
        title={t('view.grid')}
        aria-label={t('view.grid')}
        aria-pressed={gridVisible}
        onClick={toggleGrid}
      >
        <GridIcon />
      </button>
      <span className="spacer" />
      {editing && (
        <button
          type="button"
          className="btn icon"
          title={t('layout.reset')}
          aria-label={t('layout.reset')}
          onClick={onResetLayout}
        >
          <ResetLayoutIcon />
        </button>
      )}
      <button
        type="button"
        className={`btn layout-toggle${editing ? ' active' : ''}`}
        title={t('layout.edit')}
        aria-label={t('layout.edit')}
        aria-pressed={editing}
        onClick={() => setEditing(!editing)}
      >
        <LayoutIcon />
        {editing && <span>{t('layout.done')}</span>}
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('settings.title')}
        aria-label={t('settings.title')}
        onClick={onSettings}
      >
        <SettingsIcon />
      </button>
    </header>
  );
}
