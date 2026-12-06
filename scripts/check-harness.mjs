// Checks that a built site holds nothing of the harness (add-page-placement, design decision 9). The harness tools exist
// only in the separate test build (npm run build:harness, into dist-harness/); the published build must never hold one
// of their pages, modules or words. The build guard (scripts/harness-guard.mjs) fails the build itself if a harness
// module is emitted; this is the backstop on the files that go public, run after `npm run build` in CI, in check:base,
// and in the preview workflow between its build and its upload.
//
// It fails when any file under the folder (default dist/) holds:
// - a harness module's sentinel, the harness slugs, the test words or the test engine's sentences;
// - a harness page, or a sitemap entry naming one;
// - a built script that is not on the allowed list, which is derived, never kept by hand: the files the built pages
//   reach before a pick, and the files named in `loadedLater` (scripts/built-files.mjs), which take each engine from
//   the worker's engine folder. So a harness chunk with no tell-tale words is still caught.
//
// Usage: node scripts/check-harness.mjs [folder] [base path, for a build under a sub-path]
// With no base given, it takes SITE_BASE, as the build does, so pages.yml's preview build (SITE_BASE=/pdfkaro) is read right.

import { existsSync, readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { loadedLaterEntries, pageFiles, walk } from './built-files.mjs';

const dist = process.argv[2] ?? 'dist';
const base = process.argv[3] ?? (process.env.SITE_BASE || '/');
if (!existsSync(dist)) {
  console.error(`There is no ${dist}/ folder. Run the build first.`);
  process.exit(1);
}

const tells = [
  'pdfkaro-harness-sentinel',
  'harness-placement',
  'Test words.',
  'The test engine takes one file.',
  'Test placement',
  // The third harness tool's slug and words (add-placement-contents), named even where the lines above already catch them.
  'harness-placement-kinds',
  'Where to put the test items',
  'A box holds no words.',
  // The fourth harness tool's slug and words (add-placement-pictures).
  'harness-placement-pictures',
  'Where to put the test photos',
  'Test placement of photos',
];
const files = walk(dist);
const problems = [];
for (const file of files) {
  const name = relative(dist, file).split(sep).join('/');
  if (/harness/i.test(name)) problems.push(`${name} is a harness file.`);
  if (!/\.(html|js|mjs|css|xml|txt|json|map)$/.test(name)) continue;
  const text = readFileSync(file, 'utf8');
  for (const tell of tells) if (text.includes(tell)) problems.push(`${name} holds "${tell}".`);
}

// The only built scripts allowed: those a page reaches, and those named as loaded after a pick.
const reached = new Set(files.filter((file) => file.endsWith('.html')).flatMap((page) => pageFiles(dist, page, base)));
const later = loadedLaterEntries();
const scripts = files.filter((file) => /\.m?js$/.test(file));
for (const file of scripts) {
  const name = relative(dist, file).split(sep).join('/');
  if (reached.has(file) || later.some((entry) => entry.pattern.test(name)) || /^_astro\/pdf\.worker\.min-[A-Za-z0-9_-]{8}\.mjs$/.test(name)) continue;
  problems.push(`${name} is a built script no page reaches and no loadedLater entry names.`);
}

if (problems.length > 0) {
  console.error(`The build in ${dist}/ holds the harness, or a script nothing accounts for:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`No harness in ${dist}/: no sentinel, harness page, test words or sitemap entry, and all ${scripts.length} built scripts reached by a page or named as loaded after a pick.`);
