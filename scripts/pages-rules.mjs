// Our reading of how Cloudflare Pages answers for a folder of files (its documentation, read on 22 Dec 2026), written
// once for the local stand-in (serve-pages.mjs), the end-to-end tests' host log and the check of the published address
// (check-live.mjs). It is not Cloudflare's program: check-live.mjs is what shows how the real one answers.
//
// Where the documentation is silent the worse case is taken: header rules also apply to a missing file's answer, and
// "/page/" redirects as "/page.html" does.

import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** What Pages sends on its own; a _headers rule for the same name joins it, unless it is Cache-Control, which it replaces. */
export const defaultCacheControl = 'public, max-age=0, must-revalidate';

/** The content types of the files the site ships, by extension: the type alone, with no character set. */
export const contentTypes = {
  '.html': ['text/html'],
  '.js': ['application/javascript', 'text/javascript'],
  '.mjs': ['application/javascript', 'text/javascript'],
  '.css': ['text/css'],
  '.wasm': ['application/wasm'],
  '.png': ['image/png'],
  '.ico': ['image/x-icon', 'image/vnd.microsoft.icon'],
  '.xml': ['application/xml', 'text/xml'],
  '.txt': ['text/plain'],
};

/** A name's extension, dot included, or an empty string. */
export const extensionOf = (name) => /\.[a-z0-9]+$/.exec(name)?.[0] ?? '';

/** Every file under a folder, as paths from it with forward slashes, in order. */
export function filesUnder(folder) {
  const walk = (dir) =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [relative(folder, path).split(sep).join('/')];
    });
  return walk(folder).sort();
}

/** The address a file is read at: /merge-pdf for merge-pdf.html, / for index.html. */
export function addressOf(file) {
  if (!file.endsWith('.html')) return `/${file}`;
  return `/${file.slice(0, -'.html'.length)}`.replace(/(^|\/)index$/, '$1');
}

/** What a decoded path is answered with, given the folder's files: a file, a redirect, or the 404 page. */
export function answerFor(files, path) {
  const known = files instanceof Set ? files : new Set(files);
  const missing = { status: 404, file: '404.html' };
  if (!path.startsWith('/') || path.includes('\0') || path.includes('\\')) return missing;
  const name = path.slice(1);
  if (name === '_headers') return missing;
  if (path.endsWith('.html') && known.has(name)) return { status: 308, location: addressOf(name) };
  if (known.has(name)) return { status: 200, file: name };
  if (path === '/' || path.endsWith('/')) {
    if (known.has(`${name}index.html`)) return { status: 200, file: `${name}index.html` };
    const bare = name.replace(/\/+$/, '');
    return bare !== '' && known.has(`${bare}.html`) ? { status: 308, location: `/${bare}` } : missing;
  }
  if (known.has(`${name}.html`)) return { status: 200, file: `${name}.html` };
  return missing;
}

/** A _headers file as rules, in order. Anything it cannot read stops it, since Cloudflare would only drop the line. */
export function parseHeaders(text) {
  const rules = [];
  text.split('\n').forEach((line, index) => {
    if (line.trim() === '' || line.trimStart().startsWith('#')) return;
    if (line.length > 2000) throw new Error(`_headers line ${index + 1} is over 2,000 characters.`);
    if (!/^\s/.test(line)) {
      if (!/^(\/|https:\/\/)\S*$/.test(line)) throw new Error(`_headers line ${index + 1} is not a path or an https address.`);
      if ((line.match(/\*/g) ?? []).length > 1) throw new Error(`_headers line ${index + 1} has more than one *.`);
      rules.push({ pattern: line, headers: [] });
      return;
    }
    const header = /^\s+([A-Za-z0-9-]+):\s*(\S.*)$/.exec(line);
    if (!header || rules.length === 0) throw new Error(`_headers line ${index + 1} is not a header under a path.`);
    rules.at(-1).headers.push([header[1], header[2].trim()]);
  });
  if (rules.length > 100) throw new Error('_headers has more than 100 rules.');
  const empty = rules.find((rule) => rule.headers.length === 0);
  if (empty) throw new Error(`_headers gives no header for ${empty.pattern}.`);
  return rules;
}

function matcher(pattern) {
  const absolute = pattern.startsWith('https://');
  // Split at the first slash after the host, so a name stands for one label of the host or one part of the path.
  const cut = absolute ? pattern.indexOf('/', 'https://'.length) : 0;
  const turn = (text, one) =>
    text
      .split(/(:[A-Za-z]\w*|\*)/)
      .map((part) => (part === '*' ? '.*' : /^:[A-Za-z]/.test(part) ? one : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
      .join('');
  const host = absolute ? turn(cut === -1 ? pattern : pattern.slice(0, cut), '[^./]+') : 'https?://[^/]+';
  const path = turn(cut === -1 ? '/' : pattern.slice(cut), '[^/]+');
  return new RegExp(`^${host}${path}$`);
}

/** The headers a rule set adds at an address, by lower-case name; two rules setting one name are joined by a comma.
 * @returns {Record<string, string>} */
export function headersFor(rules, origin, path) {
  /** @type {Record<string, string>} */
  const found = {};
  for (const rule of rules) {
    if (!matcher(rule.pattern).test(`${origin}${path}`)) continue;
    for (const [name, value] of rule.headers) {
      const key = name.toLowerCase();
      found[key] = key in found ? `${found[key]}, ${value}` : value;
    }
  }
  return found;
}

/** Whether an origin is one of Cloudflare's own project addresses. */
export const isPagesDev = (origin) => new URL(origin).hostname.endsWith('.pages.dev');
