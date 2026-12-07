import type { ActionId } from '../actions/registry';
import { useEditor } from '../state/editorStore';
import { isSelectTool, type ToolId } from '../tools/tool';
import { ActionButton } from './ActionButton';

/**
 * Toolbar order (grouped: draw, shapes, fill, pick, select/move, navigate). One button per
 * family: Select opens its last method, Hand also stands for Zoom (both in their options bar).
 */
const TOOL_ACTIONS: { id: ToolId; action: ActionId }[] = [
  { id: 'pencil', action: 'tool.pencil' },
  { id: 'eraser', action: 'tool.eraser' },
  { id: 'line', action: 'tool.line' },
  { id: 'curve', action: 'tool.curve' },
  { id: 'rectangle', action: 'tool.rectangle' },
  { id: 'ellipse', action: 'tool.ellipse' },
  { id: 'contour', action: 'tool.contour' },
  { id: 'polygon', action: 'tool.polygon' },
  { id: 'bucket', action: 'tool.bucket' },
  { id: 'spray', action: 'tool.spray' },
  { id: 'eyedropper', action: 'tool.eyedropper' },
  { id: 'selectRect', action: 'tool.select' },
  { id: 'move', action: 'tool.move' },
  { id: 'hand', action: 'tool.hand' },
];

/** The tool buttons. Options of the current tool live in the Tool options panel. */
export function ToolPanel() {
  const tool = useEditor((s) => s.tool);
  return (
    <div className="toolgrid">
      {TOOL_ACTIONS.map(({ id, action }) => (
        <ActionButton
          key={id}
          id={action}
          active={
            id === 'selectRect'
              ? isSelectTool(tool)
              : id === 'hand'
                ? tool === 'hand' || tool === 'zoom'
                : tool === id
          }
        />
      ))}
    </div>
  );
}
