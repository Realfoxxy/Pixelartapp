import type { ReactNode } from 'react';

/** Small inline SVG icons (24x24, stroke = currentColor). */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const PencilIcon = () => (
  <Icon>
    <path d="M4 20l4-1L19 8l-3-3L5 16z" />
    <path d="M14 7l3 3" />
  </Icon>
);
export const EraserIcon = () => (
  <Icon>
    <path d="M8 20h12" />
    <path d="M5 15l9-9 5 5-8 8H8z" />
    <path d="M10 10l5 5" />
  </Icon>
);
export const UndoIcon = () => (
  <Icon>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 010 12h-3" />
  </Icon>
);
export const RedoIcon = () => (
  <Icon>
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H10a6 6 0 000 12h3" />
  </Icon>
);
export const ZoomInIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-5-5M11 8v6M8 11h6" />
  </Icon>
);
export const ZoomOutIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-5-5M8 11h6" />
  </Icon>
);
export const FitIcon = () => (
  <Icon>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Icon>
);
export const GridIcon = () => (
  <Icon>
    <path d="M4 4h16v16H4z" />
    <path d="M9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16" />
  </Icon>
);
export const NewIcon = () => (
  <Icon>
    <path d="M6 3h8l4 4v14H6z" />
    <path d="M12 10v7M8.5 13.5h7" />
  </Icon>
);
export const SettingsIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
  </Icon>
);
export const SwapIcon = () => (
  <Icon>
    <path d="M7 4l-3 3 3 3M4 7h12a4 4 0 014 4" />
    <path d="M17 20l3-3-3-3M20 17H8a4 4 0 01-4-4" />
  </Icon>
);
export const SquareIcon = () => (
  <Icon>
    <rect x="6" y="6" width="12" height="12" />
  </Icon>
);
export const CircleIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="6.5" />
  </Icon>
);
export const MinusIcon = () => (
  <Icon>
    <path d="M6 12h12" />
  </Icon>
);
export const PlusIcon = () => (
  <Icon>
    <path d="M6 12h12M12 6v12" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

/** Open image: a picture with an "open" arrow (distinct from the project folder). */
export const OpenIcon = () => (
  <Icon>
    <path d="M13 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6" />
    <path d="M3 17l5-5 4 4 2-2 3 3" />
    <path d="M18 9V2M15 5l3-3 3 3" />
  </Icon>
);

/** Save project file (disk). */
export const SaveIcon = () => (
  <Icon>
    <path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" />
    <path d="M8 4v5h7V4M8 20v-6h8v6" />
  </Icon>
);

/** Open project file (folder with a pixel grid). */
export const OpenProjectIcon = () => (
  <Icon>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <path d="M10 11h4v4h-4zM12 11v4M10 13h4" />
  </Icon>
);

export const ExportIcon = () => (
  <Icon>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </Icon>
);

export const MenuIcon = () => (
  <Icon>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);

/** Canvas size: a canvas with a resize arrow from its corner (not a crop). */
export const CanvasSizeIcon = () => (
  <Icon>
    <rect x="3" y="3" width="12" height="12" rx="1" />
    <path d="M15 15l6 6M21 16v5h-5" />
  </Icon>
);

export const EyedropperIcon = () => (
  <Icon>
    <path d="M14 4l6 6M17 7l-10 10-4 1 1-4L14 4" />
    <path d="M12 6l6 6" />
  </Icon>
);
export const ChevronDownIcon = () => (
  <Icon>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);
export const LayoutIcon = () => (
  <Icon>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16M9 14h12" />
  </Icon>
);
export const MoveIcon = () => (
  <Icon>
    <path d="M12 3v18M3 12h18" />
    <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
  </Icon>
);
export const ResetLayoutIcon = () => (
  <Icon>
    <path d="M4 12a8 8 0 1 0 2.4-5.7" />
    <path d="M4 4v4h4" />
  </Icon>
);
export const ResizeCornerIcon = () => (
  <Icon>
    <path d="M20 10L10 20M20 16l-4 4" />
  </Icon>
);
export const KeyboardIcon = () => (
  <Icon>
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
  </Icon>
);
export const LineIcon = () => (
  <Icon>
    <path d="M5 19L19 5" />
  </Icon>
);
export const CurveIcon = () => (
  <Icon>
    <path d="M4 19C6 6 18 18 20 5" />
  </Icon>
);
export const RectangleIcon = () => (
  <Icon>
    <rect x="4" y="6" width="16" height="12" />
  </Icon>
);
export const EllipseIcon = () => (
  <Icon>
    <ellipse cx="12" cy="12" rx="8" ry="6" />
  </Icon>
);
export const ContourIcon = () => (
  <Icon>
    <path d="M6 18c-3-4 0-12 6-12s9 4 6 8-4 2-6 5-4 2-6-1z" fill="currentColor" fillOpacity="0.3" />
  </Icon>
);
export const PolygonIcon = () => (
  <Icon>
    <path d="M5 18L8 5l11 4-2 9z" fill="currentColor" fillOpacity="0.3" />
  </Icon>
);
export const BucketIcon = () => (
  <Icon>
    <path d="M5 11l7-7 7 7-7 7z" />
    <path d="M5 11h14" />
    <path d="M20 15c0 2-1 3-1.5 3S17 17 17 15l1.5-2z" fill="currentColor" />
  </Icon>
);
export const SprayIcon = () => (
  <Icon>
    <rect x="9" y="10" width="7" height="11" rx="1" />
    <path d="M11 10V7h3v3" />
    <path d="M5 5h.01M3 8h.01M6 9h.01M4 3h.01M7 6h.01" strokeWidth="2.5" />
  </Icon>
);
export const HandIcon = () => (
  <Icon>
    <path d="M8 12V6a1.5 1.5 0 013 0v5V4.5a1.5 1.5 0 013 0V11V6a1.5 1.5 0 013 0v8a7 7 0 01-7 7 6 6 0 01-5-3l-3-5a1.5 1.5 0 012.5-1.5L8 14" />
  </Icon>
);
export const ZoomToolIcon = () => (
  <Icon>
    <circle cx="10" cy="10" r="6" />
    <path d="M15 15l5 5" />
  </Icon>
);
export const RectSelectIcon = () => (
  <Icon>
    <rect x="4" y="5" width="16" height="14" strokeDasharray="3 3" />
  </Icon>
);
export const LineBrushIcon = () => (
  <Icon>
    <path d="M7 17L17 7" strokeWidth="3" />
  </Icon>
);
export const PixelPerfectIcon = () => (
  <Icon>
    <path d="M4 19h4v-4h4v-4h4V7h4" />
  </Icon>
);
export const CheckIcon = () => (
  <Icon>
    <path d="M5 12l5 5L20 7" />
  </Icon>
);
export const SelectAllIcon = () => (
  <Icon>
    <rect x="3" y="3" width="18" height="18" strokeDasharray="3 3" />
    <rect x="8" y="8" width="8" height="8" fill="currentColor" fillOpacity="0.3" />
  </Icon>
);
export const DeselectIcon = () => (
  <Icon>
    <rect x="3" y="3" width="18" height="18" strokeDasharray="3 3" />
    <path d="M9 9l6 6M15 9l-6 6" />
  </Icon>
);
export const PaletteIcon = () => (
  <Icon>
    <path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.5-4-8-9-8z" />
    <circle cx="7.5" cy="11" r="1" />
    <circle cx="10.5" cy="7" r="1" />
    <circle cx="15.5" cy="7.5" r="1" />
  </Icon>
);
export const TrashIcon = () => (
  <Icon>
    <path d="M4 7h16" />
    <path d="M9 7V4h6v3" />
    <path d="M6 7l1 13h10l1-13" />
  </Icon>
);
export const LockIcon = () => (
  <Icon>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Icon>
);
export const LibraryIcon = () => (
  <Icon>
    <path d="M4 4h4v16H4z" />
    <path d="M10 4h4v16h-4z" />
    <path d="M16 5l3.5-1 3 15.5-3.5 1z" />
  </Icon>
);
export const MoreIcon = () => (
  <Icon>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Icon>
);
export const RampIcon = () => (
  <Icon>
    <rect x="3" y="8" width="4" height="8" />
    <rect x="10" y="8" width="4" height="8" />
    <rect x="17" y="8" width="4" height="8" />
  </Icon>
);
export const ImageIcon = () => (
  <Icon>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <circle cx="9" cy="10" r="2" />
    <path d="M21 17l-5-5-8 8" />
  </Icon>
);
export const AdjustIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 4v16" />
    <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
  </Icon>
);
export const StarIcon = () => (
  <Icon>
    <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
  </Icon>
);
export const EditIcon = () => (
  <Icon>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
  </Icon>
);
export const LayersIcon = () => (
  <Icon>
    <path d="M12 3l9 5-9 5-9-5z" />
    <path d="M3 13l9 5 9-5" />
  </Icon>
);
export const EyeIcon = () => (
  <Icon>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);
