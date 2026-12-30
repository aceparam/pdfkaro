import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withPolicy } from './scripts/csp.mjs';
import { pdfkaroGuardedPdfjs } from './scripts/pdfjs-guard-plugin.mjs';
import { addOffline, offlineMode } from './scripts/offline.mjs';
import { harnessGuard, harnessReport, reportProblems } from './scripts/harness-guard.mjs';
import { allToolsOrigin, defaultOrigin, isSiteBase, isSiteOrigin } from './src/site.ts';

// The site normally sits at the root of its address. A preview on GitHub Pages
// sits under the repo name instead, such as /pdfkaro, and sets SITE_BASE to say so.
const base = process.env.SITE_BASE || '/';

// The harness build (npm run build:harness, add-page-placement): a test build only, into dist-harness/.
const harness = process.env.PDFKARO_HARNESS === '1';

// The full test build (npm run build:all, hold-phase-2-tools): every declared tool, held ones included, into dist-all/.
// Only unset or "1" is taken, so a mis-set flag can never publish held pages by accident; the harness build is the
// published registry plus its own pages, so the two flags never go together.
const allToolsValue = process.env.PDFKARO_ALL_TOOLS;
if (allToolsValue !== undefined && allToolsValue !== '1') {
  throw new Error(`PDFKARO_ALL_TOOLS must be unset or "1", not "${allToolsValue}".`);
}
const allTools = allToolsValue === '1';
if (allTools && harness) {
  throw new Error('PDFKARO_ALL_TOOLS and PDFKARO_HARNESS cannot be set together: the harness build is the published build plus its test pages.');
}

// The base ends up in every link and script address, so only a plain path is taken.
if (!isSiteBase(base)) {
  throw new Error(`SITE_BASE must be "/" or a plain path such as "/pdfkaro", not "${base}".`);
}

// Who serves the build (npm run build:cloudflare, add-cloudflare-pages-target): it changes what the Privacy page says of
// the host, and nothing else. A build for Cloudflare is at the root of its address, never the preview or the harness. It
// may hold every tool, but only scripts/build-cloudflare.mjs --all-tools asks for that; it refuses the flag set by hand.
const host = checkedHost(process.env.PDFKARO_HOST, { harness, base });

// The origin goes in front of every absolute address the site writes: canonical tags,
// social tags, the JSON-LD, the sitemap and robots.txt. With no setting it is the local
// preview address, so no build names a domain the owner has not given.
const origin = process.env.SITE_ORIGIN || (allTools ? allToolsOrigin : defaultOrigin);
if (!isSiteOrigin(origin)) {
  throw new Error(
    `SITE_ORIGIN must be a plain origin: "https://" and a lower-case host, with no port, path, query or trailing slash, such as "https://example.org", or "http://localhost:" and a port. It is "${origin}".`,
  );
}

/** The host from PDFKARO_HOST: GitHub Pages when unset, or "cloudflare" for a build at the root. Anything else stops the build. */
export function checkedHost(value, { harness, base }) {
  if (value === undefined) return 'github';
  if (value !== 'cloudflare') throw new Error(`PDFKARO_HOST must be unset or "cloudflare", not "${value}".`);
  if (harness || base !== '/') {
    throw new Error('PDFKARO_HOST=cloudflare builds the site at the root of its address: unset PDFKARO_HARNESS and SITE_BASE.');
  }
  return value;
}

/** The build flags as Vite defines them: two booleans and the checked host, written as JSON, under names outside import.meta.env. */
export function buildFlags(harness, allTools, host = 'github') {
  if (typeof harness !== 'boolean' || typeof allTools !== 'boolean') throw new Error('The build flags must be booleans.');
  if (host !== 'github' && host !== 'cloudflare') throw new Error('The host must be one of the two the site has words for.');
  return { __PDFKARO_HARNESS__: JSON.stringify(harness), __PDFKARO_ALL_TOOLS__: JSON.stringify(allTools), __PDFKARO_HOST__: JSON.stringify(host) };
}

