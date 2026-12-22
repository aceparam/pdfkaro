// Checks the folder that goes to Cloudflare Pages (add-cloudflare-pages-target): that it fits a dashboard upload and
// holds only what belongs in it. Run by npm run build:cloudflare, before and after the zip is made.
//
// Usage: node scripts/check-cloudflare.mjs [folder]

import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentTypes, extensionOf, parseHeaders } from './pages-rules.mjs';

/** The dashboard's limits for a drag and drop upload. */
export const maxFiles = 1000;
export const maxFileBytes = 25 * 1024 * 1024;

/** Names Cloudflare would run, or treat as redirects or routes. The site uses none. */
const acted = new Set(['_worker.js', '_routes.json', '_redirects', 'functions']);
const hashed = /[.-][A-Za-z0-9_-]{8}\.[a-z0-9]+$/;
const textual = new Set(['.html', '.js', '.mjs', '.css', '.xml', '.txt']);

/** Every problem of a folder, worst cases first by path. `source` is the _headers it must hold. */
export function folderProblems(folder, { source = readFileSync('deploy/cloudflare/_headers', 'utf8'), machinePaths = [process.cwd(), homedir()] } = {}) {
  const problems = [];
  const files = [];
  const walk = (dir, from) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const shown = from + name;
      const info = lstatSync(path);
      if (info.isSymbolicLink()) problems.push(`${shown} is a link.`);
      else if (name.startsWith('.')) problems.push(`${shown} is a hidden file or folder.`);
      else if (acted.has(name)) problems.push(`${shown} would make Cloudflare run code or change addresses.`);
      else if (info.isDirectory()) walk(path, `${shown}/`);
      else files.push({ shown, path, size: info.size });
    }
  };
  walk(folder, '');

  if (files.length > maxFiles) problems.push(`There are ${files.length} files; a dashboard upload takes ${maxFiles}.`);
  for (const name of ['index.html', '404.html', '_headers']) {
    if (!files.some((file) => file.shown === name)) problems.push(`${name} is missing.${name === '404.html' ? ' Without it Cloudflare answers every wrong address with the home page.' : ''}`);
  }
  for (const { shown, path, size } of files) {
    if (size > maxFileBytes) problems.push(`${shown} is ${size} bytes; a file may be ${maxFileBytes}.`);
    if (shown === '_headers') {
      const text = readFileSync(path, 'utf8');
      if (text !== source) problems.push('_headers is not deploy/cloudflare/_headers.');
      try {
        parseHeaders(text);
      } catch (error) {
        problems.push(error.message);
      }
      continue;
    }
    const extension = extensionOf(shown);
    if (!Object.hasOwn(contentTypes, extension)) {
      problems.push(`${shown} is not a kind of file the site ships.`);
      continue;
    }
    if (shown.startsWith('_astro/') && !hashed.test(shown)) problems.push(`${shown} has no hash in its name, so a browser could keep an old copy.`);
    if (!textual.has(extension)) continue;
    const text = readFileSync(path, 'utf8');
    if (/[#@]\s*sourceMappingURL=/.test(text)) problems.push(`${shown} names a source map.`);
    for (const machine of machinePaths) {
      if (machine.length > 1 && text.includes(`${machine}/`)) problems.push(`${shown} holds a path of the machine it was built on.`);
    }
    if (extension === '.html' && /github/i.test(text)) problems.push(`${shown} names GitHub, which does not serve this build.`);
    // Programs name localhost in code of their own (URL checks), so only what search engines and visitors read counts.
    if (['.html', '.xml', '.txt'].includes(extension) && text.includes('localhost')) problems.push(`${shown} holds a localhost address.`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const folder = process.argv[2] ?? 'dist-cloudflare';
  const problems = folderProblems(folder);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`${folder}/ fits a Cloudflare Pages upload.`);
}
