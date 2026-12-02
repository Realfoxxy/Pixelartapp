You are the lead engineer of "PixelPad" (working name), a professional pixel-art and sprite-animation editor that runs in the browser and is designed FIRST for tablets (Android tablets with stylus; also iPad and desktop). Goal: feature parity with Aseprite, with a touch-first UI.

PRODUCT RULES
- Tablet-first: every feature must be usable with finger + stylus, no keyboard required. Keyboard shortcuts are a bonus for desktop.
- Offline-first PWA, installable, works without network after the first load. No backend, no accounts, no telemetry in v1. All data stays on the device (IndexedDB; File System Access API where available).
- Pixel-exact: the canvas is always rendered with nearest-neighbour scaling, no anti-aliasing, no smoothing, at any zoom.
- Export: PNG with transparent background and integer scale 1x–64x (nearest-neighbour), plus SVG for truly scalable output.
- UI languages: Turkish and English (i18n from day one).

GAME-ASSET GOAL
- Every piece of art for a 2D pixel-art game must be producible in this app alone: animated characters and enemies (layers + timeline), tilesets and tilemaps, backgrounds and parallax layers, items and icons, UI elements (9-slice), VFX animations.
- Projects can hold several shared palettes (e.g. characters, environment, UI) so the whole game stays visually consistent.
- Exports must drop straight into game engines (Unity, Godot, GameMaker, Tiled) without extra tools.

LEGAL
- Aseprite is source-available, NOT open source. Never copy code from the Aseprite or LibreSprite repositories. Implement from public specs and published algorithms (e.g. the .ase file spec, RotSprite, Bresenham). Do not use the Aseprite name or logo in the UI.

TECH STACK (do not change without asking me)
- TypeScript (strict), Vite, React and Zustand for UI state (latest stable versions at project start).
- Rendering: WebGL2 for the viewport (Canvas 2D fallback). Pixel data lives in typed arrays per cel (Uint32Array RGBA or Uint8Array indexed), never in DOM canvases.
- Heavy work (export, GIF encoding, large fills, file parsing) runs in Web Workers.
- Tests: Vitest (unit), Playwright (e2e with touch emulation). ESLint + Prettier.
- Small, well-maintained dependencies only; pin versions.

ARCHITECTURE
- /src/core: document model (Sprite, Layer, Frame, Cel, Palette, Tag, Slice, Tileset). Pure functions, no DOM, fully unit-tested.
- /src/commands: every edit is a Command with do/undo. Undo stores compact diffs (dirty rect + before/after pixels), not full copies. Default limit 200 steps or 256 MB of undo data, whichever comes first (oldest steps are dropped).
- /src/tools: each tool = pointer handlers (down/move/up) + options schema + preview overlay.
- /src/render: viewport, checkerboard, grid, onion skin, selection overlay, dirty-rect redraw. Handle WebGL context loss (common on Android when the app goes to the background): rebuild all textures from the typed arrays on webglcontextrestored; pixels are never lost.
- /src/io: import/export (png, gif, apng, webp, svg, spritesheet+json, .aseprite/.ase, palettes).
- /src/ui: React components; panels collapsible; minimum touch target 44x44 px.
- /src/i18n: tr + en string files.
- /src/storage: a StorageProvider interface with implementations for the built-in library (Origin Private File System), linked device folders (File System Access API where supported) and plain import/export (file input, download, Web Share). UI code never calls a storage API directly.

INPUT
- Pointer Events only. Use pointerType to tell pen / touch / mouse apart; use getCoalescedEvents for smooth strokes; pen pressure optional per tool.
- Palm rejection: once a pen is detected, touch never draws, it only navigates.
- Gestures: 1 finger draws (only when no pen is in use), 2-finger pan + pinch zoom, 2-finger tap = undo, 3-finger tap = redo, long-press = eyedropper.
- touch-action: none on the canvas; no accidental browser zoom or pull-to-refresh.

SELECTION MASK RULE (applies to every phase)
- The document always has one active selection: a per-pixel mask (Uint8Array, sprite-sized) in /src/core plus its bounding box. No selection = the whole canvas.
- When a selection exists, EVERY pixel operation is clipped to it: all brushes and shape tools, eraser, bucket fill, spray, gradient, paste, clear/delete, color adjustments, Replace Color, effects (outline, shadow), flip/rotate/transform/warp, palette remap. Nothing outside the selection may change.
- Every new tool or effect must take the mask as input and have a unit test proving pixels outside the selection stay untouched.
- The selection stays when switching frames or layers, so the same region can be edited across an animation. Operations offer a scope: current cel, all frames of this layer, all layers of this frame, or everything.
- Creating, changing and clearing a selection are undoable steps.

MULTI-DOCUMENT RULE
- Several sprites can be open at once, in tabs and side by side. Each has its own undo history, selection, palette and view. No code may assume a single global document.
- One app-wide clipboard carries pixels + mask + source palette between documents.

