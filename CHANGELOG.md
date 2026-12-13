# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.7.1] - 2026-12-13

Security audit before the public release.

### Security
- Opening a `.pixelpad` file no longer allocates the size claimed in its header up front: the
  decompression buffer grows as data actually arrives, so a tiny hostile file claiming 1 GB of
  data can't use up a mobile tab's memory.
- New fixed-seed fuzz tests: about 3 000 mutated PNG, project (raw bytes and corrupted JSON
  fields) and palette (.ase/.gpl/.pal/.hex) files each either open or fail with a clear file
  error, never a crash or a hang.
- The post-build check now also fails if the bundle or index.html references any external host
  (only XML namespace strings and React's error-message links are allowed).
- Audit results: no secrets in the git history (pattern scan plus detect-secrets over all
  commits); the strict CSP is present, with no inline scripts, eval or remote requests; every
  file, clipboard and text input is capped and validated; no innerHTML; secret scanning, push
  protection and Dependabot security updates are on; CI is read-only except the Pages deploy
  job and uses no secrets; npm audit: 0 vulnerabilities.

### Fixed
- e2e: the selection test's short touch drags now cross the 10 px tap slop on their first
  step. On the slow CI runner, small steps took over 500 ms and fired the long-press
  eyedropper, which cancelled the move.

## [0.7.0] - 2026-12-07

Phase 6: selection and transform.

### Added
- One Select tool (M) with six methods in its options bar: rectangle, ellipse, lasso, polygon,
  magic wand (W; connected or everywhere, tolerance) and select by color (exact or tolerance).
  Wand and color look at the current layer, all layers (merged) or all frames of the layer.
  Modes replace / add / subtract / intersect are toolbar toggles (no modifier keys). Each method
  keeps its own options; the Select button opens the method used last. Live outline while
  dragging; magic wand / select by color over large images or all frames run in the paint worker.
- Select all, Deselect (Ctrl+D), Reselect (Ctrl+Shift+D), Invert (Ctrl+I), Select layer content,
  Modify selection: expand, contract, border (a ring inside the old edge), square or round.
- Animated marching ants (about 6 steps a second; paused while drawing, playing or hidden).
- Quick mask (Alt+Q): any brush paints or erases the selection itself, shown as a red overlay;
  its strokes have their own undo; leaving it is one undo step.
- Saved selections in the project ("character face"): save, load with the current mode, rename,
  delete (one undo step each). Names are cleaned user text (64 characters).
- On-canvas mini bar whenever a selection exists: Deselect, Invert, Move, Transform; during a
  transform it holds large Apply / Cancel buttons.
- Move tool (V): drag the selected pixels or the whole layer; on-screen 1 px nudge buttons and
  arrow keys. Edit scope picker for Move / Transform / Clear: current cel, all frames of this
  layer, all layers of this frame, everything.
- Transform (T): finger-sized handles; scale (nearest-neighbour, whole-pixel sizes), rotate with
  RotSprite or fast nearest plus an angle input (drag outside the box to rotate), flip H/V, skew
  with angle inputs, perspective (drag the 4 corners), mesh warp (3x3 or 4x4 points), bend /
  arc. Live preview inside the layer's own composite slot (the screen equals the result),
  optional cleanup of stray pixels and doubled lines, Apply / Cancel (Enter / Esc / Undo).
  Large transforms and RotSprite of big selections render in the paint worker on Apply; above
  512x512 RotSprite falls back to nearest and says so.
- Clipboard shared by every open document (pixels, mask, source palette): copy, cut, copy merged
  (Ctrl+Shift+C), paste in place as a floating transform, paste as new layer, clear (Delete).
  PNG paste from the system clipboard (Ctrl+Shift+V, the Paste button when the app clipboard is
  empty, or the browser's paste) only on a user gesture, at most 20 MB and 4096x4096, decoded in
  the IO worker with the exact PNG decoder.
- Canvas: flip horizontal / vertical, rotate 90° / 180°, crop to selection, trim transparent
  edges (Canvas size dialog); every layer, frame, the selection and saved selections; one step.
- Algorithms implemented from published descriptions: RotSprite (Xenowhirl), Scale2x
  (A. Mazzoleni), perspective homography, inverse bilinear mesh warp; stored fixtures for each
  (32x32 sprite rotated 30°, perspective, mesh warp).

### Changed
- Project file schema 6 (.pixelpad and autosave): saved selections. 5 -> 6 migration; files from
  0.2.x-0.6.x still open. Settings schema 11: Rectangle select's options move to the Select
  tool's rectangle method.
- Flatten with a selection flattens only the selected pixels (every layer stays; outside the
  selection nothing changes).
- Hand and Zoom share one tools-column button (both in its options bar), so the column still
  fits 1280x800 with the new Move tool.
- Shortcuts: Transform is T (Ctrl+T opens a browser tab), Invert is Ctrl+I (Ctrl+Shift+I opens
  the developer tools). Ctrl+D / Ctrl+Shift+D are not browser-reserved: the app keeps them.

### Fixed
- The hold-to-straighten "stays freehand" e2e test runs on a paused fake clock (it failed
  intermittently on slow runners).

## [0.6.0] - 2026-12-07

Phase 5: animation and timeline.

### Added
- Layers + Timeline panel (the Layers panel became it; bottom dock): rows = layers with the
  layer controls in a fixed left column, columns = frames with each cel's thumbnail. Empty cels
  are dots, linked cels are joined by a bar. Tap a cell to select that layer and frame;
  long-press a cel and drag it to another cell to move or copy it (Ctrl/Alt on desktop).
  The frame header shows frame numbers, durations (ms) and tags; swipe it with one finger to
  scrub, long-press then drag (or Shift+click) to select a range, double-tap for the duration.
  In portrait it stays next to the Palette and the frames scroll horizontally.
- Frames: new (empty), duplicate, duplicate with linked cels, delete, move earlier/later,
  per-frame duration and a duration for a range. Cels: link, unlink, clear (empty), move/copy by
  drag. Every frame, cel and tag operation is one undo step; drawing on an empty cel creates it
  in the same step.
- Tags: named frame ranges with color, direction (forward, reverse, ping-pong, ping-pong
  reverse) and repeat count, shown above the frame headers. Tag names are cleaned user text.
- Playback: play/pause, first/previous/next/last frame, loop, speed 0.25x-4x; plays only the tag
  around the current frame; requestAnimationFrame + performance.now with accumulated time
  (exact durations, no drift); stops when you start drawing.
- Onion skin: previous/next N frames, opacity falloff, red/blue tint, limit to the current tag
  (drawn as separate GPU composites under the current frame).
- Preview panel (layout system; starts as an icon in the bottom dock): the exported frame at an
  integer zoom with playback controls.
- Color operations (adjustments, Replace color, Remap) have four scopes: current cel, all frames
  of this layer, all layers of this frame, everything. Nothing outside the selection changes.
- Shortcuts: , / . previous/next frame, Home/End first/last, P play/pause, Alt+Shift+N new
  frame, Alt+Shift+D duplicate frame, Alt+Delete delete frame, Alt+, / Alt+. move frame,
  Alt+O onion skin, Alt+T new tag.

### Fixed
- A reference layer in the middle of the stack changed how the layers above it blended on
  screen. The screen composite is now always exactly the export; reference layers are view-only
  overlays (under the image at the bottom of the stack, over it otherwise).
- Converting the color mode or remapping keeps linked cels linked.

### Changed
- Project file schema 5 (.pixelpad and autosave): frames with durations, tags, onion skin
  settings, linked cels (stored once, reopened as shared images), empty cels not stored,
  identical images stored once. 4 -> 5 migration; files from 0.2.x-0.5.x still open.
- Settings schema 10: color-operation scope ("Current layer" became "Current cel", "All layers"
  became "All layers of this frame").
- Memory estimate counts each non-empty, non-linked image once (empty and linked cels are free).
- Every cel's texture stays cached on the GPU across frames and is rebuilt after a WebGL
  context loss.
- The bottom dock starts at 30 % of the screen height (three layer rows under the frame header).

## [0.5.1] - 2026-12-04

Step 0.5.1: usability pass (clipped bottom dock, per-tool options, new default layout).

### Fixed
- Bottom dock clipped on Android tablets (landscape): with `viewport-fit=cover` the page runs
  under the taskbar / navigation bar, and the dock padded itself with the safe-area inset inside
  its fixed-height grid row, so the inset ate the panel and the rest sat under the system bar.
  The app shell now uses `100dvh` and applies all safe-area insets once; the workspace is
  measured from its own box and `visualViewport`. The "spinner" was a half-visible native
  number spinner: number fields have no native spinners anymore.
- A panel that fails to render shows a short message with "Try again" (never a blank or
  half-drawn panel).
- The palette's colour-strip CSS class clashed with the collapsed-panel strip (a collapsed panel
  in the bottom dock showed a 24 px sliver).

### Added
- Per-tool options: every tool keeps its own size, shape and angle, ink, pixel-perfect (and
  strength), outline/filled, from corner/center, square, tolerance, contiguous, connectivity,
  sample all layers, spray radius/density and eyedropper source. Switching tools restores that
  tool's values. Pencil starts at 1 px square with pixel-perfect, Eraser at 4 px circle.
  [ ], Shift+[ ], Alt+wheel and the -/+ buttons change the active tool's size (while Alt shows
  the eyedropper: the tool active before Alt). "Reset this tool's options" (More menu).
  The shading ramp stays shared (it belongs to the palette).
