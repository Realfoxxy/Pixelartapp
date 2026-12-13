# PixelPad — Progress

Read this file at the start of every session. Keep it up to date: done / left / known issues per phase.

| Phase | Title | Status | Notes |
|-------|-------|--------|-------|
| 1 | Core canvas | done (v0.2.6) | Incl. customizable layout, .pixelpad project file, keyboard shortcuts. Details in CHANGELOG. Not yet verified on a real tablet |
| 2 | Drawing tools | done (v0.3.0); step 0.2.7 side strip (v0.3.1), 0.2.8 Classic theme (v0.3.2, starting theme since v0.3.3) | All tools, ink modes, pixel-perfect, tool options panel. Not yet verified on a real tablet |
| 3 | Color and palettes | done (v0.4.0); step 0.4.1 pinch zoom, Alt+wheel brush size (v0.4.1) | Color modes, palettes, library, palette files, extraction, remap, adjustments. Not yet verified on a real tablet |
| 4 | Layers | done (v0.5.0); step 0.5.1 usability pass (v0.5.1) | Panel, groups, reference/background layers, 19 blend modes (GPU = CPU), layer ops, schema 4. 0.5.1: clipped dock fix, per-tool options, new default layout. Not yet verified on a real tablet |
| 5 | Animation | done (v0.6.0) | Layers + Timeline panel, frames, linked/empty cels, tags, playback, onion skin, preview, 4 color scopes, project schema 5. Reference layers never change blending. Not yet verified on a real tablet |
| 6 | Selection and transform | done (v0.7.0); security audit (v0.7.1) | Select tool (6 methods, 4 modes), modify, quick mask, saved selections (schema 6), Move, Transform (RotSprite, skew, perspective, warp, bend), clipboard, canvas flip/rotate/crop/trim, mask audit. Not yet verified on a real tablet |
| 7 | Advanced drawing | not started | |
| 8A | Files and documents | not started | |
| 8B | Export | not started | |
| 9 | Tablet UX/PWA/Android | not started | |
| 10 | Tilemaps and slices | not started | |
| 11 | Game-developer tools | not started | |
| 12 | Workflow and sharing | not started | |
| 13 | Extras | not started | |

## Known issues

