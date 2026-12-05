import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withPolicy } from './scripts/csp.mjs';
import { pdfkaroGuardedPdfjs } from './scripts/pdfjs-guard-plugin.mjs';
import { defaultOrigin, isSiteBase, isSiteOrigin } from './src/site.ts';

// The site normally sits at the root of its address. A preview on GitHub Pages
// sits under the repo name instead, such as /pdfkaro, and sets SITE_BASE to say so.
const base = process.env.SITE_BASE || '/';

// The base ends up in every link and script address, so only a plain path is taken.
if (!isSiteBase(base)) {
  throw new Error(`SITE_BASE must be "/" or a plain path such as "/pdfkaro", not "${base}".`);
}

// The origin goes in front of every absolute address the site writes: canonical tags,
// social tags, the JSON-LD, the sitemap and robots.txt. With no setting it is the local
// preview address, so no build names a domain the owner has not given.
const origin = process.env.SITE_ORIGIN || defaultOrigin;
if (!isSiteOrigin(origin)) {
  throw new Error(
    `SITE_ORIGIN must be a plain origin: "https://" and a lower-case host, with no port, path, query or trailing slash, such as "https://example.org", or "http://localhost:" and a port. It is "${origin}".`,
  );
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
    // Workers are ES modules, so each tool's engine stays its own file and is
    // fetched only when that tool runs.
    // PDF.js's worker is shipped with PDFkaro's bounds added (scripts/pdfjs-guard-plugin.mjs). The tool worker imports it,
    // so the build guards it here, while it bundles the tool worker: this is the only path to the shipped worker. The
    // dev server serves workers through the page's own plugins, below.
    plugins: [pdfkaroGuardedPdfjs({ mode: 'serve' })],
    worker: {
      format: 'es',
      plugins: () => [pdfkaroGuardedPdfjs({ mode: 'build' })],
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
    // PDF.js's Type 1 fonts and decoders, bundled as data for thumbnails (src/workers/pdfjs-data.ts).
    assetsInclude: ['**/*.pfb', '**/*.wasm'],
  },
  integrations: [react(), cspMeta()],
});