// Every built page gets its Content Security Policy as a meta tag, straight
// after the character set tag, with the hashes of that page's own inline
// blocks taken from the file as written (scripts/csp.mjs). It runs on the
// build only: the dev server adds inline scripts of its own.
function cspMeta() {
  const walk = (dir) =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  return {
    name: 'pdfkaro-csp-meta',
    hooks: {
      'astro:build:done': ({ dir }) => {
        for (const file of walk(fileURLToPath(dir)).filter((name) => name.endsWith('.html'))) {
          writeFileSync(file, withPolicy(readFileSync(file, 'utf8')));
        }
      },
    },
  };
}

// The harness build alone (add-page-placement, design decision 9): its test pages are injected here, so the registry, the
// tool route, the home page, the hubs and the sitemap know nothing of them, and no published page file carries the flag.
// At the end, the build fails unless the guard's report saw the harness engine in a worker chunk and the harness page in
// a page chunk (scripts/harness-guard.mjs).
function harnessPages() {
  return {
    name: 'pdfkaro-harness-pages',
    hooks: {
      'astro:config:setup': ({ injectRoute }) => {
        for (const pattern of ['/harness-placement', '/harness-placement-shape', '/harness-placement-kinds', '/harness-placement-pictures']) injectRoute({ pattern, entrypoint: './src/harness/page.astro', prerender: true });
      },
      'astro:build:done': () => {
        const problems = reportProblems(harnessReport);
        if (problems.length > 0) throw new Error(`harness-guard: ${problems.join('; ')}`);
      },
    },
  };
}
const guardMode = harness ? 'report' : 'guard';

/**
 * Tesseract's script names Node's own modules for when it runs there (add-ocr). Vite would answer them with one empty
 * module shared with qpdf's script, so every PDF tool would fetch one more file; this answers them with an empty module
 * of Tesseract's own, which stays inside its file.
 */
function tesseractWithoutNode() {
  const empty = '\0pdfkaro-no-node-for-tesseract';
  return {
    name: 'pdfkaro-tesseract-without-node',
    enforce: 'pre',
    resolveId: (source, importer) => (['fs', 'crypto', 'path'].includes(source) && importer?.replaceAll('\\', '/').includes('/tesseract.js-core/') ? empty : null),
    load: (id) => (id === empty ? 'export default {};' : null),
  };
}

/** Whether a page chunk holds the file picker (stage 2, A1). */
const holdsPicker = (ids) => (ids ?? []).some((id) => id.replaceAll('\\', '/').endsWith('/src/components/FilePicker/FilePicker.tsx'));
// The bundler's own name for that chunk, recorded as it is named, so its stylesheet (named after the chunk) keeps the
// picker's name too.
const pickerChunkNames = new Set();

// Offline support (add-offline-support): off unless PDFKARO_OFFLINE is "on" or "remove". It runs before the policy step,
// and its script is a file of the site's own, so every page keeps the same policy.
const offline = offlineMode(process.env.PDFKARO_OFFLINE);
if (offline !== 'off' && harness) throw new Error('PDFKARO_OFFLINE cannot be set for the harness build.');
const offlineFiles = () => ({
  name: 'pdfkaro-offline',
  hooks: { 'astro:build:done': ({ dir }) => addOffline(fileURLToPath(dir), base, offline) },
});

