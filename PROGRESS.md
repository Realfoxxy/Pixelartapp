# PixelPad — Progress

Read this file at the start of every session. Keep it up to date: done / left / known issues per phase.

| Phase | Title | Status | Notes |
|-------|-------|--------|-------|
| 1 | Core canvas | in progress | 1a done (items 1–7 + CI/Pages). 1b left: 8 export PNG, 9 autosave, 10 selection mask, 12 multi-document tabs, 13 open image, Playwright e2e |
| 2 | Drawing tools | not started | |
| 3 | Color and palettes | not started | |
| 4 | Layers | not started | |
| 5 | Animation | not started | |
| 6 | Selection and transform | not started | |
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
- No autosave yet (1b): reloading or "New sprite" loses the current drawing.
- Only one document at a time (tabs in 1b).
- No Canvas 2D fallback yet: browsers without WebGL2 show an error message.
- Pen pressure is not used yet.
- No service worker yet: not usable offline (Phase 9).
- The dev server (`npm run dev`) runs without the CSP; only the production build has it.

## Decisions

- TypeScript 6.0.3, not 7.0.2: typescript-eslint 8.74 supports TS < 6.1 only. Revisit when it supports 7.
- Strict CSP is a meta tag injected into the production build only; `scripts/check-csp.mjs` runs after every build and fails on a missing CSP, inline script/style, eval or a wrong base path.
- Pixels: Uint32 little-endian (memory bytes R,G,B,A), straight alpha. Only `src/core/color.ts` packs/unpacks.
- Pencil writes the color exactly (replace, no alpha blending). Blend modes to be decided in Phase 2.
- Zoom is an integer 1–64x; each sprite pixel is round(zoom × devicePixelRatio) device pixels, so pixels stay equal-sized on fractional DPR.
- Gestures: a 2nd finger within 300 ms of a 1-finger stroke cancels it (pixels restored, no undo step); later it commits it. Taps count only if ≤ 300 ms and ≤ 10 CSS px movement.
- Checkerboard squares are whole sprite pixels (≥ 8 CSS px), aligned with the grid.
- Extra folders: `src/state` (Zustand stores, DocumentSession per open document), `src/input` (pointer/gesture controller, DOM-free and unit-tested).
- Markdown files are excluded from Prettier so CLAUDE.md stays verbatim.
- CI: actions pinned to commit SHAs; workflow is read-only, only the deploy job gets `pages: write` + `id-token: write`.
