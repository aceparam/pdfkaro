// Builds the site for Cloudflare Pages and makes the zip to upload in its dashboard (add-cloudflare-pages-target).
// It sends nothing anywhere and signs in to nothing. DEPLOY.md says how to use what it makes.
//
//   SITE_ORIGIN=https://<your address> npm run build:cloudflare
//   SITE_ORIGIN=https://<your address> npm run build:cloudflare -- --all-tools
//
// The published build, or with --all-tools every declared tool, held ones included, under another zip name so the two
// are never mixed up. Either goes into dist-cloudflare/, with the words for Cloudflare on the Privacy page and
// deploy/cloudflare/_headers; then every check the ordinary build passes, and the upload's own.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync } from 'fflate';
import { footerLinks, isSiteOrigin } from '../src/site.ts';
import { tools } from '../src/tools/registry.ts';
import { folderProblems } from './check-cloudflare.mjs';
import { filesUnder, isPagesDev } from './pages-rules.mjs';

export const folder = 'dist-cloudflare';
export const zipName = 'pdfkaro-cloudflare.zip';
export const allToolsZipName = 'pdfkaro-all-tools-cloudflare.zip';

/** Whether these arguments ask for every tool. Only the exact word does; anything else stops the build. */
export function wantsAllTools(args) {
  if (args.length === 0) return false;
  if (args.length === 1 && args[0] === '--all-tools') return true;
  throw new Error(`The only argument is --all-tools, not "${args.join(' ')}".`);
}

/** Another person's live site, seen on 22 Dec 2026: a build naming it would tell search engines our pages are theirs. */
const notOurs = new Set(['https://pdfkaro.pages.dev']);

/** Why this environment cannot build the upload, or null. */
export function refusal(env) {
  const origin = env.SITE_ORIGIN;
  if (!origin) return 'Set SITE_ORIGIN to the address the site will have, such as SITE_ORIGIN=https://example.org. It is written into every page.';
  if (!isSiteOrigin(origin) || !origin.startsWith('https://')) return `SITE_ORIGIN must be "https://" and a lower-case host, with nothing after it. It is "${origin}".`;
  if (notOurs.has(origin)) return `${origin} belongs to another site. Use the address Cloudflare shows for your own project.`;
  for (const name of ['SITE_BASE', 'PDFKARO_ALL_TOOLS', 'PDFKARO_HARNESS']) {
    if (env[name]) return `${name} is set. The upload is the published site at the root of its address, so unset it.${name === 'PDFKARO_ALL_TOOLS' ? ' For every tool, add -- --all-tools to the command.' : ''}`;
  }
  if (env.PDFKARO_OFFLINE) return 'PDFKARO_OFFLINE is set. Offline support is off until the owner switches it on, and this command does not pack it, so unset it.';
  return null;
}

/** The zip of a folder's files: the same files always give the same bytes, and nothing about the machine is in it. */
export function zipOf(files) {
  const entries = {};
  // fflate writes the date's own fields, so this is the same everywhere.
  for (const name of [...files.keys()].sort()) entries[name] = [files.get(name), { mtime: new Date(2026, 0, 1), level: 9 }];
  return zipSync(entries);
}

/** Whether a zip holds exactly these files, byte for byte. */
export function zipMatches(bytes, files) {
  const held = unzipSync(bytes);
  const names = Object.keys(held).sort();
  return names.join('\n') === [...files.keys()].sort().join('\n') && names.every((name) => Buffer.compare(held[name], files.get(name)) === 0);
}

function stop(message) {
  console.error(message);
  process.exit(1);
}

function main() {
  const reason = refusal(process.env);
  if (reason) stop(reason);
  const origin = process.env.SITE_ORIGIN;
  let allTools = false;
  try {
    allTools = wantsAllTools(process.argv.slice(2));
  } catch (error) {
    stop(error.message);
  }
  const zip = allTools ? allToolsZipName : zipName;
  const env = { ...process.env, PDFKARO_HOST: 'cloudflare', ASTRO_TELEMETRY_DISABLED: '1', ...(allTools ? { PDFKARO_ALL_TOOLS: '1' } : {}) };
  const run = (what, args) => {
    // The program and its arguments as a list: no shell reads them.
    const result = spawnSync(process.execPath, args, { env, stdio: ['ignore', 'inherit', 'inherit'] });
    if (result.status !== 0) stop(`${what} failed. No zip was made.`);
  };

  // An earlier zip goes first, so a failed run never leaves one that looks new.
  rmSync(folder, { recursive: true, force: true });
  for (const name of readdirSync('.').filter((each) => each === zip || each.startsWith(`${zip}.`))) rmSync(name);

  run('The build', [join('node_modules', 'astro', 'bin', 'astro.mjs'), 'build']);
  if (!existsSync(join(folder, 'index.html'))) stop(`The build made no ${folder}/index.html. No zip was made.`);
  copyFileSync('deploy/cloudflare/_headers', join(folder, '_headers'));

  run('The page weight check', ['scripts/page-weight.mjs', folder]);
  run('The worker check', ['scripts/check-worker.mjs', folder]);
  run('The policy check', ['scripts/check-csp.mjs', folder]);
  run('The search check', ['scripts/check-seo.mjs', folder]);
  run('The harness check', ['scripts/check-harness.mjs', folder]);
  const problems = folderProblems(folder);
  if (problems.length > 0) stop(`${problems.join('\n')}\nNo zip was made.`);

  const files = new Map(filesUnder(folder).map((name) => [name, new Uint8Array(readFileSync(join(folder, name)))]));
  const bytes = zipOf(files);
  const writing = `${zip}.part`;
  writeFileSync(writing, bytes);
  if (!zipMatches(new Uint8Array(readFileSync(writing)), files)) {
    rmSync(writing);
    stop('The zip does not hold what the folder holds. It was removed.');
  }
  renameSync(writing, zip);

  const shown = allTools ? tools : tools.filter((tool) => !tool.held);
  console.log(`\n${zip}: ${files.size} files, ${bytes.length} bytes, for ${origin}`);
  console.log(`${shown.length} tools on ${shown.flatMap((tool) => tool.pages).length} tool pages${allTools ? ', held tools included' : ''}.`);
  console.log(`SHA-256: ${createHash('sha256').update(bytes).digest('hex')}`);
  const names = (links) => links.map((link) => link.label).join(', ');
  const hidden = footerLinks.filter((link) => link.hidden);
  const drafts = footerLinks.filter((link) => !link.hidden && !link.written);
  if (hidden.length > 0) console.log(`Not written or not approved, so not in the upload and not linked: ${names(hidden)}.`);
  if (drafts.length > 0) console.log(`In the upload as a draft the owner has not approved: ${names(drafts)}.`);
  if (isPagesDev(origin)) {
    console.log('This is a trial upload: search engines are asked to leave out every pages.dev address. Launch needs your own domain and a new build for it.');
  }
  console.log('Next: DEPLOY.md.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
