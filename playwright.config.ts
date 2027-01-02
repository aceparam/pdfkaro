import { existsSync } from 'node:fs';
import { defineConfig, devices, firefox, type Project } from '@playwright/test';
import { allToolsOrigin } from './src/site';

// The Content Security Policy checks (csp.spec.ts) also run in Firefox. This project has no grepInvert, so
// csp.spec.ts's @desktop tests (the tag on every page) run in it too, by intent. PDF.js's bounds (thumbnail-cap.spec.ts)
// run in it as well, where PDF.js decodes pictures with its own decoders, and the early listing estimate
// (listing-estimate.spec.ts) and the shared PNG step (png-passthrough.spec.ts), where the browser's own decompressor
// differs. CI installs Firefox; elsewhere it
// runs only where it is installed, so a machine with Chromium alone still runs every other test.
// WebKit is not run (owner, 22 Nov 2026): Playwright's WebKit does not report a worker started inside a worker
// (CI run 44998603164), so the policy in PDF.js's worker is checked by hand in Safari instead (issue #7).
const firefoxHere = Boolean(process.env.CI) || existsSync(firefox.executablePath());
const firefoxMatch = /(csp|thumbnail-cap|listing-estimate|png-passthrough|opening|cloudflare)\.spec\.ts/;

// Two builds (hold-phase-2-tools): the published build in dist/, with no held tool, and the full test build in dist-all/,
// every declared tool (npm run build:all). A test of a held tool's page carries the tag @held, read from the registry
// (heldTag in tests/e2e/pages.ts), and runs only in the all-* projects, against dist-all/; every other test runs only in
// the published build's projects, so each test runs in exactly one build. `metadata.build` tells a test which build it
// is reading. In CI the full build always exists; elsewhere its projects and server run only where dist-all/ is built.
const full = { build: 'all' };
// E2E_ALL_TOOLS=1 with E2E_HOST=cloudflare: the upload holds every tool (build:cloudflare -- --all-tools), so every test
// runs on it, held tools' tests included, but those tagged @launch, which hold only while held tools are left out.
const uploadHoldsAll = process.env.E2E_HOST === 'cloudflare' && process.env.E2E_ALL_TOOLS === '1';
const published = uploadHoldsAll ? full : { build: 'published' };
const heldTests = uploadHoldsAll ? [/@launch/] : [/@held/];
const allPort = process.env.ALL_PORT ?? new URL(allToolsOrigin).port;
const allOrigin = `http://localhost:${allPort}`;

// E2E_HOST=cloudflare tests the upload for Cloudflare Pages itself (npm run build:cloudflare, dist-cloudflare/), served by
// scripts/serve-pages.mjs in the published build's place, with every published test; the full and harness builds are not
// uploaded, so their projects stay out. cloudflare.spec.ts runs only then.
if (process.env.E2E_HOST !== undefined && process.env.E2E_HOST !== 'cloudflare') throw new Error(`E2E_HOST must be unset or "cloudflare", not "${process.env.E2E_HOST}".`);
const onCloudflare = process.env.E2E_HOST === 'cloudflare';
const hostOnly = onCloudflare ? [] : [/cloudflare\.spec\.ts/];
const allHere = !onCloudflare && (Boolean(process.env.CI) || existsSync('dist-all'));

const otherEngines = [{ name: 'firefox', browser: firefox, device: devices['Desktop Firefox'] }]
  .filter(() => firefoxHere)
  .map(({ name, device }) => ({ name, use: { ...device, viewport: { width: 1280, height: 800 } }, testMatch: firefoxMatch, testIgnore: hostOnly, grepInvert: heldTests, metadata: published }));

