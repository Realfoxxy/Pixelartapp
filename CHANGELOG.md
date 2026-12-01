# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] - unreleased (Phase 1 in progress)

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