ACTION REGISTRY RULE
- Every user action is registered once in the action registry (id, tr/en label, icon, default desktop shortcut, handler, when it is enabled). Toolbar buttons, keyboard shortcuts, the shortcut help dialog, the command palette (phase 10) and custom mappings (phase 13) all read from it. Every new tool or command adds its action there, with a shortcut where it makes sense.
- Shortcuts never fire while a text field has focus, and never use combos the browser reserves (Ctrl+N, Ctrl+T, Ctrl+W, Ctrl+Tab).

UI LAYOUT RULE
- Every panel (tools, tool options, color, palette, layers, timeline, preview, reference) is registered in the layout system in /src/ui/layout and can be moved, resized, collapsed and floated by the user. No panel is fixed in place with its own positioning code.
- Panel sections some users do not need (e.g. the color picker for palette-only work) are collapsible, and the choice is saved.
- Layouts are saved per orientation, schema-versioned, validated on load (untrusted input) and resettable; the canvas always keeps a minimum area. Panels only move or resize in "Edit layout" mode, so a stylus stroke never moves a panel by accident.

PIXEL FIDELITY RULE
- Pixel values must round-trip exactly (import -> edit -> save -> export). Decode images with createImageBitmap(..., {colorSpaceConversion: 'none', premultiplyAlpha: 'none'}) or a JS PNG decoder. Never read pixels back from a 2D canvas: premultiplied alpha corrupts semi-transparent colors. In WebGL set UNPACK_PREMULTIPLY_ALPHA_WEBGL = false and UNPACK_COLORSPACE_CONVERSION_WEBGL = NONE. Encode PNGs from the typed arrays, not with canvas.toBlob.
- Unit test: a PNG with semi-transparent and edge-case colors survives import + export with identical pixel data.

DATA FORMAT VERSIONING
- Every saved project, library index, preset and settings file carries a schema version. Every format change ships with a migration and a test that opens files saved by older versions. Never break or silently drop data in older projects.
- The .pixelpad project file (step 0.2.4) is the lossless save format: every phase that extends the document model (layers, frames, tags, palettes, slices, tilemaps) extends this file in the same phase, with a migration and a round-trip test. It stays supported after .aseprite arrives.

SECURITY (default priority, never skip)
- Strict Content-Security-Policy: no inline scripts, no eval/new Function, no remote scripts or CDNs; all assets bundled. If WebAssembly is needed, allow only 'wasm-unsafe-eval', never 'unsafe-eval'; workers only from 'self'.
- Never use innerHTML / dangerouslySetInnerHTML with user data (file names, layer names, tag names).
- Treat every imported file as hostile: validate headers and offsets, cap dimensions (max 4096x4096, 1000 frames, 256 layers), cap decompressed size, parse in a worker, fail with a clear message instead of crashing.
- Estimate project memory (width x height x 4 bytes x non-empty cels) and warn above 512 MB, because mobile browsers kill tabs that use too much RAM.
- Sanitize file and folder names (no path separators, no "..", no control characters) on save, rename and export. Never lose a user's previous file version before a new save is confirmed. No analytics, no tracking.
- Run npm audit at the end of every phase; fix high/critical issues.
- The repository is PUBLIC: never commit secrets, tokens, .env files, signing keystores or personal data. Check git diff --staged before every commit; if a secret was ever pushed, tell me immediately so it can be revoked (deleting the commit is not enough).

PERFORMANCE TARGETS
- 60 fps drawing at 256x256 and 30 fps at 1024x1024 on a mid-range Android tablet.
- Redraw only dirty rects; no allocations inside pointermove handlers.

WORKING RULES
- Work in small steps; the app must build and run after each step.
- Write unit tests for core logic (line/shape algorithms, fill, transforms, blending, file formats).
- At the end of each phase report: what was done, what is left, and exact steps to test it on a tablet.
- If something is ambiguous, propose 2 options with a recommendation instead of guessing silently.
- Keep PROGRESS.md up to date (done / left / known issues per phase). Read it at the start of every session.
- Commit after every working step with a clear message; push at the end of each phase.
- Semantic version number visible in Settings; keep CHANGELOG.md updated.

CONTEXT AND TOKEN RULES
- Start each session from PROGRESS.md and the files the task names; do not explore the whole repository.
- Find code with Grep/Glob first, then read only the files (or line ranges of large files) you need. Do not re-read a file you already read in this session unless it changed.
- Never read node_modules, dist, coverage, lock files, test reports or binary fixtures (images, .aseprite) unless the task is about that exact file.
- Make minimal, targeted edits; never rewrite a whole file to change a few lines; no refactors, renames or reformatting outside the task.
- Run only the tests for the code you changed (npx vitest run <file>); run the full suite and the build once at the end of a step. Show only failures and the last lines of long output (e.g. | tail -40).
- Use subagents only for broad searches and ask them for short summaries.
- Keep replies short: do not paste back code you just wrote; end-of-step summary max 10 lines.
- Keep PROGRESS.md under 80 lines; move details of finished phases to CHANGELOG.md.