export const EyeOffIcon = () => (
  <Icon>
    <path d="M2 12s3.5-7 10-7c2 0 3.7.6 5.1 1.5M22 12s-3.5 7-10 7c-2 0-3.7-.6-5.1-1.5" />
    <path d="M3 3l18 18" />
  </Icon>
);
export const UnlockIcon = () => (
  <Icon>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 7.5-2" />
  </Icon>
);
export const FolderIcon = () => (
  <Icon>
    <path d="M3 6h6l2 2h10v11H3z" />
  </Icon>
);
export const DuplicateIcon = () => (
  <Icon>
    <rect x="8" y="8" width="12" height="12" rx="1" />
    <path d="M16 8V4H4v12h4" />
  </Icon>
);
export const MergeDownIcon = () => (
  <Icon>
    <path d="M12 4v10" />
    <path d="M8 10l4 4 4-4" />
    <path d="M4 19h16" />
  </Icon>
);
export const ArrowUpIcon = () => (
  <Icon>
    <path d="M12 19V5" />
    <path d="M6 11l6-6 6 6" />
  </Icon>
);
export const ArrowDownIcon = () => (
  <Icon>
    <path d="M12 5v14" />
    <path d="M6 13l6 6 6-6" />
  </Icon>
);
export const DragHandleIcon = () => (
  <Icon>
    <path d="M8 6h8M8 12h8M8 18h8" />
  </Icon>
);
export const SlidersIcon = () => (
  <Icon>
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
    <circle cx="16" cy="6" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="18" cy="18" r="2" />
  </Icon>
);
/** Ink: Simple (replace) - a solid square. */
export const InkSimpleIcon = () => (
  <Icon>
    <rect x="5" y="5" width="14" height="14" fill="currentColor" />
  </Icon>
);
/** Ink: Alpha (blend) - two overlapping squares. */
export const InkAlphaIcon = () => (
  <Icon>
    <rect x="4" y="4" width="11" height="11" />
    <rect x="9" y="9" width="11" height="11" fill="currentColor" fillOpacity="0.45" />
  </Icon>
);
/** Ink: Lock alpha - a square with a small lock. */
export const InkLockIcon = () => (
  <Icon>
    <rect x="4" y="4" width="11" height="11" />
    <rect x="13" y="15" width="8" height="6" fill="currentColor" />
    <path d="M15 15v-2a2 2 0 014 0v2" />
  </Icon>
);
/** Ink: Shading - three steps of a ramp. */
export const InkShadeIcon = () => (
  <Icon>
    <rect x="3" y="8" width="6" height="8" fill="currentColor" />
    <rect x="9" y="8" width="6" height="8" fill="currentColor" fillOpacity="0.55" />
    <rect x="15" y="8" width="6" height="8" fill="currentColor" fillOpacity="0.2" />
  </Icon>
);
export const ShapeOutlineIcon = () => (
  <Icon>
    <rect x="5" y="5" width="14" height="14" />
  </Icon>
);
export const ShapeFilledIcon = () => (
  <Icon>
    <rect x="5" y="5" width="14" height="14" fill="currentColor" />
  </Icon>
);
/* ---- Timeline (0.6.0) ---- */
export const PlayIcon = () => (
  <Icon>
    <path d="M7 5l12 7-12 7z" fill="currentColor" />
  </Icon>
);
export const PauseIcon = () => (
  <Icon>
    <rect x="6" y="5" width="4" height="14" fill="currentColor" />
    <rect x="14" y="5" width="4" height="14" fill="currentColor" />
  </Icon>
);
export const FirstFrameIcon = () => (
  <Icon>
    <path d="M6 5v14" />
    <path d="M18 5l-9 7 9 7z" fill="currentColor" />
  </Icon>
);
export const LastFrameIcon = () => (
  <Icon>
    <path d="M18 5v14" />
    <path d="M6 5l9 7-9 7z" fill="currentColor" />
  </Icon>
);
export const PrevFrameIcon = () => (
  <Icon>
    <path d="M15 5l-7 7 7 7" />
  </Icon>
);
export const NextFrameIcon = () => (
  <Icon>
    <path d="M9 5l7 7-7 7" />
  </Icon>
);
export const NewFrameIcon = () => (
  <Icon>
    <rect x="3" y="5" width="12" height="14" rx="1" />
    <path d="M19 9v6M16 12h6" />
  </Icon>
);
export const DuplicateFrameIcon = () => (
  <Icon>
    <rect x="3" y="7" width="10" height="12" rx="1" />
    <path d="M8 4h9a1 1 0 011 1v12" />
    <path d="M21 8v5" />
  </Icon>
);
export const OnionIcon = () => (
  <Icon>
    <rect x="3" y="7" width="10" height="10" rx="1" strokeOpacity="0.4" />
    <rect x="7" y="5" width="10" height="10" rx="1" strokeOpacity="0.7" />
    <rect x="11" y="3" width="10" height="10" rx="1" />
  </Icon>
);
export const LinkIcon = () => (
  <Icon>
    <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
  </Icon>
);
export const UnlinkIcon = () => (
  <Icon>
    <path d="M15 14.5l3.7-3.5a4 4 0 00-5.7-5.7l-1 1" />
    <path d="M9 9.5L5.3 13a4 4 0 005.7 5.7l1-1" />
    <path d="M4 4l16 16" />
  </Icon>
);
export const TagIcon = () => (
  <Icon>
    <path d="M3 12V4h8l10 10-8 8z" />
    <circle cx="7.5" cy="8.5" r="1.5" />
  </Icon>
);
export const LoopIcon = () => (
  <Icon>
    <path d="M17 2l3 3-3 3" />
    <path d="M4 11V9a4 4 0 014-4h12" />
    <path d="M7 22l-3-3 3-3" />
    <path d="M20 13v2a4 4 0 01-4 4H4" />
  </Icon>
);
export const TimerIcon = () => (
  <Icon>
    <circle cx="12" cy="13" r="8" />
    <path d="M12 9v4l3 2M10 2h4" />
  </Icon>
);
export const PreviewIcon = () => (
  <Icon>
    <rect x="3" y="4" width="18" height="14" rx="2" />
    <path d="M10 8l5 3-5 3z" fill="currentColor" />
    <path d="M8 21h8" />
  </Icon>
);
export const MoveLeftIcon = () => (
  <Icon>
    <path d="M11 6l-6 6 6 6M5 12h14" />
  </Icon>
);
export const MoveRightIcon = () => (
  <Icon>
    <path d="M13 6l6 6-6 6M19 12H5" />
  </Icon>
);

