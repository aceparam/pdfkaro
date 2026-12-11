// Builds the site as a preview under a sub-path, then checks that every link,
// stylesheet, script, form address and image in the built pages and
// stylesheets, and every built asset address inside a script, sits under that
// sub-path.
// A link written as "/about" in a page, and not passed through withBase, would
// work at the root and break on the preview. This catches it. It also runs
// the Content Security Policy check and the search check over the sub-path build,
// built with SITE_ORIGIN set to https://example.org, a domain kept for examples.
//
// With PDFKARO_ALL_TOOLS=1 it builds and checks the full test build instead (hold-phase-2-tools), every declared tool,
// under the nested base the preview serves it from (/pdfkaro/all), into its own folder, dist-base-all/.
//
// It reads what is in the built files. It cannot see a link that a script adds
// after the visitor does something; a lint rule covers those in components.

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { checkDirectory } from './check-csp.mjs';
import { checkDirectory as checkSearch } from './check-seo.mjs';

const all = process.env.PDFKARO_ALL_TOOLS === '1';
const base = all ? '/pdfkaro/all' : '/base-check';
const origin = 'https://example.org';
const outDir = all ? 'dist-base-all' : 'dist-base';

rmSync(outDir, { recursive: true, force: true });
const build = spawnSync('npx', ['--no-install', 'astro', 'build', '--outDir', outDir], {
  env: { ...process.env, SITE_BASE: base, SITE_ORIGIN: origin, ASTRO_TELEMETRY_DISABLED: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
  shell: process.platform === 'win32',
});
if (build.status !== 0) {
  console.error('The build under a sub-path failed.');
  process.exit(1);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const pages = walk(outDir).filter((file) => file.endsWith('.html'));
if (pages.length === 0) {
  console.error('The build under a sub-path made no pages.');
  process.exit(1);
}

const attribute = /(?:href|src|action|poster|content|component-url|renderer-url|before-hydration-url)\s*=\s*["']([^"']*)["']/g;
const srcset = /srcset\s*=\s*["']([^"']*)["']/g;
const cssUrl = /url\(\s*["']?([^"')]+)["']?\s*\)/g;
const problems = [];
let checked = 0;

function check(file, url) {
  if (!url.startsWith('/') || url.startsWith('//')) return;
  checked += 1;
  if (url !== `${base}/` && !url.startsWith(`${base}/`)) {
    problems.push(`${file}: "${url}" is not under ${base}/`);
  }
}

for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  if (!html.includes('<meta name="robots" content="noindex"')) {
    problems.push(`${file}: a preview page must ask search engines to leave it out`);
  }
  for (const match of html.matchAll(attribute)) check(file, match[1]);
  for (const match of html.matchAll(srcset)) {
    for (const part of match[1].split(',')) check(file, part.trim().split(/\s+/)[0] ?? '');
  }
  for (const match of html.matchAll(cssUrl)) check(file, match[1]);
}
for (const file of walk(outDir).filter((name) => name.endsWith('.css'))) {
  for (const match of readFileSync(file, 'utf8').matchAll(cssUrl)) check(file, match[1]);
}

// Scripts carry addresses too: the worker builds the address of the WebAssembly
// file from one. Every built asset address in a script must sit under the base.
const assetAddress = /(["'`])(\/[^"'`\s]*?\/?_astro\/[^"'`\s]+)\1/g;
let inScripts = 0;
for (const file of walk(outDir).filter((name) => /\.m?js$/.test(name))) {
  for (const match of readFileSync(file, 'utf8').matchAll(assetAddress)) {
    inScripts += 1;
    check(file, match[2]);
  }
}
if (walk(outDir).some((name) => name.endsWith('.wasm')) && inScripts === 0) {
  problems.push('A WebAssembly file is built, but no script names its address; this check may have missed it.');
}

// Every page under the sub-path carries the same Content Security Policy (scripts/check-csp.mjs).
const csp = checkDirectory(outDir);
for (const problem of csp.problems) problems.push(`${outDir}/${problem}`);

// Canonical and social tags, the JSON-LD, hub pages, the sitemap and noindex agree with the registry under the sub-path (scripts/check-seo.mjs).
const search = checkSearch(outDir, { origin, base, all });
for (const problem of search.problems) problems.push(`${outDir}: ${problem}`);

// No harness page, module or word under the sub-path either (scripts/check-harness.mjs, add-page-placement).
// The base goes in as SITE_BASE, not as an argument, the way pages.yml runs the check, so the preview's path is tested here.
const harness = spawnSync(process.execPath, [join('scripts', 'check-harness.mjs'), outDir], {
  encoding: 'utf8',
  env: { ...process.env, SITE_BASE: base },
});
if (harness.status !== 0) problems.push(`${outDir}: ${(harness.stderr || harness.stdout).trim()}`);

rmSync(outDir, { recursive: true, force: true });

if (problems.length > 0) {
  console.error('These would break on a preview under a sub-path:');
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(`${all ? 'Full test build: ' : ''}${pages.length} pages and ${checked} addresses in them all sit under the sub-path, every page carries the policy, the search check passes, and no harness is in the build.`);
