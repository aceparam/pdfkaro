// Checks a published address against the folder that was uploaded (add-cloudflare-pages-target). It only reads: plain
// GET requests with ordinary browser headers, no sign-in, nothing sent. Run it straight after an upload.
//
//   npm run check:live -- <address> [expected origin]
//
// The second argument is for one deployment's own address, whose pages rightly name the project's address. It cannot
// show that no visitor is ever given a robot check or a cookie, only that these requests were not.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSiteOrigin } from '../src/site.ts';
import { addressOf, contentTypes, defaultCacheControl, extensionOf, filesUnder, headersFor, isPagesDev, parseHeaders } from './pages-rules.mjs';

const asBrowser = {
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-encoding': 'gzip, br',
  'accept-language': 'en',
  'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};
const compressed = new Set(['.html', '.js', '.mjs', '.css']);

/** The origin a built folder names in its home page's canonical tag. */
export function builtOrigin(folder) {
  const address = /<link rel="canonical" href="([^"]+)"/.exec(readFileSync(join(folder, 'index.html'), 'utf8'))?.[1];
  return address ? new URL(address).origin : null;
}

/** Everything wrong at an address, and what is worth knowing but not wrong. `at` is the origin its rules are judged for. */
export async function checkLive(address, { folder = 'dist-cloudflare', expected = address, at = address, get = fetch } = {}) {
  const problems = new Set();
  const notes = new Set();
  const files = filesUnder(folder);
  const rules = parseHeaders(readFileSync(join(folder, '_headers'), 'utf8'));
  const built = builtOrigin(folder);
  if (built !== expected) problems.add(`${folder}/ was built for ${built}, not ${expected}. Build it again for the right address.`);

  const ask = async (path) => {
    try {
      const response = await get(`${address}${path}`, { headers: asBrowser, redirect: 'manual' });
      return { status: response.status, headers: response.headers, body: Buffer.from(await response.arrayBuffer()) };
    } catch (error) {
      problems.add(`${path} could not be read (${error.cause?.code ?? error.message}).`);
      return null;
    }
  };

  /** What must hold for every answer, whatever it is. */
  const common = (path, { headers }) => {
    for (const [name, value] of Object.entries(headersFor(rules, at, path))) {
      if (name === 'cache-control') continue;
      const given = headers.get(name);
      if (given !== value) problems.add(`${path} has ${name} "${given ?? 'none'}", not "${value}".`);
    }
    if (!isPagesDev(at) && headers.get('x-robots-tag')) problems.add(`${path} asks search engines to leave it out (x-robots-tag "${headers.get('x-robots-tag')}").`);
    if (headers.get('set-cookie') !== null) problems.add(`${path} sets a cookie. The site sets none of its own.`);
    if (headers.get('speculation-rules') !== null) problems.add('A Speculation-Rules header is added. Turn Speed Brain off.');
    if (headers.get('link') !== null) problems.add(`${path} has an added Link header. Turn Early Hints off.`);
    if (headers.get('nel') !== null || headers.get('report-to') !== null) {
      const words = 'Cloudflare asks browsers to report failed requests (network error logging).';
      if (isPagesDev(at)) notes.add(`${words} On your own domain, turn it off before launch.`);
      else problems.add(`${words} Turn it off for the domain.`);
    }
  };

  const checkFile = async (file) => {
    const path = addressOf(file);
    const answer = await ask(path);
    if (!answer) return;
    if (answer.status !== 200) {
      problems.add(`${path} answers ${answer.status}, not 200.`);
      return;
    }
    common(path, answer);
    const extension = extensionOf(file);
    if (Buffer.compare(answer.body, readFileSync(join(folder, file))) !== 0) problems.add(`${path} is not the file that was built: something was added or changed on the way.`);
    const type = (answer.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    // Pages gave the icon no type on 22 Dec 2026. Browsers read an icon by its bytes, so that is worth knowing and not wrong.
    if (extension === '.ico' && type === '') notes.add(`${path} is sent with no content type.`);
    else if (!contentTypes[extension].includes(type)) problems.add(`${path} is sent as "${type}".`);
    if (compressed.has(extension) && answer.body.length > 1024 && !/^(gzip|br|zstd)$/.test(answer.headers.get('content-encoding') ?? '')) problems.add(`${path} is sent uncompressed.`);
    if (extension === '.wasm' && answer.headers.get('content-encoding') === null) notes.add(`${path} is sent uncompressed.`);
    const cache = headersFor(rules, at, path)['cache-control'] ?? defaultCacheControl;
    if (answer.headers.get('cache-control') !== cache) problems.add(`${path} has cache-control "${answer.headers.get('cache-control') ?? 'none'}", not "${cache}".`);
  };

  const queue = files.filter((file) => file !== '_headers' && file !== '404.html');
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (queue.length > 0) await checkFile(queue.shift());
    }),
  );

  const page = files.find((file) => /^[a-z0-9-]+\.html$/.test(file) && file !== 'index.html' && file !== '404.html');
  const redirected = await ask(`/${page}`);
  if (redirected && (![301, 302, 307, 308].includes(redirected.status) || new URL(redirected.headers.get('location') ?? '', address).pathname !== addressOf(page))) {
    problems.add(`/${page} does not redirect to ${addressOf(page)}.`);
  }

  // Made-up names, new each time, so no earlier answer is kept for them.
  const made = randomBytes(6).toString('hex');
  const missing = await ask(`/no-such-page-${made}`);
  if (missing) {
    common(`/no-such-page-${made}`, missing);
    if (missing.status !== 404) problems.add(`A wrong address answers ${missing.status}, not 404.`);
    if (Buffer.compare(missing.body, readFileSync(join(folder, '404.html'))) !== 0) problems.add('A wrong address does not show the 404 page as built.');
  }
  const missingFile = await ask(`/_astro/no-such-file-${made}.js`);
  if (missingFile) {
    if (missingFile.status !== 404) problems.add(`A missing program answers ${missingFile.status}, not 404.`);
    notes.add(`A missing program's answer has cache-control "${missingFile.headers.get('cache-control') ?? 'none'}".`);
  }
  return { problems: [...problems].sort(), notes: [...notes].sort(), checked: files.length - 1 };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [address, expected = address] = process.argv.slice(2);
  if (!address || ![address, expected].every((each) => isSiteOrigin(each) && each.startsWith('https://'))) {
    console.error('Usage: npm run check:live -- https://<the address> [https://<the address the build is for>]');
    process.exit(1);
  }
  if (!existsSync('dist-cloudflare/_headers')) {
    console.error('There is no dist-cloudflare/ folder. Run npm run build:cloudflare first, or unzip the uploaded zip into it.');
    process.exit(1);
  }
  const { problems, notes, checked } = await checkLive(address, { expected });
  for (const note of notes) console.log(`Note: ${note}`);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`${address} serves the ${checked} files that were built, with the headers they should have.`);
}
