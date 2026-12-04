import type { ToolId } from '../tools/tool';
import {
  effectiveOptions,
  type EffectiveOptions,
  type PerToolOptions,
} from '../tools/toolSettings';
import { useEditor } from './editorStore';
import { useSettings } from './settingsStore';

/**
 * Glue between the active tool (editor store) and the per-tool options (settings store).
 * "Active tool" for sizes: while Alt is held the temporary Eyedropper is shown, but the size
 * still belongs to the tool the user was drawing with (see `sizeTool`).
 */

/** Options the given (default: active) tool runs with; cached, no allocation per call. */
export const toolOptionsOf = (tool: ToolId = useEditor.getState().tool): EffectiveOptions =>
  effectiveOptions(useSettings.getState().tools, tool);

/** React hook: the active tool's options (re-renders on tool switch and option changes). */
export function useActiveToolOptions(): EffectiveOptions {
  const tool = useEditor((s) => s.tool);
  const tools = useSettings((s) => s.tools);
  return effectiveOptions(tools, tool);
}

/** Changes options of the active tool. */
export function setActiveToolOptions(patch: Partial<PerToolOptions>): void {
  useSettings.getState().setToolOptions(useEditor.getState().tool, patch);
}

/**
 * The tool whose size [ ], Alt+wheel and the size buttons change: the active tool, except
 * while the Alt eyedropper is held (`altHeld`): then the tool active before Alt.
 */
export function sizeTool(altHeld = false): ToolId {
  const { tool, previousTool } = useEditor.getState();
  return altHeld && tool === 'eyedropper' ? previousTool : tool;
}

export function stepActiveToolSize(delta: number, altHeld = false): void {
  useSettings.getState().stepToolSize(sizeTool(altHeld), delta);
}
