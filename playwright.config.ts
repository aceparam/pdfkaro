import { existsSync } from 'node:fs';
import { defineConfig, devices, firefox } from '@playwright/test';

// The Content Security Policy checks (csp.spec.ts) also run in Firefox. This project has no grepInvert, so
// csp.spec.ts's @desktop tests (the tag on every page) run in it too, by intent. PDF.js's bounds (thumbnail-cap.spec.ts)
// run in it as well, where PDF.js decodes pictures with its own decoders, and the early listing estimate
// (listing-estimate.spec.ts), where the browser's own decompressor differs. CI installs Firefox; elsewhere it
// runs only where it is installed, so a machine with Chromium alone still runs every other test.
// WebKit is not run (owner, 22 Nov 2026): Playwright's WebKit does not report a worker started inside a worker
// (CI run 44998603164), so the policy in PDF.js's worker is checked by hand in Safari instead (issue #7).
const firefoxHere = Boolean(process.env.CI) || existsSync(firefox.executablePath());
const otherEngines = [{ name: 'firefox', browser: firefox, device: devices['Desktop Firefox'] }]
  .filter(() => firefoxHere)
  .map(({ name, device }) => ({ name, use: { ...device, viewport: { width: 1280, height: 800 } }, testMatch: /(csp|thumbnail-cap|listing-estimate)\.spec\.ts/ }));

// The port the built site is served on: 4321 by default, which must equal the origin a build with no SITE_ORIGIN writes
// (defaultOrigin in src/site.ts). To run on another port, build with SITE_ORIGIN=http://localhost:<port> and set
// E2E_PORT to the same port.
const port = process.env.E2E_PORT ?? '4321';
const origin = `http://localhost:${port}`;

// The harness build (add-page-placement, design decision 9): the test pages of shared pieces no published page uses yet,
// served from dist-harness/ on a port of their own, tested in their own projects. In CI it is always built first;
// elsewhere its projects and server run only where dist-harness/ has been built.
const harnessPort = process.env.HARNESS_PORT ?? '4392';
const harnessOrigin = `http://localhost:${harnessPort}`;
const harnessHere = Boolean(process.env.CI) || existsSync('dist-harness');
const harnessProjects = harnessHere
  ? [
      // Phone with touch, desktop with a mouse and keyboard, in Chromium.
      { name: 'harness-phone', use: { baseURL: harnessOrigin, viewport: { width: 360, height: 740 }, hasTouch: true }, testMatch: /harness\/placement(-kinds|-pictures)?\.spec\.ts/, grepInvert: /@desktop/ },
      { name: 'harness-desktop', use: { baseURL: harnessOrigin, viewport: { width: 1280, height: 800 } }, testMatch: /harness\/placement(-kinds|-pictures)?\.spec\.ts/ },
      // The pointer and keyboard cases also in Firefox, as the policy checks are.
      ...(firefoxHere ? [{ name: 'harness-firefox', use: { ...devices['Desktop Firefox'], baseURL: harnessOrigin, viewport: { width: 1280, height: 800 } }, testMatch: /harness\/placement(-kinds|-pictures)?\.spec\.ts/, grep: /@pointer|@keyboard/ }] : []),
      // The timing check, at phone size, once the others are done, as the main performance project.
      { name: 'harness-performance', use: { baseURL: harnessOrigin, viewport: { width: 360, height: 740 }, hasTouch: true }, testMatch: /harness\/performance\.spec\.ts/, dependencies: ['harness-phone', 'harness-desktop'] },
    ]
  : [];

// End-to-end tests run against the built site, at a phone width and a desktop width.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    // Must equal defaultOrigin in src/site.ts, the origin a build with no SITE_ORIGIN writes into its
    // canonical tags, so the end-to-end tests can check that each canonical is the address shown.
    baseURL: origin,
    trace: 'off',
  },
  projects: [
    // Tests tagged @desktop need a mouse or need to run only once.
    { name: 'phone', use: { viewport: { width: 360, height: 740 } }, grepInvert: /@desktop/, testIgnore: [/performance\.spec\.ts/, /harness\//] },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } }, testIgnore: [/performance\.spec\.ts/, /harness\//] },
    // Timing checks run last, at phone size, once the other projects are done, so no other browser competes for the machine.
    { name: 'performance', use: { viewport: { width: 360, height: 740 } }, testMatch: /^(?!.*harness).*performance\.spec\.ts$/, dependencies: ['phone', 'desktop'] },
    ...otherEngines,
    ...harnessProjects,
  ],
  webServer: [
    {
      command: `npm run preview -- --port ${port} --ignore-lock`,
      url: origin,
      reuseExistingServer: !process.env.CI,
      env: { ASTRO_TELEMETRY_DISABLED: '1' },
    },
    ...(harnessHere
      ? [
          {
            command: `npm run preview -- --port ${harnessPort} --ignore-lock`,
            url: `${harnessOrigin}/harness-placement`,
            reuseExistingServer: !process.env.CI,
            env: { ASTRO_TELEMETRY_DISABLED: '1', PDFKARO_HARNESS: '1' },
          },
        ]
      : []),
  ],
});
