import { defineConfig } from '@playwright/test';

// Offline support's own tests (add-offline-support), against dist-offline/ (npm run build:offline). They stand apart from
// playwright.config.ts because no other build has a service worker. The server is stopped by a test, so one worker runs.
export default defineConfig({
  testDir: 'tests/offline',
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: { trace: 'off', viewport: { width: 360, height: 740 } },
});
