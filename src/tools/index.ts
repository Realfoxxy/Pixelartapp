import { createBrushTool } from './brushTool';
import { createBucketTool } from './bucketTool';
import { createCurveTool } from './curveTool';
import { createEyedropperTool } from './eyedropperTool';
import { createLineTool } from './lineTool';
import { createHandTool, createZoomTool } from './navTools';
import { createContourTool, createPolygonTool } from './polygonTools';
import { createSelectTool } from './selectTool';
import { createPlaceholderTool } from './moveTool';
import { createShapeTool } from './shapeTool';
import { createSprayTool } from './sprayTool';
import type { Tool, ToolId } from './tool';

/** One instance of every tool (each canvas view owns its own set). */
export function createTools(): Record<ToolId, Tool> {
  return {
    pencil: createBrushTool('pencil'),
    eraser: createBrushTool('eraser'),
    line: createLineTool(),
    curve: createCurveTool(),
    rectangle: createShapeTool('rectangle'),
    ellipse: createShapeTool('ellipse'),
    contour: createContourTool(),
    polygon: createPolygonTool(),
    bucket: createBucketTool(),
    spray: createSprayTool(),
    eyedropper: createEyedropperTool(),
    hand: createHandTool(),
    zoom: createZoomTool(),
    selectRect: createSelectTool('rect'),
    selectEllipse: createSelectTool('ellipse'),
    selectLasso: createSelectTool('lasso'),
    selectPolygon: createSelectTool('polygon'),
    selectWand: createSelectTool('wand'),
    selectColor: createSelectTool('color'),
    move: createPlaceholderTool('move'),
    transform: createPlaceholderTool('transform'),
  };
}
