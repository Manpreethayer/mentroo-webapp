import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests in real browsers against the running local stack (`pnpm stack:up` and
 * `pnpm dev`): sign-in by email code (read from the local mail inbox), boards with two and three
 * people, PDFs, calls (with Chromium's fake camera and microphone). See e2e/README.md.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // One shared stack: tests run one at a time.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
    trace: 'retain-on-failure',
    permissions: ['camera', 'microphone'],
    launchOptions: {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, grepInvert: /@phone/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], permissions: [], launchOptions: { args: [] } },
      grep: /@webkit/,
    },
  ],
});