// Static HTML, one file per page, so /merge-pdf is served with no trailing slash.
export default defineConfig({
  site: origin,
  base,
  output: 'static',
  trailingSlash: 'never',
  build: {
    format: 'file',
    // Stylesheets stay in files. Pages with no interactive part then carry no
    // inline style or script at all. A page with an island still carries one
    // inline style and two inline scripts from Astro's loader, which the
    // Content Security Policy allows by hash (cspMeta, above).
    inlineStylesheets: 'never',
  },
  devToolbar: { enabled: false },
  vite: {
    // A preview on a port already taken fails instead of moving to the next one, so an end-to-end run never tests a
    // server it did not start (see playwright.config.ts).
    preview: { strictPort: true },
    // The harness build's flag (add-page-placement, design decision 9), always defined as a constant, so the published
    // build sees a literal false and folds every branch on it away, in the page and the worker bundles alike.
    // The full test build's flag (hold-phase-2-tools), a constant too; read only by src/tools/published.ts at build time.
    // Both named outside import.meta.env, so Astro's env plugin can never put a .env file's text in their place past the
    // checks above (stage 2 security); tests/unit/build-flags.test.ts holds them to booleans.
    define: buildFlags(harness, allTools, host),
    // Workers are ES modules, so each tool's engine stays its own file and is
    // fetched only when that tool runs.
    // PDF.js's worker is shipped with PDFkaro's bounds added (scripts/pdfjs-guard-plugin.mjs). The tool worker imports it,
    // so the build guards it here, while it bundles the tool worker: this is the only path to the shipped worker. The
    // dev server serves workers through the page's own plugins, below.
    // The harness guard is on both bundles, page and worker, as the PDF.js guard is split (scripts/harness-guard.mjs).
    plugins: [pdfkaroGuardedPdfjs({ mode: 'serve' }), harnessGuard({ mode: guardMode, bundle: 'page' })],
    worker: {
      format: 'es',
      plugins: () => [tesseractWithoutNode(), pdfkaroGuardedPdfjs({ mode: 'build' }), harnessGuard({ mode: guardMode, bundle: 'worker' })],
      rollupOptions: {
        output: {
          // fflate's file is called browser.js; it is named for what it is, so the page-weight and
          // no-upload checks can name it exactly. Only a chunk made wholly of fflate gets the name,
          // so no other code can pass those checks under it. Likewise the shared chunk holding the fax
          // decoder (src/engines/ccitt.ts, imported by WebP and TIFF to PDF and Extract images), which
          // the bundler would name after another module in it (budget.ts); check-worker.mjs finds the
          // decoder by its marker in that file alone. The shared drawing decoder (src/engines/decode.ts, imported by
          // the content reader and the form-field rules) is named the same way, only when its chunk holds it alone.
          chunkFileNames: (chunk) =>
            chunk.moduleIds.length > 0 && chunk.moduleIds.every((id) => id.includes('/node_modules/fflate/'))
              ? '_astro/fflate-[hash].js'
              : chunk.moduleIds.some((id) => id.replaceAll('\\', '/').endsWith('/src/engines/ccitt.ts'))
                ? '_astro/ccitt-[hash].js'
                : chunk.moduleIds.length > 0 && chunk.moduleIds.every((id) => id.replaceAll('\\', '/').endsWith('/src/engines/decode.ts'))
                  ? '_astro/decode-[hash].js'
                  : '_astro/[name]-[hash].js',
        },
      },
    },
    // The page bundles' names: Astro's own, but the chunk holding the file picker keeps the picker's name, as fflate's,
    // the fax decoder's and the drawing decoder's chunks keep theirs in the worker. Without it the bundler names that
    // chunk after whatever module it holds first, which became its preload helper once the workspace gained a dynamic
    // import of its own (add-page-placement, stage 2, A1); the page-weight, no-upload and request checks name it exactly.
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              chunkFileNames: (chunk) => {
                if (!holdsPicker(chunk.moduleIds)) return '_astro/[name].[hash].js';
                pickerChunkNames.add(`${chunk.name}.css`);
                return '_astro/FilePicker.[hash].js';
              },
              assetFileNames: (asset) =>
                (asset.names ?? []).some((name) => pickerChunkNames.has(name))
                  ? '_astro/FilePicker.[hash][extname]'
                  : '_astro/[name].[hash][extname]',
            },
          },
        },
      },
    },
    // PDF.js's Type 1 fonts and decoders, bundled as data for thumbnails (src/workers/pdfjs-data.ts).
    assetsInclude: ['**/*.pfb', '**/*.wasm', '**/*.gz'],
  },
  integrations: [react(), offlineFiles(), cspMeta(), ...(harness ? [harnessPages()] : [])],
  // The harness build writes to its own folder, so it never empties dist/ under a running server.
  ...(harness ? { outDir: './dist-harness' } : {}),
  // The full test build writes to its own folder too.
  ...(allTools ? { outDir: './dist-all' } : {}),
  // A build with offline support writes to its own folder, unless it is the one for Cloudflare, below.
  ...(offline !== 'off' ? { outDir: './dist-offline' } : {}),
  // And the build for Cloudflare.
  ...(host === 'cloudflare' ? { outDir: './dist-cloudflare' } : {}),
});
