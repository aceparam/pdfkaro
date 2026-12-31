// WebP and TIFF to PDF in a real browser, at a phone width and a desktop width, with the real engine
// (add-heic-webp-tiff-to-pdf, tasks 7.1 and 8.1): its two pages, every state, the keyboard, HEIC refused on the page,
// the size limits, and the promise that nothing about a picture, its name or its details leaves the device.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from '@cantoo/pdf-lib';
import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { createQpdf } from '../../src/engines/qpdf';
import { headersRead, traces, violations, watch, type Seen } from './no-upload';
import { toolFiles } from './tool-files';
import { strictPdf } from '../unit/strict-flate';
import { buildTiff, plainEntries } from '../unit/tiff-helpers';
import { webpWithDetails } from '../unit/webp-helpers';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => readFileSync(join(here, '../fixtures/webp-tiff', name));
const typeOf = (name: string) =>
  name.endsWith('.webp') ? 'image/webp' : name.endsWith('.tif') ? 'image/tiff' : name.endsWith('.heic') ? 'image/heic' : name.endsWith('.png') ? 'image/png' : name.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream';
const named = (name: string, from: string | Buffer) => ({ name, mimeType: typeOf(name), buffer: typeof from === 'string' ? fixture(from) : from });

const picker = (page: Page) => page.locator('input[type=file]').first();
const mainButton = (page: Page) => page.getByRole('button', { name: 'Convert and download' });
const summary = (page: Page) => page.locator('p[tabindex="-1"]');
const items = (page: Page) => page.locator('astro-island ol > li');
const status = (page: Page) => page.locator('[role=status]').first();
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function open(page: Page, path = '/tiff-to-pdf') {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

type Given = { name: string; mimeType: string; buffer: Buffer };
async function pick(page: Page, files: Given[]) {
  await picker(page).setInputFiles(files);
  await expect(items(page).first()).toBeVisible();
  await expect(items(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 20000 });
}

async function convertAndDownload(page: Page, atResult?: () => Promise<void>) {
  await mainButton(page).click();
  await expect(page.getByRole('heading', { name: 'Your PDF is ready' })).toBeVisible({ timeout: 30000 });
  await atResult?.();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download' }).click()]);
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync((await download.path())!)) };
}

/** An uncompressed 8-bit grey TIFF of the given size, written straight into a Buffer (buildTiff is slow at this size). */
function greyTiff(width: number, height: number): Buffer {
  const data = width * height;
  const out = Buffer.alloc(8 + data + 2 + 9 * 12 + 4);
  out.write('II*\0', 0, 'latin1');
  const at = 8 + data;
  out.writeUInt32LE(at, 4);
  for (let index = 0; index < data; index += 4096) out[8 + index] = index & 0xff;
  const entries: [number, number, number][] = [
    [256, 4, width],
    [257, 4, height],
    [258, 3, 8],
    [259, 3, 1],
    [262, 3, 1],
    [273, 4, 8],
    [277, 3, 1],
    [278, 4, height],
    [279, 4, data],
  ];
  out.writeUInt16LE(entries.length, at);
  entries.forEach(([tag, type, value], index) => {
    const start = at + 2 + index * 12;
    out.writeUInt16LE(tag, start);
    out.writeUInt16LE(type, start + 2);
    out.writeUInt32LE(1, start + 4);
    if (type === 3) out.writeUInt16LE(value, start + 8);
    else out.writeUInt32LE(value, start + 8);
  });
  return out;
}

async function qpdf() {
  return createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
}
async function checked(bytes: Uint8Array) {
  const tool = await qpdf();
  tool.write('/r.pdf', bytes);
  return tool.call(['--check', '/r.pdf']).code;
}
async function decoded(bytes: Uint8Array) {
  const tool = await qpdf();
  tool.write('/r.pdf', bytes);
  tool.call(['--qdf', '--object-streams=disable', '--decode-level=generalized', '/r.pdf', '/q.pdf']);
  return Buffer.from(tool.read('/q.pdf')).toString('latin1');
}