// Phase 6: selection methods, modes, move/transform, clipboard, canvas.
export const SelectEllipseIcon = () => (
  <Icon>
    <ellipse cx="12" cy="12" rx="9" ry="7" strokeDasharray="3 3" />
  </Icon>
);
export const LassoIcon = () => (
  <Icon>
    <path d="M6 15c-3-3-1-9 6-9s9 4 7 7-7 3-10 2" strokeDasharray="3 2" />
    <path d="M6 15c-1 2 0 4 2 5" />
  </Icon>
);
export const PolygonSelectIcon = () => (
  <Icon>
    <path d="M4 18L7 5l13 4-4 10z" strokeDasharray="3 2" />
  </Icon>
);
export const WandIcon = () => (
  <Icon>
    <path d="M4 20L15 9" />
    <path d="M17 3v3M17 12v-0M14 6h-0M21 6h-2M19.5 3.5l-1 1M14.5 3.5l1 1" />
    <path d="M15 9l2-2" strokeWidth="3" />
  </Icon>
);
export const ColorSelectIcon = () => (
  <Icon>
    <rect x="3" y="3" width="7" height="7" fill="currentColor" fillOpacity="0.5" />
    <rect x="14" y="14" width="7" height="7" fill="currentColor" fillOpacity="0.5" />
    <rect x="14" y="3" width="7" height="7" />
    <rect x="3" y="14" width="7" height="7" />
  </Icon>
);
export const ModeReplaceIcon = () => (
  <Icon>
    <rect x="5" y="5" width="14" height="14" fill="currentColor" fillOpacity="0.35" />
  </Icon>
);
export const ModeAddIcon = () => (
  <Icon>
    <rect x="3" y="3" width="11" height="11" fill="currentColor" fillOpacity="0.35" />
    <rect x="10" y="10" width="11" height="11" fill="currentColor" fillOpacity="0.35" />
  </Icon>
);
export const ModeSubtractIcon = () => (
  <Icon>
    <path d="M3 3h11v7h-4v4H3z" fill="currentColor" fillOpacity="0.35" />
    <rect x="10" y="10" width="11" height="11" strokeDasharray="2 2" />
  </Icon>
);
export const ModeIntersectIcon = () => (
  <Icon>
    <rect x="3" y="3" width="11" height="11" strokeDasharray="2 2" />
    <rect x="10" y="10" width="11" height="11" strokeDasharray="2 2" />
    <rect x="10" y="10" width="4" height="4" fill="currentColor" />
  </Icon>
);
export const InvertSelectionIcon = () => (
  <Icon>
    <rect x="3" y="3" width="18" height="18" fill="currentColor" fillOpacity="0.35" />
    <rect x="8" y="8" width="8" height="8" fill="var(--bg)" strokeDasharray="2 2" />
  </Icon>
);
export const ReselectIcon = () => (
  <Icon>
    <rect x="3" y="3" width="13" height="13" strokeDasharray="3 3" />
    <path d="M21 13a6 6 0 0 1-9 8M21 13v4h-4" />
  </Icon>
);
export const LayerContentIcon = () => (
  <Icon>
    <path d="M12 3l9 5-9 5-9-5z" strokeDasharray="3 2" />
    <path d="M3 13l9 5 9-5" />
  </Icon>
);
export const ModifySelectionIcon = () => (
  <Icon>
    <rect x="7" y="7" width="10" height="10" strokeDasharray="2 2" />
    <path d="M3 3l3 3M21 3l-3 3M3 21l3-3M21 21l-3-3" />
  </Icon>
);
export const QuickMaskIcon = () => (
  <Icon>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="12" cy="12" r="5" fill="currentColor" fillOpacity="0.5" />
  </Icon>
);
export const BookmarkIcon = () => (
  <Icon>
    <path d="M6 3h12v18l-6-4-6 4z" />
  </Icon>
);
export const TransformIcon = () => (
  <Icon>
    <rect x="5" y="5" width="14" height="14" strokeDasharray="3 2" />
    <rect x="3" y="3" width="4" height="4" fill="currentColor" />
    <rect x="17" y="3" width="4" height="4" fill="currentColor" />
    <rect x="3" y="17" width="4" height="4" fill="currentColor" />
    <rect x="17" y="17" width="4" height="4" fill="currentColor" />
  </Icon>
);
export const CopyIcon = () => (
  <Icon>
    <rect x="8" y="8" width="12" height="12" rx="1" />
    <path d="M16 8V4H4v12h4" />
  </Icon>
);
export const CutIcon = () => (
  <Icon>
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="18" r="3" />
    <path d="M8 16L19 3M16 16L5 3" />
  </Icon>
);
export const PasteIcon = () => (
  <Icon>
    <rect x="5" y="4" width="14" height="17" rx="1" />
    <path d="M9 4V2h6v2M9 10h6M9 14h6" />
  </Icon>
);
export const ClearIcon = () => (
  <Icon>
    <rect x="4" y="4" width="16" height="16" strokeDasharray="3 2" />
    <path d="M9 9l6 6M15 9l-6 6" />
  </Icon>
);
export const FlipHIcon = () => (
  <Icon>
    <path d="M12 3v18" strokeDasharray="2 2" />
    <path d="M9 7L3 17h6zM15 7l6 10h-6z" />
  </Icon>
);
export const FlipVIcon = () => (
  <Icon>
    <path d="M3 12h18" strokeDasharray="2 2" />
    <path d="M7 9L17 3v6zM7 15l10 6v-6z" />
  </Icon>
);
export const RotateCwIcon = () => (
  <Icon>
    <path d="M20 12a8 8 0 1 1-3-6.2M20 4v5h-5" />
  </Icon>
);
export const RotateCcwIcon = () => (
  <Icon>
    <path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5" />
  </Icon>
);
export const CropIcon = () => (
  <Icon>
    <path d="M6 2v16h16M2 6h16v16" />
  </Icon>
);
export const TrimIcon = () => (
  <Icon>
    <rect x="6" y="6" width="12" height="12" />
    <path d="M2 2l4 4M22 2l-4 4M2 22l4-4M22 22l-4-4" strokeDasharray="2 2" />
  </Icon>
);
export const ArrowLeftIcon = () => (
  <Icon>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Icon>
);
export const ArrowRightIcon = () => (
  <Icon>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);
