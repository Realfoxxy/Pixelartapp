import { defineConfig, devices } from '@playwright/test';

const PORT = 4174;

/**
 * End-to-end tests against the production-like `e2e` build (strict CSP included, plus the
 * read-only window.__pixelpad probe that only exists in that mode).
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}/Pixelartapp/`,
    trace: 'off',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'tablet-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npm run build:e2e && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/Pixelartapp/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
