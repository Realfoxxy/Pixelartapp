import type { ComponentType } from 'react';
import { ColorPanel } from '../color/ColorPanel';
import { SwatchCanvas } from '../color/ColorCanvases';
import { LayersIcon, PaletteIcon, PencilIcon, PreviewIcon, SettingsIcon } from '../icons';
import { ColorChips } from '../palette/ColorChips';
import { PaletteSection } from '../palette/PaletteSection';
import { LayersHeader, LayersPanel } from '../layers/LayersPanel';
import { PreviewPanel } from '../layers/PreviewPanel';
import { ToolPanel } from '../ToolPanel';
import { ToolOptionsPanel } from '../ToolOptionsPanel';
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

export interface PanelView {
  Content: ComponentType;
  Icon: ComponentType;
  /** Controls shown in the panel header row (saves a row of height). */
  Header?: ComponentType;
}

/** React side of the panel registry: content component and icon per panel. */
export const PANEL_VIEWS: Record<PanelId, PanelView> = {
  tools: { Content: ToolPanel, Icon: PencilIcon },
  toolOptions: { Content: ToolOptionsPanel, Icon: SettingsIcon },
  palette: { Content: PaletteSection, Icon: PaletteIcon, Header: ColorChips },
  color: { Content: ColorPanel, Icon: ColorPanelIcon },
  layers: { Content: LayersPanel, Icon: LayersIcon, Header: LayersHeader },
  preview: { Content: PreviewPanel, Icon: PreviewIcon },
};
