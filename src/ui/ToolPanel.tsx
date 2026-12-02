import type { ActionId } from '../actions/registry';
import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE } from '../core/brush';
import { useEditor } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import type { ToolId } from '../tools/tool';
import { ActionButton } from './ActionButton';

const TOOL_ACTIONS: { id: ToolId; action: ActionId }[] = [
  { id: 'pencil', action: 'tool.pencil' },
  { id: 'eraser', action: 'tool.eraser' },
  { id: 'eyedropper', action: 'tool.eyedropper' },
];

export function ToolPanel() {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const size = useEditor((s) => s.brushSize);
  const setSize = useEditor((s) => s.setBrushSize);
  const shape = useEditor((s) => s.brushShape);

  return (
    <div className="toolpanel">
      {TOOL_ACTIONS.map(({ id, action }) => (
        <ActionButton key={id} id={action} active={tool === id} />
      ))}
      <span className="hsep" />
      <span className="panel-label">{t('brush.size')}</span>
      <ActionButton id="brush.bigger" disabled={size >= MAX_BRUSH_SIZE} />
      <input
        className="size-input mono"
        type="number"
        inputMode="numeric"
        min={MIN_BRUSH_SIZE}
        max={MAX_BRUSH_SIZE}
        value={size}
        aria-label={t('brush.size')}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v > 0) setSize(v);
        }}
      />
      <ActionButton id="brush.smaller" disabled={size <= MIN_BRUSH_SIZE} />
      <span className="hsep" />
      <ActionButton id="brush.square" active={shape === 'square'} />
      <ActionButton id="brush.circle" active={shape === 'circle'} />
    </div>
  );
}
