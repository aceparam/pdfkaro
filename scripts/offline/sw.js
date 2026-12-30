// PDFkaro's service worker (add-offline-support), only in a build made with PDFKARO_OFFLINE=on. It keeps copies of the
// site's own pages, scripts, styles and libraries, so a tool that was opened and used once also opens with no connection.
// It never sees a visitor's file: files are read in the page and its workers and are never requested from anywhere.
//
// Kept: only a plain GET of a file this build lists, with no query. The list is written in by scripts/offline.mjs.
// Pages are asked for from the site first, so a visitor online always gets the latest; files whose name holds a hash of
// their contents are taken from the copy. A new build has its own store, and the old one is deleted when it takes over.
const version = '__VERSION__';
// eslint-disable-next-line no-undef
const files = new Set(__FILES__);
/** What each page needs before anything is chosen, so a kept page is never kept without its scripts and styles. */
// eslint-disable-next-line no-undef
const needs = __NEEDS__;
const store = `pdfkaro-${version}`;
const base = new URL('./', self.location.href);

/** The listed name of an address, or null for one this worker must leave to the browser. */
function listed(address) {
  const url = new URL(address);
  if (url.origin !== base.origin || url.search !== '' || !url.pathname.startsWith(base.pathname)) return null;
  let path;
  try {
    path = decodeURIComponent(url.pathname.slice(base.pathname.length));
  } catch {
    return null;
  }
  return files.has(path) ? path : null;
}

/** Keeps a good answer. A device with no room left goes on without the copy. */
async function keep(path, answer) {
  if (!answer.ok || answer.type !== 'basic' || answer.redirected) return;
  try {
    const cache = await caches.open(store);
    await cache.put(new URL(path, base).href, answer);
  } catch {
    // Nothing to do: the page already has its answer.
  }
}

const copy = async (path) => (await caches.open(store)).match(new URL(path, base).href, { ignoreVary: true });

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('pdfkaro-') && name !== store) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const path = listed(request.url);
  if (path === null) return;
  const hashed = path.startsWith('_astro/');
  event.respondWith(
    (async () => {
      const held = hashed ? await copy(path) : undefined;
      if (held) return held;
      try {
        const answer = await fetch(request);
        event.waitUntil(keep(path, answer.clone()));
        return answer;
      } catch (error) {
        const old = hashed ? undefined : await copy(path);
        if (old) return old;
        throw error;
      }
    })(),
  );
});

// The first page opened loaded its own files before this worker was there. It names them once, and they are kept too.
self.addEventListener('message', (event) => {
  if (!Array.isArray(event.data) || event.data.length > 500) return;
  const paths = new Set(event.data.filter((each) => typeof each === 'string').map((each) => (URL.canParse(each) ? listed(each) : null)));
  paths.delete(null);
  for (const path of [...paths]) if (Object.hasOwn(needs, path)) for (const each of needs[path]) paths.add(each);
  event.waitUntil(
    Promise.all(
      [...paths].map(async (path) => {
        if (await copy(path)) return;
        const answer = await fetch(new URL(path, base).href).catch(() => null);
        if (answer) await keep(path, answer);
      }),
    ),
  );
});
