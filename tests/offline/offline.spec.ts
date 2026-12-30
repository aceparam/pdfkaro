// Offline support (add-offline-support): a tool opened and used once works again with the site's server stopped, what is
// kept holds only the site's own files, a new build replaces the old copies, and "remove" takes everything away.
import { createServer, type Server } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from '../e2e/fixtures';

const port = 4570;
const site = `http://localhost:${port}`;
const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = (name: string) => join(root, 'tests/fixtures', name);
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.xml': 'application/xml', '.ico': 'image/x-icon' };

let folder: string;
let server: Server | undefined;
let asked: string[] = [];

const listen = () =>
  new Promise<void>((done) => {
    server = createServer((request, response) => {
      const path = new URL(request.url!, site).pathname;
      asked.push(`${request.method} ${request.url}`);
      for (const name of path === '/' ? ['index.html'] : [path.slice(1), `${path.slice(1)}.html`]) {
        const file = join(folder, name);
        if (!statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
        response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'text/plain', 'Cache-Control': 'no-store' });
        response.end(readFileSync(file));
        return;
      }
      response.writeHead(404).end();
    }).listen(port, done);
  });
const stop = () =>
  new Promise<void>((done) => {
    if (!server) return done();
    server.close(() => done());
    server.closeAllConnections();
    server = undefined;
  });

test.beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'pdfkaro-offline-'));
  cpSync(join(root, 'dist-offline'), folder, { recursive: true });
  asked = [];
  await listen();
});
test.afterEach(async () => {
  await stop();
  rmSync(folder, { recursive: true, force: true });
});

const ready = (page: Page) => page.waitForFunction(() => navigator.serviceWorker.controller !== null);
const kept = (page: Page) =>
  page.evaluate(async () => {
    const found: { store: string; path: string }[] = [];
    for (const store of await caches.keys()) for (const request of await (await caches.open(store)).keys()) found.push({ store, path: new URL(request.url).pathname + new URL(request.url).search });
    return found;
  });
async function merge(page: Page) {
  await page.locator('input[type="file"]').setInputFiles([fixture('text.pdf'), fixture('multilingual.pdf')]);
  await page.getByRole('button', { name: 'Merge and download' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).or(page.getByRole('button', { name: 'Download' })).first().click();
  return readFileSync((await (await download).path())!);
}

test('a tool used once merges files again with the server stopped', async ({ page }) => {
  await page.goto(`${site}/merge-pdf`);
  await ready(page);
  const first = await merge(page);
  expect(first.subarray(0, 5).toString()).toBe('%PDF-');
  await expect.poll(async () => (await kept(page)).map((each) => each.path)).toContain('/merge-pdf');

  await stop();
  await page.goto(`${site}/merge-pdf`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const again = await merge(page);
  expect(again.length).toBe(first.length);

  // A tool never opened is not there, and nothing pretends it is.
  await expect(page.goto(`${site}/split-pdf`)).rejects.toThrow(/ERR_/);
});

test("only the site's own listed files are kept, with no trace of the visitor's file", async ({ page }) => {
  await page.goto(`${site}/merge-pdf?private=1`);
  await ready(page);
  await merge(page);
  const listed = JSON.parse(/new Set\((\[.*?\])\)/.exec(readFileSync(join(folder, 'sw.js'), 'utf8'))![1]!) as string[];
  const found = await kept(page);
  expect(found.length).toBeGreaterThan(10);
  for (const { path } of found) expect(listed).toContain(path.slice(1));
  expect(asked.filter((each) => !each.startsWith('GET '))).toEqual([]);
  expect(asked.join('\n')).not.toMatch(/multilingual|text\.pdf/);
  const others = await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length, document.cookie]);
  expect(others).toEqual([0, 0, 0, '']);
});

test('online, a changed page is shown at once, and a new build drops the old copies', async ({ page }) => {
  await page.goto(`${site}/merge-pdf`);
  await ready(page);
  await expect.poll(async () => (await kept(page)).length).toBeGreaterThan(5);
  const before = new Set((await kept(page)).map((each) => each.store));
  const html = join(folder, 'merge-pdf.html');
  writeFileSync(html, readFileSync(html, 'utf8').replace('<h1', '<p id="fresh">New words</p><h1'));
  const worker = join(folder, 'sw.js');
  writeFileSync(worker, readFileSync(worker, 'utf8').replace(/const version = '[0-9a-f]+'/, "const version = 'next'"));
  await page.reload();
  await expect(page.locator('#fresh')).toBeVisible();
  await expect.poll(async () => [...new Set((await kept(page)).map((each) => each.store))]).toEqual(['pdfkaro-next']);
  expect(before.has('pdfkaro-next')).toBe(false);
});

test('a build that removes it leaves nothing behind', async ({ page }) => {
  await page.goto(`${site}/merge-pdf`);
  await ready(page);
  await expect.poll(async () => (await kept(page)).length).toBeGreaterThan(5);
  writeFileSync(join(folder, 'sw.js'), readFileSync(join(root, 'scripts/offline/remove-sw.js')));
  await page.evaluate(async () => void (await (await navigator.serviceWorker.getRegistration())?.update()));
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
});