- New default layout. Landscape: tool options bar under the top bar; Palette (with primary /
  secondary colour and Swap in its header) and Color picker on the left; a slim one-column tools
  bar on the right; Layers at the bottom (about 25 % of the screen height, at least 3 rows),
  designed for the Phase 5 Layers + Timeline. Portrait: Palette | Layers at the bottom, the
  Color picker collapsed to its icon, tools on the right.
- Top bar zone in the layout system (only bar panels such as Tool options and Tools dock there).
- Tool options bar: one row with icons, short labels and tooltips; what does not fit goes into a
  "More" menu (never a second row over the canvas). Size, angle, tolerance and density open
  presets + slider on tap (no on-screen keyboard). Ink is four icon buttons.
- Long-press any button (touch/pen) to see its name and shortcut; the press does not click.
- Settings: "Use new default layout" when an update kept a customized layout.
- Tests: Playwright checks that every docked panel is inside the viewport at 1280x800,
  1920x1200 and 2560x1600 (landscape and portrait, with and without a 48 px system-bar inset),
  no inner scrolling at 1280x800, per-tool sizes, layout migration, Turkish Q [ ] keys.

### Changed
- Palette is its own panel (split from the Color panel); the swatch grid fills the panel width.
  Rarely used palette actions (remove colours, lock, library) moved into the palette menu.
