import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

// Plays whole runs of the built game and writes play-report/. Run it with `npm run play`. Not part of
// `npm run e2e`: a run takes as long as a person's.
export default defineConfig({
  ...base,
  testDir: './e2e/play',
  testMatch: /\.play\.ts$/,
  testIgnore: [],
  retries: 0,
  workers: 1,
  timeout: 240_000,
  globalSetup: './e2e/play/setup.ts',
  globalTeardown: './e2e/play/teardown.ts',
  use: { ...base.use, trace: 'off' },
  // The build that players get, and not the dev server that the smoke uses.
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
