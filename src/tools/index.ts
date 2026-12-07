import { createBrushTool } from './brushTool';
import { createBucketTool } from './bucketTool';
import { createCurveTool } from './curveTool';
import { createEyedropperTool } from './eyedropperTool';
import { createLineTool } from './lineTool';
import { createHandTool, createZoomTool } from './navTools';
import { createContourTool, createPolygonTool } from './polygonTools';
import { createSelectTool } from './selectTool';
import { createMoveTool, createTransformTool } from './moveTool';
import type { DocumentSession } from '../state/documentSession';
import { createShapeTool } from './shapeTool';
import { createSprayTool } from './sprayTool';
import type { Tool, ToolId } from './tool';

/** One instance of every tool (each canvas view owns its own set). */
/** `getSession`: the view's document (tools that show handles while idle need it). */
export function createTools(getSession?: () => DocumentSession): Record<ToolId, Tool> {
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
    move: createMoveTool(),
    transform: createTransformTool(getSession),
  };
}
