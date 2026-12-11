// The early listing estimate in a real browser (fix-listing-estimate, task 5.1), in Chromium and Firefox: on every PDF
// tool page, compress-json-bomb.pdf (140 KB, a listing of about 70 MB) is turned away as too many parts to check within
// a bound timed against a ready small file's reading in the same browser and run, instead of after qpdf writes the
// listing to its cap. A file whose first object stream has bytes after its zlib checksum, which browsers' decompressors
// treat differently, gets the same outcome in each browser; only its time may differ. Nothing of any file is sent (each
// test watches the requests), and the worker's console says nothing.

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { allPages } from '../../src/tools/queries';
import { tools } from '../../src/tools/registry';
import { expect, test } from './fixtures';
import { headersRead, violations, watch } from './no-upload';
import { toolFiles } from './tool-files';
import { heldTag } from './pages';
import { buildPdf } from '../unit/listing-estimate-helpers';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const tooMany = (name: string) => `${name} has too many parts inside for this tool to check.`;

/** Every declared tool page that takes PDFs; a held tool's test carries @held and runs against the full test build. */
const pdfPages = allPages(tools)
  .filter(({ tool, page }) => tool.widget && (page.accepts ?? tool.accepts).includes('application/pdf'))
  .map(({ tool, page }) => ({ path: `/${page.slug}`, id: tool.id }));

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

/** Picks `file` and gives the milliseconds until `shown` is visible. */
async function timedPick(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }, shown: ReturnType<Page['locator']>): Promise<number> {
  const started = Date.now();
  await page.locator('input[type=file]').first().setInputFiles(typeof file === 'string' ? fixture(file) : file);
  await expect(shown).toBeVisible({ timeout: 90_000 });
  return Date.now() - started;
}

/**
 * The shown line of a ready file, with its page count: a row of the file list, or a one-file page tool's file line
 * above its pages (never the hidden status line).
 */
const readyRow = (page: Page) => page.locator('astro-island :is(ol > li, p:not(.visually-hidden))', { hasText: /\d pages?, / }).first();
const turnedAway = (page: Page, name: string) => page.getByRole('heading', { name: tooMany(name) });

/**
 * Five objects of 14,000,000-byte strings, each in an object stream of its own; the first stream's packed data has two
 * bytes after its zlib checksum.
 */
function trailingDataFile(): Buffer {
  const streams = Array.from({ length: 5 }, (_, at) => {
    const num = 20 + at;
    const objects = [{ num: 5 + at, text: `(${'x'.repeat(14_000_000)})` }];
    const data = `${5 + at} 0 ${objects[0]!.text} `;
    const packed = new Uint8Array(deflateSync(Buffer.from(data, 'latin1')));
    return { num, objects, ...(at === 0 ? { packed: new Uint8Array([...packed, 0x41, 0x42]) } : {}) };
  });
  return Buffer.from(buildPdf({ sections: [{ xref: 'stream-flate', streams }] }));
}

test.describe('the early listing estimate @desktop', () => {
  for (const { path, id } of pdfPages) {
    test(`${path}: compress-json-bomb.pdf is turned away within 1.5 times a ready file's reading plus 1 s`, heldTag(id), async ({ page, context }) => {
      test.setTimeout(240_000);
      // The reference: a ready small file's reading on a fresh page (Fill a form's ready file has a field).
      await open(page, path);
      const ready = id === 'fill-pdf-form' ? 'form.pdf' : 'text.pdf';
      const reference = await timedPick(page, ready, readyRow(page));
      await open(page, path);
      const seen = watch(context, page);
      const crafted = await timedPick(page, 'compress-json-bomb.pdf', turnedAway(page, 'compress-json-bomb.pdf'));
      console.log(`${path} (${test.info().project.name}): reading ${ready} ${reference} ms, compress-json-bomb.pdf ${crafted} ms`);
      expect(crafted).toBeLessThanOrEqual(1.5 * reference + 1000);
      await headersRead(seen);
      expect(violations(seen, new URL(page.url()).origin, ['compress-json-bomb.pdf', 'compress-json-bomb'], toolFiles(id).all)).toEqual([]);
    });
  }

  test('/merge-pdf: a first object stream with bytes after its checksum gets the same outcome in each browser, its time recorded', async ({ page, context }) => {
    test.setTimeout(240_000);
    const consoleLines: string[] = [];
    page.on('console', (message) => consoleLines.push(message.text()));
    page.on('worker', (worker) => worker.on('console', (message) => consoleLines.push(message.text())));
    await open(page, '/merge-pdf');
    const seen = watch(context, page);
    const file = { name: 'trailing.pdf', mimeType: 'application/pdf', buffer: trailingDataFile() };
    const took = await timedPick(page, file, turnedAway(page, 'trailing.pdf'));
    console.log(`/merge-pdf (${test.info().project.name}): trailing-data shape turned away in ${took} ms`);
    expect(consoleLines).toEqual([]);
    await headersRead(seen);
    expect(violations(seen, new URL(page.url()).origin, ['trailing.pdf', 'trailing'], toolFiles('merge-pdf').all)).toEqual([]);
  });

  test('/merge-pdf: the worker says nothing on the crafted, a damaged and a ready file', async ({ page, context }) => {
    test.setTimeout(240_000);
    const consoleLines: string[] = [];
    page.on('console', (message) => consoleLines.push(message.text()));
    page.on('worker', (worker) => worker.on('console', (message) => consoleLines.push(message.text())));
    const problems: string[] = [];
    const secrets = ['compress-json-bomb.pdf', 'compress-json-bomb', 'damaged-xref.pdf', 'damaged-xref', 'text.pdf'];
    for (const [name, shown] of [
      ['compress-json-bomb.pdf', () => turnedAway(page, 'compress-json-bomb.pdf')],
      ['damaged-xref.pdf', () => page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })],
      ['text.pdf', () => readyRow(page)],
    ] as const) {
      await open(page, '/merge-pdf');
      // Watched from the pick on, as every no-upload test is: the page's own loading is not the file's.
      const seen = watch(context, page);
      await timedPick(page, name, shown());
      await headersRead(seen);
      problems.push(...violations(seen, new URL(page.url()).origin, secrets, toolFiles('merge-pdf').all));
    }
    expect(consoleLines).toEqual([]);
    expect(problems).toEqual([]);
  });
});
