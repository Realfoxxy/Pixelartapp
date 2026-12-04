import { beforeEach, describe, expect, it } from 'vitest';
import { defaultToolSettings } from '../tools/toolSettings';
import { useEditor } from './editorStore';
import { useSettings } from './settingsStore';
import { sizeTool, stepActiveToolSize, toolOptionsOf } from './toolState';

describe('active tool size', () => {
  beforeEach(() => {
    useSettings.setState({ tools: defaultToolSettings() });
    useEditor.setState({ tool: 'pencil', previousTool: 'pencil' });
  });

  it('steps the active tool only', () => {
    stepActiveToolSize(2);
    expect(toolOptionsOf('pencil').brushSize).toBe(3);
    expect(toolOptionsOf('eraser').brushSize).toBe(4);
  });

  it('Alt+wheel while the Alt eyedropper is shown changes the tool active before Alt', () => {
    useEditor.setState({ tool: 'eyedropper', previousTool: 'eraser' });
    expect(sizeTool(true)).toBe('eraser');
    stepActiveToolSize(1, true);
    expect(toolOptionsOf('eraser').brushSize).toBe(5);
    // Without Alt the eyedropper itself is the active tool: it has no size.
    stepActiveToolSize(1, false);
    expect(toolOptionsOf('eraser').brushSize).toBe(5);
  });
});
