// The Vite plugin that ships PDF.js's worker with PDFkaro's bounds added (add-thumbnail-cap, design decision 2). It
// answers one import, `pdfjs-dist/build/pdf.worker.mjs?pdfkaro-guarded`, made by the tool worker
// (src/workers/tool.worker.ts) in place of `pdf.worker.min.mjs?url`, with the guarded worker's address:
// - build (`mode: 'build'`, registered in `vite.worker.plugins`, which bundles the tool worker): reads PDF.js's worker
//   source, guards it with the default bounds (scripts/pdfjs-guard.mjs), minifies it with Vite's own minifier, puts
//   PDF.js's licence notice, its version lines and the changed-file notice back at the top, and emits it as one asset
//   named like PDF.js's own minified worker;
// - dev (`mode: 'serve'`, registered in `vite.plugins` with `apply: 'serve'`, so it never takes part in a build):
//   serves the guarded, unminified source at one fixed address under the base.
// Either way the file starts with src/workers/older-browsers.ts's one function, run once, so PDF.js's worker finds the
// built-ins it calls in an older browser too (add-picture-tools, design decision 1).
// The guard throws when PDF.js differs at any place, so either way the site never runs PDF.js unguarded.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { minify } from 'vite';
import { addMissingBuiltIns } from '../src/workers/older-browsers.ts';
import { changedFileNotice, guardPdfjsWorker } from './pdfjs-guard.mjs';

const require = createRequire(import.meta.url);

/** The one import the plugin answers. */
export const guardedImport = 'pdfjs-dist/build/pdf.worker.mjs?pdfkaro-guarded';
const virtualId = '\0pdfkaro-guarded-pdfjs-worker';

/** PDF.js's licence notice and version lines: the comments at the top of its worker, up to its first code. */
function noticeOf(source) {
  const licence = /^\/\*\*\n \* @licstart[\s\S]*?\*\/\n/.exec(source)?.[0];
  const version = /\/\*\*\n \* pdfjsVersion = [0-9.]+\n \* pdfjsBuild = \w+\n \*\/\n/.exec(source)?.[0];
  if (!licence || !version) throw new Error("pdfjs-guard-plugin: PDF.js's licence notice or version lines were not found.");
  return licence + version;
}

/** The built-ins older browsers lack, added in the worker's first statement. */
const fallbacks = `(${addMissingBuiltIns.toString()})(globalThis);\n`;

/** PDF.js's worker source, guarded, after the built-ins older browsers lack, without its source-map comment (the map is not shipped beside it). */
function guardedSource() {
  const source = readFileSync(require.resolve('pdfjs-dist/build/pdf.worker.mjs'), 'utf8');
  return { source, guarded: fallbacks + guardPdfjsWorker(source).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n') };
}

/** The shipped file: the notices, then the guarded worker minified. */
export async function shippedWorker() {
  const { source, guarded } = guardedSource();
  const minified = await minify('pdf.worker.mjs', guarded, { compress: true, mangle: true });
  if (minified.errors?.length) throw new Error("pdfjs-guard-plugin: PDF.js's guarded worker could not be minified.");
  return `${noticeOf(source)}${changedFileNotice}\n${minified.code}`;
}

/** @param {{ mode: 'build' | 'serve' }} options */
export function pdfkaroGuardedPdfjs({ mode }) {
  let base = '/';
  const ours = new Set();
  const devAddress = () => `${base.endsWith('/') ? base : `${base}/`}@pdfkaro/pdf.worker.guarded.mjs`;
  return {
    name: `pdfkaro-guarded-pdfjs-${mode}`,
    // Before Vite's own resolver, which would otherwise take the import for PDF.js's plain file.
    enforce: 'pre',
    ...(mode === 'serve' ? { apply: 'serve' } : {}),
    configResolved(config) {
      base = config.base;
    },
    resolveId(id) {
      return id === guardedImport ? virtualId : null;
    },
    async load(id) {
      if (id !== virtualId) return null;
      if (mode === 'serve') return `export default ${JSON.stringify(devAddress())};`;
      const ref = this.emitFile({ type: 'asset', name: 'pdf.worker.min.mjs', source: await shippedWorker() });
      ours.add(ref);
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
    // The address as the same base-prefixed string `?url` gives, resolved by workerFromBlob against the tool worker's
    // own address, never `new URL(…, import.meta.url)`.
    resolveFileUrl({ referenceId, fileName }) {
      if (!ours.has(referenceId)) return null;
      return JSON.stringify(`${base.endsWith('/') ? base : `${base}/`}${fileName}`);
    },
    configureServer(server) {
      if (mode !== 'serve') return;
      const { guarded } = guardedSource();
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== devAddress()) return next();
        response.setHeader('Content-Type', 'text/javascript');
        response.end(guarded);
      });
    },
  };
}