// Every test of this tool's page carries its tag (hold-phase-2-tools, design decision 9): @held while the tool is held
// back, so they run in the full test build's projects only, and move to the published build when it is released. Not
// re-indented, so every multi-line string keeps its bytes.
test.describe('WebP and TIFF to PDF', heldTag('webp-tiff-to-pdf'), () => {
test.describe('the two pages', () => {
  for (const each of [
    { path: '/webp-to-pdf', title: 'Convert WebP to PDF in your browser - PDFkaro', heading: 'Convert WebP to PDF', sentence: 'Turn one or more WebP pictures into one PDF. Files stay on your device.' },
    {
      path: '/tiff-to-pdf',
      title: 'Convert TIFF to PDF in your browser - PDFkaro',
      heading: 'Convert TIFF to PDF',
      sentence: 'Turn TIFF scans and faxes into one PDF, every page included. Files stay on your device.',
    },
  ]) {
    test(`${each.path} has its own title, heading and sentence, and a picker that names WebP and TIFF extensions`, async ({ page }) => {
      await open(page, each.path);
      await expect(page).toHaveTitle(each.title);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(each.heading);
      await expect(page.getByText(each.sentence)).toBeVisible();
      await expect(picker(page)).toHaveAttribute('accept', 'image/webp,image/tiff,image/jpeg,image/png,.webp,.tif,.tiff');
      await noSidewaysScroll(page);
    });
  }

  test('no HEIC page is published, and the home page lists the two after Image to PDF', async ({ page, request }) => {
    expect((await request.get('/heic-to-pdf')).status()).toBe(404);
    await page.goto('/');
    const links = await page.locator('main li a').allTextContents();
    expect(links.indexOf('WebP to PDF')).toBeGreaterThan(links.indexOf('Image to PDF'));
    expect(links.indexOf('TIFF to PDF')).toBeGreaterThan(links.indexOf('WebP to PDF'));
    expect(links).not.toContain('HEIC to PDF');
  });

  test('every other page keeps its picker attribute as before', async ({ page }) => {
    for (const [path, accept] of [
      ['/jpg-to-pdf', 'image/jpeg,image/png'],
      ['/merge-pdf', 'application/pdf'],
    ] as const) {
      await open(page, path);
      await expect(picker(page)).toHaveAttribute('accept', accept);
    }
    await open(page, '/sign-pdf');
    await picker(page).setInputFiles(join(here, '../fixtures/text.pdf'));
    await page.getByRole('radio', { name: 'Use a picture of it' }).check();
    await expect(page.locator('input[type=file][accept="image/jpeg,image/png"]')).toHaveCount(1);
  });
});

test.describe('converting', () => {
  test('lists a WebP and a three-page TIFF with their rows, reorders by keyboard, converts and downloads one PDF', async ({ page }) => {
    await open(page);
    await picker(page).setInputFiles([named('cover.webp', 'lossy.webp'), named('scan.tif', 'three-pages.tif')]);
    // While reading, each row says "Getting ready", with a Remove button naming its file.
    await expect(page.getByRole('button', { name: 'Remove cover.webp' })).toBeVisible();
    await expect(items(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 20000 });
    await expect(items(page).nth(0)).toContainText('198 bytes');
    await expect(items(page).nth(1)).toContainText(/^scan\.tif3 pages, 1 KB/);
    await expect(summary(page)).toContainText('2 files, 4 pages,');
    await expect(page.locator('astro-island ol img')).toHaveCount(2, { timeout: 20000 });
    await page.getByRole('button', { name: 'Move scan.tif up' }).focus();
    await page.keyboard.press('Enter');
    await expect(status(page)).toContainText('scan.tif moved to place 1 of 2.');
    const { name, bytes } = await convertAndDownload(page, () => expectNextSteps(page, ['Compress PDF', 'Merge PDF', 'Add page numbers']));
    expect(name).toBe('scan.pdf');
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4);
    expect(await checked(bytes)).toBe(0);
  });

  test('rgba-associated.tif gives a PDF whose every Flate stream a strict zlib reader reads (fix-zlib-writer)', async ({ page }) => {
    // Before fix-zlib-writer, the built worker wrote this file's soft mask with a distance past the data's start: PDF.js
    // drew it, Node's zlib (as qpdf, Adobe Reader and Preview) refused it, "invalid distance too far back".
    await open(page);
    await pick(page, [named('rgba-associated.tif', 'rgba-associated.tif')]);
    const { bytes } = await convertAndDownload(page);
    const strict = await strictPdf(bytes);
    expect(strict.streams).toBeGreaterThanOrEqual(2);
    expect(strict.refused, strict.first).toBe(0);
  });

  test('takes a JPG on the WebP page', async ({ page }) => {
    await open(page, '/webp-to-pdf');
    await pick(page, [named('photo.jpg', readFileSync(join(here, '../fixtures/pictures/tall.jpg')))]);
    const { bytes } = await convertAndDownload(page, () => expectNextSteps(page, ['Compress PDF', 'Merge PDF', 'Add page numbers']));
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  test('Cancel stops the job and leaves the list as it was', async ({ page }) => {
    await open(page);
    await pick(page, [named('page.tif', 'g4-a4-600dpi.tif'), named('cover.webp', 'lossy.webp')]);
    await mainButton(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(mainButton(page)).toBeVisible();
    await expect(items(page)).toHaveCount(2);
  });
});

test.describe('HEIC and other refused files', () => {
  test('a mixed drop of two HEICs and a text file: the exact refusal lines, and nothing sent to the worker', async ({ page }) => {
    const sent: string[] = [];
    page.on('worker', (worker) => worker.evaluate(() => 0).catch(() => {}));
    await open(page, '/webp-to-pdf');
    await page.evaluate(() => {
      const original = Worker.prototype.postMessage;
      (window as unknown as { sentTypes: string[] }).sentTypes = [];
      Worker.prototype.postMessage = function (message: unknown, ...rest: unknown[]) {
        (window as unknown as { sentTypes: string[] }).sentTypes.push(String((message as { type?: unknown })?.type));
        return (original as (...args: unknown[]) => void).call(this, message, ...rest);
      };
    });
    await picker(page).setInputFiles([named('a.heic', 'photo.heic'), named('b.heic', 'photo.heic'), named('notes.tif', Buffer.from('This is a text file named like a TIFF.'))]);
    const expected =
      'a.heic is a HEIC photo, which this tool cannot read. b.heic is a HEIC photo, which this tool cannot read. ' +
      'Open them in a photo app, save copies as JPGs, and add the copies. ' +
      'notes.tif is not a WebP, TIFF, JPG or PNG picture, so it was not added. To add a picture of another kind, save it as a JPG or PNG first.';
    await expect(page.getByText(expected)).toBeVisible({ timeout: 20000 });
    sent.push(...(await page.evaluate(() => (window as unknown as { sentTypes: string[] }).sentTypes)));
    expect(sent).not.toContain('inspect');
  });

  test('one HEIC, named like a WebP, gets the HEIC sentence', async ({ page }) => {
    await open(page, '/webp-to-pdf');
    await picker(page).setInputFiles([named('photo.webp', 'photo.heic')]);
    await expect(page.getByText('photo.webp is a HEIC photo, which this tool cannot read. Open it in a photo app, save a copy as a JPG, and add the copy.')).toBeVisible({ timeout: 20000 });
  });

  test('a damaged TIFF with a good picture is named and can be left out', async ({ page }) => {
    await open(page);
    await pick(page, [named('cover.webp', 'lossy.webp'), named('broken.tif', 'damaged.tif')]);
    await expect(page.getByRole('heading', { name: 'broken.tif is damaged and cannot be read.' })).toBeVisible();
    await page.getByRole('button', { name: 'Leave this file out' }).click();
    await expect(items(page)).toHaveCount(1);
    await expect(mainButton(page)).toBeVisible();
  });

  test('a TIFF coded in a way this tool cannot read, alone, offers to choose another', async ({ page }) => {
    await open(page);
    await pick(page, [named('odd.tif', 'float.tif')]);
    await expect(page.getByRole('heading', { name: 'odd.tif is saved in a way this tool cannot read.' })).toBeVisible();
    await expect(page.getByText('Open it in a photo or scanning app, save a copy as a PNG or JPG, and add the copy.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose another file' })).toBeVisible();
  });
});

test.describe('size limits', () => {
  test('a WebP of 50 million pixels gets the notice and no thumbnail, and the main button works', async ({ page }) => {
    await open(page, '/webp-to-pdf');
    await pick(page, [named('big.webp', 'big-50mp.webp')]);
    await expect(page.getByRole('heading', { name: 'big.webp has 50 million pixels' })).toBeVisible();
    await expect(page.locator('astro-island ol img')).toHaveCount(0);
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('a WebP of 268 million pixels is refused, in pixels, with its row words', async ({ page }) => {
    await open(page, '/webp-to-pdf');
    await pick(page, [named('huge.webp', 'claim-268mp.webp')]);
    await expect(page.getByRole('heading', { name: 'huge.webp has 268 million pixels. This tool can convert pictures of up to 100 million pixels.' })).toBeVisible();
    await expect(page.getByText('Open it in a photo app, save a smaller copy, and add the copy.', { exact: true })).toBeVisible();
    await expect(items(page).first()).toContainText('Too large to convert');
  });

  test('a fax claiming 60,000 by 60,000 pixels is refused in pixels', async ({ page }) => {
    await open(page);
    await pick(page, [named('scan.tif', 'claim-60000-g4.tif')]);
    await expect(page.getByRole('heading', { name: 'scan.tif has a page of 60,000 by 60,000 pixels, which would take about 429.2 MB of memory. This tool can convert pages that take up to 256 MB.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose another file' })).toBeVisible();
  });

  test('two files over the shared budget: the second is refused, and removing the first lists it again', async ({ page }) => {
    // Each claims about 1.5 GiB of work in a few bytes (each page's unpacking, and its packing at packWeight: three pages of
    // 500 MiB of work); together they pass 2 GiB.
    const big = () => Buffer.from(buildTiff(Array.from({ length: 3 }, () => ({ entries: plainEntries(16384, 8000, { compression: 32773 }), strips: [new Uint8Array(4)] }))));
    await open(page);
    await pick(page, [named('first.tif', big()), named('second.tif', big())]);
    await expect(page.getByRole('heading', { name: 'second.tif would take this tool past what it can convert in one go.' })).toBeVisible();
    await expect(page.getByText('Convert it on its own, or in a second PDF.', { exact: true })).toBeVisible();
    await expect(items(page).nth(1)).toContainText('Too large to convert');
    await page.getByRole('button', { name: 'Remove first.tif' }).click();
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).first()).toContainText('3 pages');
    await expect(page.getByRole('heading', { name: /would take this tool past/ })).toHaveCount(0);
  });

  test('a TIFF of 20,001 pages gets the notice naming it', async ({ page }) => {
    test.setTimeout(120_000);
    const path = join(tmpdir(), 'pdfkaro-20001-pages.tif');
    writeFileSync(path, buildTiff(Array.from({ length: 20_001 }, () => ({ entries: plainEntries(2, 2), strips: [new Uint8Array(4)] }))));
    await open(page);
    await picker(page).setInputFiles({ name: 'scan.tif', mimeType: 'image/tiff', buffer: readFileSync(path) });
    await expect(page.getByRole('heading', { name: 'scan.tif has more than 20,000 pages' })).toBeVisible({ timeout: 60000 });
    await expect(mainButton(page)).toBeVisible();
  });

  test('files adding up to more than 100 MB are warned about @desktop', async ({ page }) => {
    test.setTimeout(120_000);
    // Written to disk: Playwright takes buffers of at most 50 MB.
    const folder = join(tmpdir(), 'pdfkaro-grey-56mb');
    mkdirSync(folder, { recursive: true });
    const big = greyTiff(8000, 7000);
    const paths = ['a.tif', 'b.tif'].map((name) => join(folder, name));
    for (const path of paths) writeFileSync(path, big);
    await open(page);
    await picker(page).setInputFiles(paths);
    await expect(items(page)).toHaveCount(2, { timeout: 30000 });
    await expect(items(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 60000 });
    await expect(page.getByRole('heading', { name: 'These files add up to more than 100 MB' })).toBeVisible();
    await expect(mainButton(page)).toBeVisible();
  });
});

test('says the tool could not be loaded when the engine cannot be fetched', async ({ page }) => {
  await open(page);
  await page.route(/webp-tiff-to-pdf-[A-Za-z0-9_-]{8}\.js$/, (route) => route.abort());
  await picker(page).setInputFiles([named('cover.webp', 'lossy.webp')]);
  await expect(page.getByText('The tool could not be loaded. Check your connection and try again.').first()).toBeVisible({ timeout: 30000 });
});

// Nothing is uploaded.

const filesAfterPick = () => toolFiles('webp-tiff-to-pdf').all;
const paths = (seen: Seen[]) => seen.map((request) => new URL(request.url).pathname);

test.describe('nothing is uploaded', () => {
  test('picks a WebP with details, a TIFF and a HEIC under telling names, reorders, converts and downloads', async ({ page, context, baseURL }) => {
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    await open(page, '/webp-to-pdf');
    const seen = watch(context, page);
    await picker(page).setInputFiles([named('qz7holiday.webp', Buffer.from(webpWithDetails('SECRET'))), named('zx9scan.tif', 'g4.tif'), named('qz7phone.heic', 'photo.heic')]);
    await expect(items(page)).toHaveCount(2);
    await expect(items(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 20000 });
    await page.getByRole('button', { name: 'Move zx9scan.tif up' }).click();
    const { name, bytes } = await convertAndDownload(page);
    expect(name).toBe('zx9scan.pdf');
    const secrets = ['qz7holiday.webp', 'qz7holiday', 'zx9scan.tif', 'zx9scan', 'qz7phone.heic', 'qz7phone', 'SECRET-EXIF', 'SECRET-GPS', 'SECRET-XMP', 'SECRET-UNKNOWN', 'SECRET-AFTER-RIFF'];
    await headersRead(seen);
    // The result's next steps, named, are plain addresses holding nothing of the file (add-next-steps).
    await expectNextStepAddresses(page, secrets, ['Compress PDF', 'Merge PDF', 'Add page numbers']);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const fetched = paths(seen);
    for (const wanted of [/\/webp-tiff-to-pdf-/, /\/picture-[A-Za-z0-9_-]{8}\.js$/, /\/picture-pages-/, /\/picture-thumbnail-/, /\/pdflib-/, /\/fflate-/]) {
      expect(fetched.some((path) => wanted.test(path)), String(wanted)).toBe(true);
    }
    for (const other of [/\/qpdf-/, /\.wasm$/, /\/pdf-[A-Za-z0-9_-]{8}\.js$/, /\/pdf\.worker/, /\/pdfjs-data-/, /\/thumbnail-/, /\/plain-/, /\/shrink-/, /\/images-to-pdf-/]) {
      expect(fetched.some((path) => other.test(path)), String(other)).toBe(false);
    }
    const text = await decoded(bytes);
    for (const secret of ['SECRET', 'qz7holiday', 'zx9scan', 'qz7phone']) expect(text).not.toContain(secret);
    const held = await traces(page, context);
    expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
    for (const secret of secrets) {
      expect(held.title).not.toContain(secret);
      for (const line of consoleText) expect(line).not.toContain(secret);
    }
    const address = new URL(page.url());
    expect(address.search).toBe('');
    expect(address.hash).toBe('');
  });

  test('a WebP the browser cannot decode: named on the page, nothing sent, stored or written to the console', async ({ page, context, baseURL }) => {
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    await open(page, '/webp-to-pdf');
    // Watched from before the pick to the end, as the first no-upload test does: damage found while converting is
    // found in the browser, and nothing is sent about it (stage 2 round 2, privacy).
    const seen = watch(context, page);
    // A WebP whose structure passes but whose data is not a picture.
    const lossy = fixture('lossy.webp');
    const broken = Buffer.from(lossy);
    for (let index = 40; index < broken.length; index++) broken[index] = 0x55;
    await pick(page, [named('cover.webp', 'lossy.webp'), named('qz7broken.webp', broken)]);
    await mainButton(page).click();
    // Damage found only while converting: the list comes back as it was, that file marked and named (stage 2, code C1).
    await expect(page.getByRole('heading', { name: 'qz7broken.webp is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('Open it in a photo app, save a copy, and add the copy.', { exact: true })).toBeVisible();
    // The main button is not drawn while a damaged file is listed, so focus goes to the notice's own button (stage 2, U2).
    await expect(page.getByRole('button', { name: 'Leave this file out' })).toBeFocused();
    await expect(items(page)).toHaveCount(2);
    await expect(items(page).nth(0)).toContainText('cover.webp');
    await expect(items(page).nth(1)).toContainText('Damaged and cannot be read');
    await page.getByRole('button', { name: 'Leave this file out' }).click();
    await expect(items(page)).toHaveCount(1);
    await expect(mainButton(page)).toBeVisible();
    for (const line of consoleText) expect(line).not.toContain('qz7broken');
    const secrets = ['qz7broken.webp', 'qz7broken', 'cover.webp'];
    await headersRead(seen);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const held = await traces(page, context);
    expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
    for (const secret of secrets) expect(held.title).not.toContain(secret);
    const address = new URL(page.url());
    expect(address.search).toBe('');
    expect(address.hash).toBe('');
  });
});
});
