// Serves a built folder on this machine the way we read Cloudflare Pages' documentation (pages-rules.mjs), for the
// end-to-end tests of the upload. Test code: it listens on localhost only and answers GET and HEAD only.
//
// Usage: node scripts/serve-pages.mjs <folder> <port>

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { answerFor, contentTypes, defaultCacheControl, extensionOf, filesUnder, headersFor, parseHeaders } from './pages-rules.mjs';

const utf8 = new Set(['.html', '.js', '.mjs', '.css', '.txt']);

/** The Content-Type for a file. */
export function typeOf(name) {
  const extension = extensionOf(name);
  const type = contentTypes[extension]?.[0] ?? 'application/octet-stream';
  return utf8.has(extension) ? `${type}; charset=utf-8` : type;
}

/** @typedef {{ status: number, headers: Record<string, string>, body: Buffer | null }} Answer */

/** An answerer for a folder: status, headers and body for a method, address and request headers.
 * @returns {(method: string | undefined, address: string, requestHeaders?: Record<string, unknown>) => Answer} */
export function pagesAnswerer(folder, origin) {
  const files = new Set(filesUnder(folder));
  const rules = files.has('_headers') ? parseHeaders(readFileSync(join(folder, '_headers'), 'utf8')) : [];
  return (method, address, requestHeaders = {}) => {
    if (method !== 'GET' && method !== 'HEAD') return { status: 405, headers: { allow: 'GET, HEAD' }, body: null };
    let path;
    try {
      path = decodeURIComponent(address.split('?')[0]);
    } catch {
      return { status: 400, headers: {}, body: null };
    }
    if (!path.startsWith('/') || path.includes('\0')) return { status: 400, headers: {}, body: null };
    const answer = answerFor(files, path);
    /** @type {Record<string, string>} */
    const headers = {
      'access-control-allow-origin': '*',
      'cache-control': defaultCacheControl,
      'referrer-policy': 'strict-origin-when-cross-origin',
      ...headersFor(rules, origin, path),
    };
    if (answer.location) return { status: answer.status, headers: { ...headers, location: answer.location }, body: null };
    const body = readFileSync(join(folder, answer.file));
    headers['content-type'] = typeOf(answer.file);
    if (answer.status !== 200) return { status: answer.status, headers, body };
    headers.etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;
    if (requestHeaders['if-none-match'] === headers.etag) return { status: 304, headers, body: null };
    if (extensionOf(answer.file) !== '.png' && /\bgzip\b/.test(String(requestHeaders['accept-encoding'] ?? ''))) {
      return { status: 200, headers: { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' }, body: gzipSync(body) };
    }
    return { status: 200, headers, body };
  };
}

/**
 * Gives back a step that stops a server at once: it takes no new connection and ends every open one, and never waits.
 * A browser may keep a connection open after its page has loaded, and waiting for the server's own "closed" could then
 * last for ever, as it did once in Firefox.
 */
export function stopsAtOnce(server) {
  const open = new Set();
  server.on('connection', (socket) => {
    open.add(socket);
    socket.once('close', () => open.delete(socket));
  });
  return () => {
    server.close();
    for (const socket of open) socket.destroy();
  };
}

/** Starts the server. `origin` is the address the header rules are judged for: the one the site is built for.
 * @param {string} folder
 * @param {{ port?: number, host?: string, origin?: string, change?: (answer: Answer, address: string) => Answer }} [settings] */
export async function startPages(folder, { port = 0, host = 'localhost', origin = 'https://example.org', change = (answer) => answer } = {}) {
  const answerer = pagesAnswerer(folder, origin);
  const server = createServer((request, response) => {
    const address = request.url ?? '/';
    const answer = change(answerer(request.method, address, request.headers), address);
    response.writeHead(answer.status, answer.headers);
    response.end(request.method === 'HEAD' || answer.body === null ? undefined : answer.body);
  });
  const close = stopsAtOnce(server);
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, done);
  });
  return {
    origin: `http://${host}:${server.address().port}`,
    close,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [folder, port] = process.argv.slice(2);
  if (!folder || !/^\d+$/.test(port ?? '')) {
    console.error('Usage: node scripts/serve-pages.mjs <folder> <port>');
    process.exit(1);
  }
  const running = await startPages(folder, { port: Number(port) });
  console.log(`Serving ${folder}/ at ${running.origin}`);
}