const allProjects = allHere
  ? [
      { name: 'all-phone', use: { baseURL: allOrigin, viewport: { width: 360, height: 740 } }, grep: /@held/, grepInvert: /@desktop/, testIgnore: [/performance\.spec\.ts/, /harness\//, ...hostOnly], metadata: full },
      { name: 'all-desktop', use: { baseURL: allOrigin, viewport: { width: 1280, height: 800 } }, grep: /@held/, testIgnore: [/performance\.spec\.ts/, /harness\//, ...hostOnly], metadata: full },
      ...(firefoxHere
        ? [{ name: 'all-firefox', use: { ...devices['Desktop Firefox'], baseURL: allOrigin, viewport: { width: 1280, height: 800 } }, testMatch: firefoxMatch, grep: /@held/, metadata: full }]
        : []),
    ]
  : [];

// Timing checks run last and alone, one at a time (`workers: 1`; two beside each other slowed one past its limit on
// GitHub's machine, PR #97): the published build's after every other project of both builds, then the full build's,
// then the harness build's. A failure in an earlier project leaves the later timing checks unrun; the run is red either
// way. In CI they run on a machine of their own (E2E_PART, below), whatever the other tests give. To run one timing
// project by itself, add --no-deps. Each list names only projects present on this machine.
const beforeTiming = ['phone', 'desktop', ...otherEngines.map((project) => project.name), ...allProjects.map((project) => project.name)];
const allTiming = allHere
  ? [{ name: 'all-performance', use: { baseURL: allOrigin, viewport: { width: 360, height: 740 } }, testMatch: /^(?!.*harness).*performance\.spec\.ts$/, grep: /@held/, dependencies: ['performance'], workers: 1, metadata: full }]
  : [];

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
const harnessHere = !onCloudflare && (Boolean(process.env.CI) || existsSync('dist-harness'));
const harnessProjects = harnessHere
  ? [
      // Phone with touch, desktop with a mouse and keyboard, in Chromium.
      { name: 'harness-phone', use: { baseURL: harnessOrigin, viewport: { width: 360, height: 740 }, hasTouch: true }, testMatch: /harness\/placement(-kinds|-pictures)?\.spec\.ts/, grepInvert: /@desktop/ },
      { name: 'harness-desktop', use: { baseURL: harnessOrigin, viewport: { width: 1280, height: 800 } }, testMatch: /harness\/placement(-kinds|-pictures)?\.spec\.ts/ },
      // The pointer and keyboard cases also in Firefox, as the policy checks are.
      ...(firefoxHere ? [{ name: 'harness-firefox', use: { ...devices['Desktop Firefox'], baseURL: harnessOrigin, viewport: { width: 1280, height: 800 } }, testMatch: /harness\/placement(-kinds|-pictures)?\.spec\.ts/, grep: /@pointer|@keyboard/ }] : []),
      // The timing check, at phone size, after the other builds' timing checks, so it runs alone too.
      { name: 'harness-performance', use: { baseURL: harnessOrigin, viewport: { width: 360, height: 740 }, hasTouch: true }, testMatch: /harness\/performance\.spec\.ts/, dependencies: ['performance', ...(allHere ? ['all-performance'] : [])], workers: 1 },
    ]
  : [];

// CI runs the tests in parts, each on a machine of its own (.github/workflows/ci.yml). With no E2E_PART every test runs.
//   requests  uniform-requests.spec.ts alone: about a quarter of the whole time (run 225)
//   pages     every other test but the timing checks
//   timing    the timing checks, still one at a time and in the same order, with nothing else on the machine
// The first two are cut by one pattern, so a test is always in exactly one part; scripts/check-ci-parts.mjs checks it.
const part = process.env.E2E_PART;
if (part !== undefined && !['requests', 'pages', 'timing'].includes(part)) throw new Error(`E2E_PART must be unset, "requests", "pages" or "timing", not "${part}".`);
if (part !== undefined && onCloudflare) throw new Error('E2E_PART does not go with E2E_HOST: the upload is tested in one run.');
const requestsSpec = /uniform-requests\.spec\.ts$/;
const notRequestsSpec = /^(?!.*uniform-requests\.spec\.ts$)/;

function inPart(projects: Project[]): Project[] {
  if (part === undefined) return projects;
  // The timing projects are the ones that wait for others.
  const timing = projects.filter((project) => project.dependencies);
  if (part === 'timing') {
    const names = timing.map((project) => project.name);
    return timing.map((project) => ({ ...project, dependencies: project.dependencies!.filter((name) => names.includes(name)) }));
  }
  const leftOut = part === 'requests' ? notRequestsSpec : requestsSpec;
  return projects.filter((project) => !project.dependencies).map((project) => ({ ...project, testIgnore: [project.testIgnore ?? []].flat().concat(leftOut) }));
}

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
  projects: inPart([
    // Tests tagged @desktop need a mouse or need to run only once.
    { name: 'phone', use: { viewport: { width: 360, height: 740 } }, grepInvert: [/@desktop/, ...heldTests], testIgnore: [...hostOnly, /performance\.spec\.ts/, /harness\//], metadata: published },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } }, grepInvert: heldTests, testIgnore: [...hostOnly, /performance\.spec\.ts/, /harness\//], metadata: published },
    // Timing checks run last, at phone size, once the other projects are done, so no other browser competes for the machine.
    { name: 'performance', use: { viewport: { width: 360, height: 740 } }, testMatch: /^(?!.*harness).*performance\.spec\.ts$/, grepInvert: heldTests, dependencies: [...beforeTiming, ...harnessProjects.map((project) => project.name).filter((name) => name !== 'harness-performance')], workers: 1, metadata: published },
    ...otherEngines,
    ...allProjects,
    ...allTiming,
    ...harnessProjects,
  ]),
  // Every run starts its own servers and never reuses one already listening: a dev server on the same port serves other
  // files, and another run's server stops when that run ends, which failed tests that fetch files late (thumbnails,
  // engines) at random (PR #35). A port in use stops the run at once (`strictPort` in astro.config.mjs), so only one
  // end-to-end run at a time per checkout and port.
  webServer: [
    {
      command: onCloudflare ? `node scripts/serve-pages.mjs dist-cloudflare ${port}` : `npm run preview -- --port ${port} --ignore-lock`,
      url: origin,
      reuseExistingServer: false,
      env: { ASTRO_TELEMETRY_DISABLED: '1' },
    },
    ...(allHere
      ? [
          {
            command: `npm run preview -- --port ${allPort} --ignore-lock`,
            url: `${allOrigin}/merge-pdf`,
            reuseExistingServer: false,
            env: { ASTRO_TELEMETRY_DISABLED: '1', PDFKARO_ALL_TOOLS: '1' },
          },
        ]
      : []),
    ...(harnessHere
      ? [
          {
            command: `npm run preview -- --port ${harnessPort} --ignore-lock`,
            url: `${harnessOrigin}/harness-placement`,
            reuseExistingServer: false,
            env: { ASTRO_TELEMETRY_DISABLED: '1', PDFKARO_HARNESS: '1' },
          },
        ]
      : []),
  ],
});
