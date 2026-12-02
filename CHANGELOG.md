# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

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
