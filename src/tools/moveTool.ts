import { NO_CURSOR, type Tool, type ToolId } from './tool';

/** Placeholder until the Move tool and Transform land (same commit series). */
export function createPlaceholderTool(id: ToolId): Tool {
  return {
    id,
    options: {},
    down() {},
    move() {},
    up() {},
    cancel() {},
    preview: () => NO_CURSOR,
  };
}
