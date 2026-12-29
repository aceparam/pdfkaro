// Offline support as a step after the build (add-offline-support): adds a service worker and the one script that starts
// it. Off unless PDFKARO_OFFLINE says so, because it keeps copies of the site's files on the visitor's device, which the
// Privacy page must say first.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const source = (name) => readFileSync(new URL(`./offline/${name}`, import.meta.url), 'utf8');

/** The mode from PDFKARO_OFFLINE: off when unset, "on", or "remove" to take it back off visitors' devices. */
export function offlineMode(value) {
  if (value === undefined) return 'off';
  if (value === 'on' || value === 'remove') return value;
  throw new Error(`PDFKARO_OFFLINE must be unset, "on" or "remove", not "${value}".`);
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

/** The names files are asked for under: a page has no ".html", and the home page is "". The 404 page is never kept. */
export function servedNames(names) {
  return names
    .filter((name) => name !== '404.html' && (name.endsWith('.html') || name.startsWith('_astro/') || name === 'favicon.ico' || name === 'offline.js'))
    .map((name) => (name === 'index.html' ? '' : name.replace(/\.html$/, '')))
    .sort();
}

/**
 * The site files each page needs before anything is chosen: what its HTML names, and what those scripts import at their
 * top, followed to the end. The first visit loads them before the worker is there, so the worker is told.
 * `read` gives a built file's text by its name.
 * @param {string[]} names
 * @param {(name: string) => string} read
 * @returns {Record<string, string[]>}
 */
export function pageNeeds(names, read) {
  const scripts = names.filter((name) => /^_astro\/.+\.m?js$/.test(name));
  const built = new Set(names);
  const imports = new Map(
    scripts.map((name) => [name, [...read(name).matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"'?]+)["']/g)].map((found) => `_astro/${found[1]}`).filter((each) => built.has(each))]),
  );
  const needs = {};
  for (const name of names.filter((each) => each.endsWith('.html') && each !== '404.html')) {
    const found = new Set([...read(name).matchAll(/_astro\/[A-Za-z0-9._-]+/g)].map((each) => each[0]).filter((each) => built.has(each)));
    for (const each of found) for (const next of imports.get(each) ?? []) found.add(next);
    needs[name === 'index.html' ? '' : name.replace(/\.html$/, '')] = ['offline.js', ...found].sort();
  }
  return needs;
}

/** Adds the script to a page, last in its head. */
export function withOfflineScript(html, base) {
  const at = html.indexOf('</head>');
  if (at < 0 || html.includes('/offline.js"')) throw new Error('A page could not be given the offline script.');
  return `${html.slice(0, at)}<script defer src="${base.replace(/\/$/, '')}/offline.js"></script>${html.slice(at)}`;
}

/** Writes the worker, its starter and the script tags into a finished build. */
export function addOffline(dir, base, mode) {
  if (mode === 'off') return;
  if (mode === 'remove') {
    writeFileSync(join(dir, 'sw.js'), source('remove-sw.js'));
    return;
  }
  writeFileSync(join(dir, 'offline.js'), source('register.js'));
  const paths = walk(dir);
  for (const path of paths) if (path.endsWith('.html')) writeFileSync(path, withOfflineScript(readFileSync(path, 'utf8'), base));
  const names = paths.map((path) => relative(dir, path).split(sep).join('/')).sort();
  const hash = createHash('sha256');
  for (const name of names) hash.update(name).update('\0').update(readFileSync(join(dir, name))).update('\0');
  const worker = source('sw.js')
    .replace('__VERSION__', () => hash.digest('hex').slice(0, 16))
    .replace('__FILES__', () => JSON.stringify(servedNames(names)))
    .replace('__NEEDS__', () => JSON.stringify(pageNeeds(names, (name) => readFileSync(join(dir, name), 'utf8'))));
  writeFileSync(join(dir, 'sw.js'), worker);
}
