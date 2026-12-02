import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE } from '../core/brush';
import { useEditor } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import type { ToolId } from '../tools/tool';
import {
  CircleIcon,
  EraserIcon,
  EyedropperIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  SquareIcon,
} from './icons';

const TOOL_BUTTONS: {
  id: ToolId;
  icon: () => React.JSX.Element;
  key: 'tool.pencil' | 'tool.eraser' | 'tool.eyedropper';
}[] = [
  { id: 'pencil', icon: PencilIcon, key: 'tool.pencil' },
  { id: 'eraser', icon: EraserIcon, key: 'tool.eraser' },
  { id: 'eyedropper', icon: EyedropperIcon, key: 'tool.eyedropper' },
];

export function ToolPanel() {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const size = useEditor((s) => s.brushSize);
  const setSize = useEditor((s) => s.setBrushSize);
  const shape = useEditor((s) => s.brushShape);
  const setShape = useEditor((s) => s.setBrushShape);

  return (
    <aside className="toolpanel">
      {TOOL_BUTTONS.map(({ id, icon: Icon, key }) => (
        <button
          key={id}
          type="button"
          className={`btn icon${tool === id ? ' active' : ''}`}
          title={t(key)}
          aria-label={t(key)}
          aria-pressed={tool === id}
          onClick={() => setTool(id)}
        >
          <Icon />
        </button>
      ))}
      <span className="hsep" />
      <span className="panel-label">{t('brush.size')}</span>
      <button
        type="button"
        className="btn icon"
        aria-label={t('brush.bigger')}
        onClick={() => setSize(size + 1)}
        disabled={size >= MAX_BRUSH_SIZE}
      >
        <PlusIcon />
      </button>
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
      <button
        type="button"
        className="btn icon"
        aria-label={t('brush.smaller')}
        onClick={() => setSize(size - 1)}
        disabled={size <= MIN_BRUSH_SIZE}
      >
        <MinusIcon />
      </button>
      <span className="hsep" />
      <button
        type="button"
        className={`btn icon${shape === 'square' ? ' active' : ''}`}
        title={t('brush.square')}
        aria-label={t('brush.square')}
        aria-pressed={shape === 'square'}
        onClick={() => setShape('square')}
      >
        <SquareIcon />
      </button>
      <button
        type="button"
        className={`btn icon${shape === 'circle' ? ' active' : ''}`}
        title={t('brush.circle')}
        aria-label={t('brush.circle')}
        aria-pressed={shape === 'circle'}
        onClick={() => setShape('circle')}
      >
        <CircleIcon />
      </button>
    </aside>
  );
}