- CSP `frame-ancestors` cannot be set in a meta tag and GitHub Pages cannot send headers, so the app can be framed by other sites (low risk: no accounts, no data leaves the device).
- Browsers without the Web Locks API (older than Chrome 69 / Safari 15.4 / Firefox 96) cannot detect a second app tab; there both tabs would autosave.
- When the autosave-owning tab closes, its last ≤10 s of edits may be lost if the final save is cut off by the close (unchanged from before).
- Undo history is not saved (only the document is restored after reload). Autosave needs OPFS sync access handles (Chrome/Edge 108+, Safari 16.4+, Firefox 111+); Firefox private windows: autosave off (shown in Settings).
- Animated GIF/WebP open as the first frame only (frames in Phase 8A). GIF/JPEG/WebP need WebGL2 in workers (OffscreenCanvas); PNG always works.
- Transform: selections over 256x256 preview rotations with nearest (RotSprite on Apply, in the worker); over 512x512 RotSprite falls back to nearest (with a message). Reference layers keep their place on canvas flip/rotate/crop. Flatten-with-selection unlinks the linked cels it changes. System clipboard: Firefox and some Android browsers cannot read images (use the browser's paste menu or open the PNG).
- Built-in library: Endesga 64, AAP-64 and NES are not bundled (exact values could not be verified offline); import their Lospec .hex. Artist palettes (Sweetie 16, Endesga 32, Resurrect 64) have no formal licence text (shown as such); confirm before a commercial release.
- Recent colors list is shared by all documents. Frames reorder via Move earlier/later (menu, Alt+, / Alt+.), not by dragging headers.
- A reference layer is drawn under the image (bottom of the stack) or over it, never between layers. GPU composite: 3 sprite-sized textures (+2 per group depth, +1 per onion frame): ~200 MB GPU at 4096x4096. Identical unlinked cels are stored once in files, not in RAM. Preview panel composites on the CPU (slow above ~1024² while playing).
- Collapsing a group is view state, not an undo step. While a slider or select has focus, single-key shortcuts do not fire (text-field rule).
- Indexed: a palette without a transparent entry maps erased pixels to its nearest color; switching to a shorter palette shows indices past its end as transparent (indices kept).
- Spray, Hand, Zoom: no touch long-press eyedropper (a still finger sprays / navigates). Move/Select/Transform keep it: a finger moving < 10 px in 500 ms (a slow 1 px nudge) turns into the eyedropper and cancels the move (0.7.1; open question).
- Tabs only; side-by-side documents later (Phase 9). No Canvas 2D fallback yet: browsers without WebGL2 show an error message. Pen pressure is not used yet. No service worker yet: not usable offline (Phase 9). The Phase 9 service worker must cache same-origin files only and fetch index.html/version.json network-first, so an update is never stuck behind an old cache (0.7.1 audit).
- The dev server (`npm run dev`) runs without the CSP; only the production build has it.
- Layout: a panel dropped on a zone is added at its end; no reordering inside a zone yet.
- Download fallback (no "Save as" picker, e.g. Firefox, Android) counts as saved once the download starts; the app cannot confirm the user kept it.
- Reminder banner dismissal lasts for the current app run only (returns after a reload, as a banner).
- Ctrl+1, Ctrl+PageUp/PageDown: in a normal Chrome tab the browser may switch tabs first; they work in the installed app window.

## Decisions

- TypeScript 6.0.3, not 7.0.2: typescript-eslint 8.74 supports TS < 6.1 only. Revisit when it supports 7.
- Strict CSP: meta tag in the production build only; `scripts/check-csp.mjs` checks every build. CI: actions pinned to commit SHAs; only the deploy job may write.
- Pixels: Uint32 little-endian (memory bytes R,G,B,A), straight alpha. Only `src/core/color.ts` packs/unpacks.
- Ink: Simple = exact replace (old Pencil behaviour), Alpha = source-over, Lock alpha, Shading. Ink is computed from the stroke-start snapshot (`Painter` in `src/core/painter.ts`), so a pixel painted twice in one stroke changes once.
- Tools redraw whole shapes from the stroke snapshot on every move (preview = final pixels, one undo step). Curve/Polygon stay pending via `session.pendingEdit`; undo/Esc cancels, Enter/tool or tab switch commits.
- Pixel-perfect applies only to 1 px brushes. "Even out steps" = greedy runs within 1 px of their chord redrawn with even step lengths, at stroke end (Pencil) or live (Line/Curve). Line snap: 2:1 / 1:2 lines span whole steps (2k x k px), so steps are exactly even.
- Bucket fills on release (so a long-press can still cancel it); worker above 512x512 px; stale worker results are dropped. Export output capped at 16384 px per side; eyedropper samples the visible (composited) image; long-press disabled once a pen is seen.
- Classic is a grey and beige theme option; the canvas is never themed. `data-theme` on `<html>`; Classic rules use only tokens, which `theme.test.ts` checks for WCAG AA and "no blue" (0.3.2). Since 0.3.3 Classic is the starting theme (schema 7 switches everyone once); the old look is "Dark" (id `default`).
- Side strip width scales its icons: one width per orientation (`Layout.stripWidth`, 52–120 px, settings schema 5); `stripMetrics()` maps width to button/icon size, labels from 100 px. Handle only in Edit layout mode (UI LAYOUT RULE). Released as 0.3.1, not 0.2.7 (versions never go down).
- Zoom is an integer 1–64x; each sprite pixel is round(zoom × devicePixelRatio) device pixels, so pixels stay equal-sized on fractional DPR. An opened .pixelpad gets a new document id (never clashes with an open tab or its autosave). "Unsaved to file" = `dirtySince` set; any change (incl. undo) sets it, only a confirmed save of that exact content clears it.
- Gestures: a 2nd finger within 300 ms of a 1-finger stroke cancels it (pixels restored, no undo step); later it commits it. Taps count only if ≤ 300 ms and ≤ 10 CSS px movement.
- Extra folders: `src/state` (Zustand stores, DocumentSession per open document), `src/input` (pointer/gesture controller, DOM-free and unit-tested). Markdown is excluded from Prettier so CLAUDE.md stays verbatim. e2e: `npm run test:e2e` builds `--mode e2e` (adds read-only `window.__pixelpad`, never in production) and runs Playwright with CDP multi-touch.
- PNG codec is our own (W3C spec) on CompressionStream/DecompressionStream: exact values, no canvas. GIF/JPEG/WebP: createImageBitmap (no premultiply/colour conversion) + WebGL2 readPixels in the IO worker.
- Autosave: OPFS `autosave/<docId>/project.{a,b}` + `autosave/workspace.{a,b}`; two slots, CRC + sequence, newest valid wins (no renames). Every stored doc is restored (never dropped).
- Project format (autosave and `.pixelpad` share it, lossless, extended by every model change): header + zlib(JSON + blobs); MIGRATIONS[n] upgrades n→n+1; schema 5 since 0.6.0 (tags, onion, cel `link`, empty cels not stored, identical blobs once); frozen v1–v5 files.
- One autosave writer: Web Locks lock `pixelpad-autosave` held for the page's life. A second tab neither restores nor saves (notice + Settings say so) and takes over when the owner closes.
- UI that shows user colors is drawn on canvas, because forced dark mode recolors CSS. The forced-dark e2e test runs full Chromium (`channel: 'chromium'`): the headless shell ignores `WebContentsForceDark`.
- All panels go through the layout system - UI LAYOUT RULE. Own code (dockview / flexlayout-react: larger than the feature, weak touch). Layouts in settings schema 2; auto-collapse is derived at render, never saved. Edit layout mode is not saved (always starts off).
- Settings: localStorage `pixelpad.settings` behind `SettingsStorage` (synchronous, applies before first render); schema 10 since 0.6.0 (color scopes cel / layer frames / frame layers / all).
- A second finger during a hold-to-straighten (held or snapped) commits the stroke like any other stroke (> 300 ms in); it never cancels. Phase 13 QuickShape (extends hold-to-straighten) will use a second finger to constrain shapes, so it must not cancel strokes. Manual update check in Settings until the Phase 9 service worker.
- All actions go through the action registry (`src/actions/registry.ts`, ACTION REGISTRY RULE); `src/actions/keyboard.ts` is the one keydown handler (DOM-free, unit-tested). Extra folder `src/actions`.
- Shortcut keys: [ ] by physical key (e.code); + and - by the typed character, because on a Turkish Q keyboard the physical US "=" key types "-" (e.code would make "-" zoom in). Numpad +/- by code. Letters by character, with physical-key fallback for non-Latin output.
- Tab (full canvas) collapses all panels to their icons (still reachable by touch) instead of hiding them; the panels open before are restored by the next Tab (not saved across reloads). Ctrl+O opens images and project files in one picker; the top bar keeps separate "Open image" / "Open project file" buttons.
- Palettes live in the sprite (`Sprite.palettes`, `activePalette`, `paletteLock`); max 64 palettes, 256 colors. Indexed images keep `indices` (Uint8Array, source of truth) beside their RGBA pixels, which always equal the active palette's colors, so tools and renderer stay RGBA. Strokes conform at finish (`StrokeRecorder.finish(label, conform)`), the undo step stores index diffs too.
- Palette edits are `PaletteCommand` (index remap via `indexMapFor`, pixels keep their color); mode conversion and remap are `SpriteColorCommand` (structural). Palette lock is a document preference, not an undo step. Palette swatch selection is UI state (`paletteUiStore`).
- Palette is its own panel since 0.5.1 (current colors + Swap in its header); the Color panel holds picker + sliders. Swatches: one canvas, 44 px (compact 32 px option). Pasted .hex text (≤ 64 KB) is parsed on the main thread; files and images in the IO worker. Extraction downsizes to ≤ 65 536 px by nearest sampling (keeps exact colors); k-means uses k-means++ with a fixed seed (same result every time).
- Circle brush grows dot, plus, 3x3, then circle; Ctrl+wheel / trackpad pinch = zoom; Alt+wheel = brush size (0.4.1; `src/input/wheel.ts`: 40 px per step, max one step per event). One shared size step (`stepBrushSize` in `src/core/brush.ts`). The cursor shows the mask (bit-packed uniform, max 64x64).
- Layers (0.5.0): flat `Sprite.layers` (bottom first) + `parentId`; a group's subtree is the contiguous run below it (`core/layers.ts` checks it on load). Drawable cels stay sprite-sized at (0,0); reference images live on the layer (RGBA, ≤ 1 MP from Extract), not in cels. Layer ops are `LayerCommand` (before/after layer state; images replaced, never edited in place).
- Blending: W3C formulas (opaque backdrop = Aseprite-equivalent), integer math in `core/blend.ts` mirrored in `COMPOSITE_SHADER`; both run the same `compositePlan`. The first full-opacity layer of a chain is copied verbatim (single layers round-trip exactly).
- Reference layers are dragged with any editing tool (they are never drawn on); Merge down with a selection moves only the selected pixels and keeps the upper layer.
- Each tool keeps its own options (0.5.1, `src/tools/toolSettings.ts`, settings `tools: { shared, tools }`): size, shape, ink, pixel-perfect, fill, bucket, spray, eyedropper per tool; shading ramp and color scope shared. Size keys/wheel act on the active tool (Alt eyedropper: the tool before Alt).
- Default layout: palette+color left, tools right, layers/timeline bottom (0.5.1). Side docks full height, bottom dock between them (Phase 5 Layers + Timeline), one-row top zone for bar panels; safe-area insets only on the app shell. Old-default layouts migrate; customized ones are kept + Settings offer.
- Timeline (0.6.0): empty cel = no map entry; linked cels share one PixelImage; every frame/cel/tag op is a LayerCommand (layer state now holds frames, tags, active frame). Drawing on an empty cel creates it in the stroke's undo step. Playback: pure `Player` (accumulated time, exact durations) fed by rAF + performance.now; drawing stops it; plays the tag around the active frame.
- Reference layers are view-only overlays: the GPU composite is always the export plan (screen = export); a reference at the bottom is drawn under the image, any other over it.
- Selection/transform (0.7.0): one tool per Select method (own options) behind one button; floating pixels are shown in their layer's composite slot (screen = result) and applied as one step (pixels + selection); quick mask has its own undo history; a transform is the pending edit (Enter/Esc/Undo). T / Ctrl+I avoid browser-reserved Ctrl+T / Ctrl+Shift+I. Project schema 6, settings schema 11.