export const SkewIcon = () => (
  <Icon>
    <path d="M8 5h12l-4 14H4z" />
  </Icon>
);
export const PerspectiveIcon = () => (
  <Icon>
    <path d="M8 5h8l5 14H3z" />
  </Icon>
);
export const WarpIcon = () => (
  <Icon>
    <path d="M4 5c5 2 11 -2 16 0v14c-5 -2 -11 2 -16 0z" />
    <path d="M12 4v16M4 12c5 2 11 -2 16 0" strokeDasharray="2 2" />
  </Icon>
);
export const BendIcon = () => (
  <Icon>
    <path d="M3 9c5 -6 13 -6 18 0M3 16c5 -6 13 -6 18 0" />
    <path d="M3 9v7M21 9v7" />
  </Icon>
);
export const Rotate180Icon = () => (
  <Icon>
    <path d="M4 12a8 8 0 1 0 8-8M12 4l-3-3M12 4l-3 3" />
    <path d="M10 15h4" />
  </Icon>
);
export const CopyMergedIcon = () => (
  <Icon>
    <rect x="9" y="9" width="11" height="11" rx="1" />
    <path d="M15 9V5H5v10h4" />
    <path d="M3 3l2 2M12 14h5M12 17h5" />
  </Icon>
);
export const PasteLayerIcon = () => (
  <Icon>
    <rect x="5" y="4" width="14" height="17" rx="1" />
    <path d="M9 4V2h6v2" />
    <path d="M12 9l5 3-5 3-5-3z" />
  </Icon>
);
export const PasteSystemIcon = () => (
  <Icon>
    <rect x="5" y="4" width="14" height="17" rx="1" />
    <path d="M9 4V2h6v2" />
    <rect x="8" y="9" width="8" height="8" />
    <path d="M8 15l3-3 2 2 3-3" />
  </Icon>
);
