import type { ComponentType } from 'react';
import { ColorPanel } from '../color/ColorPanel';
import { SwatchCanvas } from '../color/ColorCanvases';
import { PencilIcon } from '../icons';
import { ToolPanel } from '../ToolPanel';
import { useEditor } from '../../state/editorStore';
import type { PanelId } from './registry';

/** The current primary color as the Color panel's icon (drawn on canvas, see Decisions). */
function ColorPanelIcon() {
  const primary = useEditor((s) => s.primary);
  return (
    <span className="swatch-mini">
      <SwatchCanvas color={primary} />
    </span>
  );
}

/** React side of the panel registry: content component and icon per panel. */
export const PANEL_VIEWS: Record<PanelId, { Content: ComponentType; Icon: ComponentType }> = {
  tools: { Content: ToolPanel, Icon: PencilIcon },
  color: { Content: ColorPanel, Icon: ColorPanelIcon },
};