- Tabs sit inside the top bar in landscape (one more row for the canvas).
- Layers in the bottom dock: toolbar, opacity and blend mode in the header row; layer rows in a
  fixed-width column (frame cells come next to it in Phase 5).
- Distinct icons for Open image and Canvas size.
- Settings schema 9: per-tool options (8 -> 9 migration: the old shared values become every
  tool's starting values); layouts equal to the 0.5.0 default get the new default, customized
  layouts are kept (the Palette panel is added next to Color).

## [0.5.0] - 2026-12-04

Phase 4: layers.

### Added
- Layers panel (in the layout system: move, resize, collapse, float): finger-sized rows with
  thumbnails (rendered lazily in the paint worker), eye and lock buttons, drag to reorder by the
  handle or thumbnail (onto the middle of a group row = into the group), tap to select,
  double-tap for properties. Opacity slider (live, one undo step on release) and blend mode for
  the active layer. Looks right in the Dark and Classic themes (theme tokens only).
- Layer types: normal, group (nesting, collapse, group opacity and blend mode, composited in
  isolation), reference (imported image, view only: moved by dragging with any drawing tool,
  scale and smooth/nearest display in Layer properties, never exported), background (opaque,
  always at the bottom; the Eraser paints the secondary color there).
- 19 blend modes: Normal, Multiply, Screen, Overlay, Darken, Lighten, Color Dodge, Color Burn,
  Hard Light, Soft Light, Difference, Exclusion, Hue, Saturation, Color, Luminosity, Addition,
  Subtract, Divide (W3C Compositing formulas in integer math).
- GPU compositing in the viewport (integer shader, cached composite redone only in dirty rects,
  so pan/zoom never recomposites) and a CPU compositor for export, eyedropper and tests; both
  match pixel for pixel (e2e test for every blend mode).
- Layer operations, each one undo step, all in the action registry with tr/en labels:
  New layer (Shift+N), New group / group the layer (Shift+G), Duplicate (Shift+D), Delete,
  Layer properties / rename (F2), Move up/down (Ctrl+] / Ctrl+[), Select above/below
  (Alt+↑ / Alt+↓), Show/hide (Shift+V), Lock (Alt+L), Merge down (Ctrl+E), Flatten
  (Ctrl+Shift+F), Layer via copy (Ctrl+J), New layer from selection (Ctrl+Shift+J), Convert to
  background / to layer. Merge down, layer via copy and new layer from selection only touch
  pixels inside the selection.
- "Extract palette from image": Keep as reference layer. Eyedropper samples: current layer,
  merged image, or merged + reference.
- Remap to palette and the adjustments (Replace color, Invert, HSL, Brightness/Contrast, Curves)
  have a scope: current layer / all layers (locked layers are never changed).
- Short toast messages (e.g. drawing on a locked or hidden layer); memory warning above 512 MB
  (every cel plus reference images).

### Changed
- Project file schema 4 (.pixelpad and autosave): layer types, lock, blend modes, groups,
  reference images. Older files open as normal top-level layers (3 → 4 migration; frozen v3 and
  v4 files in the tests).
- Tools draw only on the active layer; locked, hidden and group layers refuse with a toast.
- PNG export = visible composite (blend modes, opacity, groups); hidden and reference layers are
  excluded.
- Layer names are cleaned (control and bidi-override characters removed, max 64 characters).

## [0.4.1] - 2026-12-04

Step 0.4.1: trackpad pinch zooms again.

### Changed
- Ctrl/Cmd + wheel over the canvas zooms (centered on the cursor), like a plain wheel. Browsers
  send a laptop trackpad pinch as Ctrl+wheel, so pinching zooms again instead of changing the
  brush size. Small pinch deltas add up to whole zoom steps (zoom stays integer); one mouse-wheel
  notch is still one step in pixel, line and page delta modes.
- Brush size moved to Alt + wheel (1 per notch, the same step as the buttons and [ ]). While Alt
  shows the temporary eyedropper, Alt+wheel resizes the tool active before Alt, never picks a
  color, and releasing Alt after it never focuses the browser menu bar.
- Zoom and brush-size tooltips and the Keyboard shortcuts dialog list the wheel gestures (tr/en).

### Fixed
- Laptop trackpad pinch changed the brush size instead of zooming (since 0.2.6).

## [0.4.0] - 2026-12-04

Phase 3: color and palettes.

### Added
- Color modes: RGBA, Indexed (up to 256 palette colors; transparent pixels use the palette's
  transparent entry) and Grayscale. Color → Color mode converts the whole sprite with nearest
  color, ordered dither (Bayer 2×2/4×4/8×8) or Floyd–Steinberg (one undo step; big sprites in
  a worker). In Indexed mode every pixel keeps its palette index: editing an entry recolors every
  pixel using it, moving/sorting/removing entries keeps the colors, and switching palettes is a
  palette swap. Strokes snap to the palette (Indexed) or to grey (Grayscale).
- Several palettes per project with names, order and metadata; a quick switcher in the Palette
  section (Alt+[ / Alt+]); new, duplicate, rename, delete; palette lock (Shift+K) so tools only
  draw with palette colors.
- Palette section of the Color panel: touch-sized swatch grid drawn on canvas (tap = use color,
  long-press = select, long-press and drag = move, double-tap = edit, right click = secondary;
  Ctrl/Shift+click and arrow keys on desktop), add / remove / duplicate, sort by hue, saturation
  or lightness, ramp generator between two colors (N steps; RGB, HSV or OKLab), compact swatches.
- Built-in offline palette library (bundled JSON): PICO-8, Sweetie 16, DawnBringer 16/32,
  Endesga 32, Resurrect 64, Game Boy (DMG, Pocket), CGA 16, EGA 64, 1-bit, Grayscale 4/8/16.
  Search, favorites, preview strips, author and licence shown for every palette.
- Palette files: import and export .gpl (GIMP), .pal (JASC), .hex (Lospec), .png (1 px per
  color) and .ase (Adobe Swatch Exchange); paste Lospec .hex text. Parsed in the IO worker,
  max 1 MB, over 256 colors cut with a warning.
- Extract a palette from a reference image (PNG/JPEG/WebP, picked or pasted): exact colors
  (default for images with ≤ 256 colors), median cut or k-means in OKLab, 2–64 colors, ignore
  transparent pixels, merge similar colors (ΔE), sort by hue or into light-to-dark ramps, live
  preview, edit or delete colors, then add as a new palette or replace the current one.
- Remap sprite to palette (RGBA), with or without dither, clipped to the selection, one undo step.
- Adjustments with live preview, clipped to the selection, one undo step each: Replace Color
  (tolerance; Shift+R), Invert (Shift+I), Hue/Saturation/Lightness (Shift+H),
  Brightness/Contrast (Shift+B), Color Curve with an editable curve per channel (Shift+C).
- Color panel sections (open/closed state saved): Color picker (HSV square, hue, alpha, hex,
  recent colors), Sliders (R, G, B, H, S, L, A) and Palette. With picker and sliders collapsed,
  the palette alone is enough to draw.
- Shading ink: "Use palette ramp" takes the ramp from a range of active-palette swatches (or the
  selected swatches); the tool's own ramp still works with the toggle off.
- All new commands are in the action registry with Turkish and English labels.

### Changed
- .pixelpad schema 3 stores every palette (names, order, active palette, metadata, palette
  lock), the color mode and Indexed pixels (one index byte per pixel). 0.2.x/0.3.x files open
  with the DawnBringer 32 default palette in RGBA mode (migration 2 -> 3, frozen fixtures for
  schema 1, 2 and 3).
- Settings schema 8: palette favorites, recent colors, swatch size, the new panel sections and
  the shading palette range (migration 7 -> 8).

## [0.3.3] - 2026-12-03

### Changed
- The app now starts in the Classic theme. New installs open in Classic, and existing saved
  settings switch to Classic once on this update (settings schema 7, migration 6 -> 7). Settings →
  Theme can still pick the original look; a later choice is kept. Invalid stored values fall back
  to Classic.
- The original dark look is now labelled "Dark" ("Koyu") in Settings instead of "Default" (its
  stored id is unchanged, so saved settings keep working).
- The page's first paint (before the app script runs) already uses Classic, and the browser
  theme colour is the Classic grey.

## [0.3.2] - 2026-12-03

Step 0.2.8: "Classic" theme.

### Added
- Settings → Theme: Default (unchanged, still the default) or Classic ("Klasik" in Turkish), a
  grey and beige look with no blue: grey-beige panels and dialogs with a 1 px dark-grey border
  and light bevel, raised bevelled buttons with a sunken pressed state and a dark focus outline,
  beige selected tabs with a dark border, plain grey panel header bars with bold dark text, grey
  scrollbars with square end buttons, Tahoma / Verdana / system sans-serif at 11 px.
- Saved in settings (schema 6, migration 5 -> 6 keeps Default); an unknown stored value falls
  back to Default. Switching applies at once, without a reload; the layout does not change.

### Notes
- Only UI chrome is themed. The canvas, checkerboard, pixel colours and colour swatches are
  drawn on `<canvas>` and look exactly the same in both themes.
- Touch targets stay 44 x 44 px; text/background pairs meet WCAG AA (unit-tested on the theme's
  CSS tokens, together with a "no blue" check; an e2e test checks every element's colours).
- Default theme: the accent tints and "text on accent" colour are now CSS tokens (same values).

## [0.3.1] - 2026-12-03

Step 0.2.7: resizable side strip with scaling icons.

### Added
- The collapsed-icon strip on the left and right edges (a side zone whose panels are all
  collapsed) is resizable in Edit layout mode: a handle with a 44 px touch area on its inner edge
  (outside the strip, so its icons stay usable). Only the handle starts a resize; double-tap it
  for the default width. Keyboard: arrow keys resize, Enter/Home reset.
- Strip icons scale with the width (52–120 px): 20 px icons at the narrowest, 44 px at the
  widest; from 100 px the panel name shows under each icon. Buttons never get smaller than the
  44 px touch target.
- The width is saved per orientation in the layout (settings schema 5, migration 4 -> 5 sets the
  default); stored values are clamped, invalid ones fall back to the default. Reset layout also
  resets it. On a narrow screen the strips give way (down to 52 px) to keep the canvas minimum.

## [0.3.0] - 2026-12-02

Phase 2: drawing tools.

### Added
- Tools: Line (angle snap: 15° steps plus exact 1:1, 2:1, 1:2 pixel-art ratios), Curve (cubic
  Bezier; after the drag it stays pending with 4 handles to bend it; Commit / Enter / tool
  switch commits, Cancel / Esc / undo discards), Rectangle and Ellipse (outline or filled, from
  corner or centre, perfect square/circle; Zingl's integer ellipse), Contour (freehand filled
  shape), Polygon (tap vertices; tap the first one or Commit), Paint bucket (contiguous scanline
  fill or global, tolerance 0–255, 4/8-connectivity, sample all layers; in a worker on canvases
  over 512x512), Spray (radius, density; keeps spraying while held), Hand and Zoom (tap / drag
  zoom), Rectangle select (drag selects, tap deselects; Ctrl+A select all, Ctrl+D deselect).
- Eyedropper option: current layer or merged image (long-press uses it too).
- Ink modes: Simple (exact), Alpha compositing, Lock alpha, Shading (steps along a shade ramp
  set in the options bar: primary one step up, secondary one step down). Ink is computed from
  the stroke-start pixels, so overlapping stamps never blend or shade twice.
- Pixel-perfect mode (on by default, 1 px brushes, toolbar toggle, Shift+P): removes L-shaped
  doubles while drawing; optional strength "also even out steps" redraws nearly straight
  staircases with even steps when the stroke ends; per tool (Pencil, Eraser, Line, Curve).
- Line brush with angle (0–179°) next to square and round.
- "Tool options" panel (context toolbar, in the layout system, bottom zone by default): the
  options of the current tool, wrapping rows of 44 px controls, Commit/Cancel for pending
  shapes. Tool options are saved (settings schema 4, migration from 3).
- Selection outline (dashed) and selection-drag rectangle; curve/polygon handles on the canvas.
- Shortcuts: L line, Shift+L curve, U rectangle, Shift+U ellipse, O contour, Shift+O polygon,
  G bucket, Shift+S spray, H hand, Z zoom, M rectangle select, Shift+P pixel-perfect,
  Shift+F shape fill. New "Select" group in the shortcut help.

### Changed
- Every tool previews live while dragging (the preview is the final pixels), commits ONE undo
  step and is clipped to the selection; the bucket fill stops at the selection border.
- Brush size and shape moved from the Tools panel to the Tool options panel; the Tools panel is a
  grid of all tools (default width 104 px: two columns).
- Shape tools redraw once per pointer event instead of once per coalesced sample.
- No long-press eyedropper while Spray, Hand or Zoom is the current tool.
- Esc / Enter also cancel / commit a pending Curve or Polygon.

## [0.2.6] - 2026-12-02

### Changed
- Circle brush grows dot (1), 3-pixel plus (2), full 3x3 (3), then the circle masks (4+), so
  small round brushes step up smoothly. Square brush unchanged. Masks can now be wider than the
  nominal size (`Brush.span`); the hot spot stays at the centre for every size.
- The brush cursor outlines the exact brush mask (plus, circle) instead of a square box.

### Added
- Ctrl+wheel (Cmd+wheel on macOS) over the canvas changes the brush size by 1 per notch; the
  plain wheel still zooms. Buttons, [ ] keys and the wheel share one size step (1–64).

## [0.2.5] - 2026-12-02

### Added
- Action registry (`src/actions/registry.ts`): every user action is defined once (id, tr/en
  label, icon, default shortcut, handler, enabled state). Toolbar buttons and the one keyboard
  handler (`src/actions/keyboard.ts`) use it; tooltips show the shortcut ("Zoom in (+)").
- Shortcuts: + / = zoom in, - zoom out (view centre kept), Ctrl+0 fit, Ctrl+1 100%; Q previous
  tool (toggle); D default colors; Shift+[ / Shift+] brush size by 5; Tab hide/show all panels
  (restores the panels that were open); Alt+N new sprite; Ctrl+O open image or project;
  Ctrl+Shift+E export PNG; Alt+W close tab; Ctrl+PageUp / Ctrl+PageDown previous/next tab;
  Esc closes the top dialog or a panel overlay; Enter confirms dialogs; ? / F1 shortcut help.
- Temporary tool: holding a tool key (B, E, I) longer than 250 ms switches only until release
  (also restored when the window loses focus); a short press switches as before.
- "Keyboard shortcuts" dialog generated from the registry: grouped (Tools, View, Color, File,
  Edit), searchable, tr/en. Opened by ? / F1, the top bar keyboard button and Settings.

### Changed
- Existing shortcuts (B, E, I, X, [, ], hold Alt, Space pan, Ctrl+Z/Y, Ctrl+Shift+Z, Ctrl+',
  Ctrl+S) moved into the registry. [ ] match the physical key (Turkish Q); letters also match
  their physical key when the typed character is not a Latin letter; Cmd = Ctrl on macOS.
- No shortcut fires while an input, textarea or select has focus, or while a dialog is open
  (except Esc / Enter). Dialogs take focus when they open, so Enter never re-clicks the button
  that opened them. Tab only toggles panels when focus is not on a control reached by keyboard.
- Labels no longer contain shortcuts ("Pixel grid", "Save project file", "Eyedropper").

## [0.2.4] - 2026-12-02

### Added
- Project file `.pixelpad`: the lossless save format, so drawings never live only in browser
  storage. Same encoder as autosave (`src/storage/projectFormat.ts`), no second format.
- Top bar "Save project file" (Ctrl+S on desktop) and "Open project file". Encoding and
  decoding run in the storage worker with progress (shown for slow, large projects). Saving
  uses the system "Save as" picker where available (written to a temp file, the old file is
  replaced only on success), otherwise a download; plus "Share" (Android/iOS share sheet).
  File name = sanitized document name + `.pixelpad`.
- Open by file picker or drag and drop (desktop); dropped files are routed by their first
  bytes, so images still open as before. A project opens as a new tab with a new id.
- Tab marker (dot) while a document has changes not saved to a project file (autosave does not
  count). Settings → Project files: "Last saved to file: <date>" per open document.
- Reminder banner after 3 days of unsaved-to-file changes with "Save project file"; dismissible
  (per document, for this app run) and can be turned off in Settings.

### Changed
- Project schema 2 adds `fileStatus` (`savedAt`, `dirtySince`); migration 1 -> 2. Autosaves from
  0.2.3 with drawings are marked as not saved to a file.
- Opening validates the header first (magic, version: a newer file is refused before reading
  the body), then every length/offset, the 1 GB decompressed cap, 4096x4096 / 1000 frames /
  256 layers (new message "larger than this app allows") and a 256 MB file cap; projects needing
  more than 512 MB ask before opening. Errors show a project-specific message; tabs untouched.
- Settings schema 3 adds `fileReminder`; migration 2 -> 3.
- Worker RPC can report progress.

### Tests
- Unit: save -> open round trip pixel-identical (semi-transparent colors) keeping name, size,
  view and selection; frozen v1 file opens through the migration; frozen v2 file; newer version
  refused (header and body); fuzz (every truncation, bit flips, random bytes) only ever yields a
  FileError; limits; unsaved-to-file tracking, reminder timing, autosave of file status;
  settings v2 -> v3.
- Playwright: open semi.png, draw, Ctrl+S, download, open the file in a fresh browser profile:
  pixels, name, size and zoom identical; dropped newer/damaged/foreign files are refused.

## [0.2.3] - 2026-12-02

### Added
- Customizable layout (`src/ui/layout`, own code, no dependency). Panels (Tools, Color) live in
  dock zones left / right / bottom (stacked, or as tabs when there is no room) or float.
- "Edit layout" toggle in the top bar (off by default). Only in this mode can panels move or
  resize: headers and zone edges are highlighted, a hint is shown. Drag a header to a screen
  edge to dock (drop targets light up) or anywhere else to float; floating panels snap to edges,
  resize from their corner and are pulled back on screen after rotation or window resize.
- Splitters between zones and the canvas (44 px touch area, arrow keys; double-tap or Enter =
  default size). The canvas resizes live and keeps its zoom centre, with no empty frame.
- "Move to…" menu in each panel header (Left / Right / Bottom / Float), keyboard accessible:
  the alternative to dragging.
- Collapse any panel to its icon (works outside Edit layout too); the icon opens it as an
  overlay. A tap outside the overlay only closes it and never draws.
- Small screens: the canvas keeps at least half of the shorter screen side; panels shrink to
  their minimum, then the lowest-priority ones collapse to icons (not saved; they return when
  space comes back). Every panel stays reachable.
- Color panel: current colors are always visible; the "Color picker" section collapses (saved).
- Reset layout (with confirmation) in Edit layout mode; separate layouts for landscape and
  portrait.

### Changed
- Settings schema 2 adds `layouts` (per orientation) and `sections`; migration from schema 1.
  Layout changes are saved 300 ms after the last change (and when the page is hidden), never
  during a drag. Stored layouts are validated: unknown/duplicate/non-string ids dropped, lists
  capped, numbers clamped, missing panels re-added; invalid data gives the default layout.
- The top bar "show/hide colors" button is replaced by panel collapse.

### Tests
- Unit: layout reducer (dock, float, snap, resize clamps, collapse, reset), hostile layout JSON,
  off-screen floating panels, auto-collapse by priority, tabs, settings v1 -> v2 migration,
  frozen v2 file, debounced saving.
- Playwright (touch): drag Color right -> left and resize in Edit layout; header drag does
  nothing outside it; picker stays collapsed after reload; own layout per orientation (keyboard
  Move to…); overlay tap-outside never paints; floating panel swallows its events; small screen
  keeps the canvas minimum. Drawing is checked after every change.

## [0.2.2] - 2026-12-02

### Added
- Pixel grid on/off button in the top bar (Ctrl+' on desktop). On by default; the grid still
  appears only from 8x zoom.
- Hold to straighten (Pencil, Eraser; pen and finger): after a stroke has moved ~12 px, holding
  still (within ~6 px) for 500 ms replaces it with a straight Bresenham line from the stroke
  start. Keep moving to adjust the end point, lift to finish: one undo step, same brush,
  clipped to the selection. A short highlight (and a haptic tick on Android) marks the snap.
  A long-press without movement is still the eyedropper. Settings: on/off and hold time
  300–1000 ms.
- Shift+click (desktop) with Pencil/Eraser draws a straight line from the end of the previous
  stroke in the same document, with live preview while dragging; one undo step.
- Settings → "Check for updates": reads `version.json` (emitted by the build) without the HTTP
  cache; if a different version is deployed, Reload saves autosave first, then reloads past the
  cached page.
- Settings are now saved on the device (schema version 1): language, grid, hold-to-straighten
  and hold time. Missing or invalid values fall back to defaults; a file from a newer version
  is read but never overwritten.

### Tests
- Unit: exact Bresenham result after a snap, one undo step, selection clipping for lines,
  Shift line per document, hold timing (delay, stillness radius, mouse never, second finger),
  settings file v1 / corrupt / newer-version handling, version.json validation.
- Playwright: touch draw + hold 600 ms gives exactly the straight line; grid toggle at 16x
  (button, Ctrl+', remembered after reload); Shift line; update check (latest, newer, invalid,
  offline).

## [0.2.1] - 2026-12-02

### Fixed
- Color picker looked washed out and its colors did not match what the pencil draws on Android
  Chrome / Samsung Internet with forced (auto) dark mode, which recolors CSS backgrounds. The
  saturation/brightness square, hue bar, alpha bar (with its checkerboard), primary/secondary
  swatches and the top-bar swatch are now painted on canvas with exact pixel values
  (device-pixel-ratio aware, repainted only when the color or size changes).
- Picker thumbs: white ring with black edges inside and outside, visible on any color.

### Tests
- Playwright test in Chromium with forced dark mode samples screen pixels of the picker and
  swatches, and checks that a drawn pixel matches the swatch exactly.

## [0.2.0] - 2026-12-02 (Phase 1 complete)

### Added
- Tabs: several sprites open at once, each with its own undo history, selection and view.
- Open PNG, GIF, JPEG and WebP as new tabs (max 20 MB, 4096×4096, checked before decoding;
  decoded in a worker without premultiplication; clear error messages).
- Export PNG at 1x–64x (pixel replication, encoded in a worker from the pixel data, transparent
  background, safe file names), download or share.
- Autosave every 10 s and when the app goes to the background; all tabs restored after reload.
  Crash-safe two-slot saves, versioned project format (schema 1) with migrations.
  Storage usage and "protected from clean-up" status in Settings.
- Canvas Size: new width/height, keep ratio, 3×3 anchor; all layers, frames and the selection;
  one undo step; memory warning above 512 MB.
- Eyedropper: tool button, I key, hold Alt; touch long-press picks a color (when no pen is used).
- Selection mask foundation: per-document mask; Pencil and Eraser never change pixels outside it.
- Playwright end-to-end tests with real multi-touch and WebGL context loss, run in CI before deploy.

### Fixed
- Two browser tabs of the app could overwrite each other's autosave. Now only one tab saves
  (Web Locks); a second tab shows a clear notice, does not save, and takes over when the first
  tab closes.

### Changed
- "New sprite" opens a new tab instead of replacing the current sprite.

## [0.1.0] - Phase 1 part 1a

### Added
- Project scaffold: Vite, React, TypeScript (strict), Zustand, Vitest, ESLint, Prettier; strict CSP in production builds.
- Document model (sprite, layers, frames, cels) with exact RGBA pixel storage.
- WebGL2 canvas: sharp pixels at 1–64x zoom, checkerboard, pixel grid from 8x, fit to screen.
- Pencil and eraser, square or round brush 1–64 px, gap-free fast strokes.
- Undo/redo (buttons, Ctrl+Z / Ctrl+Shift+Z, 2-finger tap / 3-finger tap).
- Stylus support with palm rejection; 2-finger pan and pinch zoom; mouse wheel zoom, middle-mouse and Space+drag pan.
- Color panel: primary/secondary color, HSV picker, hex input, alpha slider, swap.
- New sprite dialog (16–256 presets, custom up to 4096×4096).
- English and Turkish UI; version shown in Settings.
- GitHub Actions: lint, type check, tests, build, audit and deploy to GitHub Pages.
