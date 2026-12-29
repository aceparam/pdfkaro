// Extract images in a real browser, at a phone width and a desktop width, with the real engine: the page and its
// words, choosing a file, a zip and a single picture downloaded and read back, Cancel, every state, the keyboard, and
// the promise that nothing about a file, its pictures or its password leaves the device (add-extract-images).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { type BrowserContext, type FileChooser, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps, expectNoNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { headersRead, traces, violations, watch, type Seen } from './no-upload';
import { toolFiles } from './tool-files';
import { buildFolder, heldTag } from './pages';
import { formChainsPdf } from '../unit/extract-hostile-helpers';
import { detailTexts, holds, jpegProblems, pictureKind } from '../unit/extract-helpers';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const password = 'open-sesame';

const path = '/extract-images-from-pdf';
const words = {
  title: 'Extract images from a PDF in your browser - PDFkaro',
  description: 'Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded.',
  heading: 'Extract images from a PDF',
  sentence: 'Save the pictures inside a PDF as JPG and PNG files. Your file stays on your device.',
  button: 'Extract images and download',
  done: 'Your download is ready',
  failed: 'The pictures could not be copied out.',
  none: 'No pictures could be copied out of this file.',
  noneAdvice: 'Text and drawn shapes are not pictures, and some kinds of picture cannot be copied out (listed below). PDF to JPG can make a picture of each whole page.',
};
const notes = [
  'The pictures hold the same picture data as in the PDF: JPGs without camera details, other pictures as PNG without loss. Neither keeps a colour profile. The PDF itself was not changed.',
  'Some kinds of pictures are not copied out. The list is below the tool.',
  'Transparency is not kept: see-through parts may show black, white or whatever the file stores there, which can be part of the picture the PDF hides.',
];

const picker = (page: Page) => page.locator('input[type=file]').first();
const mainButton = (page: Page) => page.getByRole('button', { name: words.button });
const rows = (page: Page) => page.locator('astro-island ol > li');
const resultHeading = (page: Page) => page.getByRole('heading', { name: words.done });
const failedHeading = (page: Page) => page.getByRole('heading', { name: words.failed });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function open(page: Page) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

type Given = string | { name: string; mimeType: string; buffer: Buffer };
async function pick(page: Page, file: Given) {
  await picker(page).setInputFiles(typeof file === 'string' ? (isAbsolute(file) ? file : fixture(file)) : file);
}
/** Picks a file and waits until it has been read and the main button works. */
async function pickReady(page: Page, file: Given) {
  await pick(page, file);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).filter({ hasText: /Getting ready|Trying the password/ })).toHaveCount(0, { timeout: 30000 });
  await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
}

/** Notes the type of every blob address the page makes, so the download's type can be read without fetching it. */
async function noteTypes(page: Page) {
  await page.evaluate(() => {
    const types = new Map<string, string>();
    (window as unknown as { madeTypes: Map<string, string> }).madeTypes = types;
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (object: Blob | MediaSource) => {
      const url = create(object);
      if (object instanceof Blob) types.set(url, object.type);
      return url;
    };
  });
}

/** Extracts, downloads and gives the file's name, bytes and the type the page gave it. */
async function extractAndDownload(page: Page, atResult?: () => Promise<void>) {
  await noteTypes(page);
  await mainButton(page).click();
  await expect(resultHeading(page)).toBeFocused({ timeout: 90000 });
  await atResult?.();
  const link = page.getByRole('link', { name: 'Download' });
  const type = await page.evaluate((href) => (window as unknown as { madeTypes: Map<string, string> }).madeTypes.get(href!) ?? 'no address made', await link.getAttribute('href'));
  const download = page.waitForEvent('download');
  await link.click();
  const done = await download;
  return { name: done.suggestedFilename(), bytes: new Uint8Array(readFileSync((await done.path())!)), type };
}

/** Every picture in a download: the zip's entries, or the one picture, each judged as a JPG or PNG may hold. */
function picturesIn(name: string, bytes: Uint8Array): Record<string, Uint8Array> {
  const pictures = name.endsWith('.zip') ? unzipSync(bytes) : { [name]: bytes };
  for (const [entry, picture] of Object.entries(pictures)) {
    const kind = pictureKind(picture);
    expect(entry.endsWith(`.${kind}`), entry).toBe(true);
    for (const text of detailTexts) expect(holds(picture, text), `${entry}: ${text}`).toBe(false);
    if (kind === 'jpg') expect(jpegProblems(picture), entry).toEqual([]);
    else expect(pngTypes(picture), entry).toEqual(expect.arrayContaining(['IHDR', 'IDAT', 'IEND']));
    if (kind === 'png') for (const type of pngTypes(picture)) expect(['IHDR', 'PLTE', 'IDAT', 'IEND'], entry).toContain(type);
  }
  return pictures;
}

/** A PNG's chunk types, in order. */
function pngTypes(png: Uint8Array): string[] {
  const bytes = Buffer.from(png);
  const types: string[] = [];
  for (let at = 8; at + 8 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) types.push(bytes.toString('latin1', at + 4, at + 8));
  return types;
}

/** A file whose drawing takes about a minute to read: 2,000 chains of 31 forms, written once outside the repo. */
function slowFile(): string {
  const file = join(tmpdir(), 'pdfkaro-e2e-slow-pictures.pdf');
  if (!existsSync(file)) writeFileSync(file, formChainsPdf(2000, 31));
  return file;
}

// ---------------------------------------------------------------------------

// Every test of this held tool's page carries its tag (hold-phase-2-tools, design decision 9): @held while the tool is held
// back, so they run in the full test build's projects only, and move to the published build when it is released. Not
// re-indented, so every multi-line string keeps its bytes.
test.describe('Extract images', heldTag('extract-images'), () => {
test.describe('the page', () => {
  test('has its title, description, heading, sentence, text below the tool and the picker for one PDF; nothing of the tool before a pick', async ({ page, request }) => {
    const fetched: string[] = [];
    page.on('request', (sent) => fetched.push(new URL(sent.url()).pathname));
    await open(page);
    await expect(page).toHaveTitle(words.title);
    await expect(page.locator('meta[name=description]')).toHaveAttribute('content', words.description);
    await expect(page.locator('h1')).toHaveText(words.heading);
    await expect(page.getByText(words.sentence)).toBeVisible();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await expect(picker(page)).toHaveAttribute('accept', 'application/pdf');
    await expect(picker(page)).not.toHaveAttribute('multiple', /.*/);
    expect(fetched.filter((each) => /tool\.worker|\/_astro\/extract-images-|thumbnail|pdf\.worker|ToolWorkspace.*\.js/.test(each))).toEqual([]);
    await noSidewaysScroll(page);
    const html = (await (await request.get(path)).text()).replace(/&#39;/g, '’');
    for (const each of [
      'How to save the pictures in a PDF',
      'Why is my picture a PNG?',
      'Why were some pictures not found?',
      // The kinds not copied out, one a line.
      '<li>JPEG 2000 and JBIG2 pictures.</li>',
      '<li>Pictures stored in other unusual ways.</li>',
      'Why does a picture have a black or white background?',
      'Will it copy pictures I cannot see?',
      'under a box or a redaction mark not yet applied',
      'Is my file uploaded?',
      'This tool copies pictures even from a file that is set to forbid copying. Copy only pictures you are allowed to.',
    ])
      expect(html).toContain(each);
    expect(readFileSync(join(here, '../../src/content/tools/extract-images-from-pdf.md'), 'utf8')).toMatch(/^---\nstatus: Draft\. Waiting for the owner to review/);
    // Six related tools, published ones only, never itself.
    for (const href of ['/pdf-to-jpg', '/pdf-to-png', '/pdf-to-text', '/extract-pdf-pages', '/compress-pdf', '/jpg-to-pdf']) expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain(`href="${path}"`);
    await pickReady(page, 'text.pdf');
    await expect(mainButton(page)).toBeVisible();
  });

  test('the home page and the Convert from PDF hub list it after PDF to text', async ({ page }) => {
    for (const where of ['/', '/convert-from-pdf']) {
      await page.goto(where);
      const links = await page.locator('a[href^="/pdf-to-"], a[href="/extract-images-from-pdf"]').evaluateAll((all) => all.map((link) => link.getAttribute('href')));
      expect(links, where).toEqual(['/pdf-to-jpg', '/pdf-to-png', '/pdf-to-text', path, '/pdf-to-markdown']);
    }
  });
});

test.describe('choosing a file', () => {
  test('lists one row; a second file replaces it; not a PDF is refused by name', async ({ page }) => {
    await open(page);
    await pickReady(page, 'scanned.pdf');
    await expect(rows(page)).toContainText('scanned.pdf');
    await expect(mainButton(page)).toBeFocused();
    await pickReady(page, 'mixed.pdf');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText('mixed.pdf');
    await pick(page, 'not-a-pdf.pdf');
    await expect(page.locator('p:not([role=status])', { hasText: 'not-a-pdf.pdf is not a PDF, so it was not added.' })).toBeVisible();
    await noSidewaysScroll(page);
  });
});

test.describe('extracting', () => {
  test('compress-scans.pdf: compress-scans.zip with its three named pictures, "3 files", the notes, every JPG with only the allowed parts', async ({ page }) => {
    await open(page);
    await pickReady(page, 'compress-scans.pdf');
    const { name, bytes, type } = await extractAndDownload(page, () => expectNoNextSteps(page));
    expect(name).toBe('compress-scans.zip');
    expect(type).toBe('application/zip');
    const pictures = picturesIn(name, bytes);
    expect(Object.keys(pictures).sort()).toEqual(['compress-scans-picture-1.jpg', 'compress-scans-picture-2.jpg', 'compress-scans-picture-3.png']);
    await expect(page.locator('astro-island section')).toContainText('3 files');
    for (const note of notes) await expect(page.getByText(note)).toBeVisible();
    await noSidewaysScroll(page);
  });

  test('compress-lossless.pdf: one picture, compress-lossless.png, typed image/png', async ({ page }) => {
    await open(page);
    await pickReady(page, 'compress-lossless.pdf');
    const { name, bytes, type } = await extractAndDownload(page, () => expectNextSteps(page, ['Image to PDF']));
    expect(name).toBe('compress-lossless.png');
    expect(type).toBe('image/png');
    picturesIn(name, bytes);
  });

  test('extract-kinds.pdf: 25 pictures, every JPG with only the allowed parts and every PNG with only its four chunk types', async ({ page }) => {
    await open(page);
    await pickReady(page, 'extract-kinds.pdf');
    const { name, bytes } = await extractAndDownload(page);
    expect(name).toBe('extract-kinds.zip');
    const pictures = picturesIn(name, bytes);
    expect(Object.keys(pictures)).toHaveLength(25);
    expect(Object.keys(pictures).sort()[0]).toBe('extract-kinds-picture-01.jpg');
  });

  test('done by keyboard alone: Tab, Space and Enter choose the file through the picker, extract, download and start again', async ({ page }) => {
    const choosers: FileChooser[] = [];
    page.on('filechooser', (chooser) => choosers.push(chooser));
    await open(page);
    for (let presses = 0; presses < 40 && !(await picker(page).evaluate((input) => input === document.activeElement)); presses++) await page.keyboard.press('Tab');
    await expect(picker(page)).toBeFocused();
    await page.keyboard.press('Space');
    await expect.poll(() => choosers.length).toBe(1);
    await choosers[0]!.setFiles(fixture('scanned.pdf'));
    await expect(rows(page).filter({ hasText: /Getting ready/ })).toHaveCount(0, { timeout: 30000 });
    await expect(mainButton(page)).toBeFocused({ timeout: 30000 });
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
    await page.keyboard.press('Enter');
    await expect(resultHeading(page)).toBeFocused({ timeout: 30000 });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Download' })).toBeFocused();
    const download = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    expect((await download).suggestedFilename()).toBe('scanned.zip');
    const again = page.getByRole('button', { name: 'Start again' });
    for (let presses = 0; presses < 10 && !(await again.evaluate((button) => button === document.activeElement)); presses++) await page.keyboard.press('Tab');
    await expect(again).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  });

  test('Cancel during a long job stops the work and lists the file again', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await pickReady(page, slowFile());
    await mainButton(page).click();
    // Reading the drawing of 62,000 forms takes about a minute, so Cancel is pressed while it is surely still working.
    await expect(page.locator('p[class*=progressLine]')).toHaveText('Reading the file', { timeout: 30000 });
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(mainButton(page)).toBeFocused();
    await expect(rows(page)).toContainText('pdfkaro-e2e-slow-pictures.pdf');
    await expect(resultHeading(page)).toHaveCount(0);
    await page.waitForTimeout(2000);
    await expect(resultHeading(page)).toHaveCount(0);
  });

  test('text.pdf: no pictures, with focus on the heading and its advice read with it, no Download', async ({ page }) => {
    await open(page);
    await pickReady(page, 'text.pdf');
    let downloads = 0;
    page.on('download', () => (downloads += 1));
    await mainButton(page).click();
    const heading = page.getByRole('heading', { name: words.none });
    await expect(heading).toBeFocused({ timeout: 30000 });
    await expect(heading).toHaveAccessibleDescription(words.noneAdvice);
    await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0);
    expect(downloads).toBe(0);
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(rows(page)).toHaveCount(0);
    await noSidewaysScroll(page);
  });
});

test.describe('problems with the file', () => {
  test('a protected file asks for its password; a wrong one says so; the right one gives no pictures (text only)', async ({ page }) => {
    await open(page);
    await pick(page, 'password.pdf');
    const field = page.getByLabel('Password for password.pdf');
    await expect(field).toBeFocused();
    await expect(mainButton(page)).toHaveCount(0);
    await field.fill('not-it');
    await page.keyboard.press('Enter');
    await expect(page.getByText('That password did not open the file. Check it and try again.')).toBeVisible();
    await field.fill(password);
    await page.keyboard.press('Enter');
    await expect(mainButton(page)).toBeFocused();
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: words.none })).toBeFocused({ timeout: 30000 });
  });

  test('compress-password.pdf with its password gives its JPG; restricted.pdf asks for no password', async ({ page }) => {
    await open(page);
    await pick(page, 'compress-password.pdf');
    await page.getByLabel('Password for compress-password.pdf').fill(password);
    await page.keyboard.press('Enter');
    await expect(mainButton(page)).toBeFocused({ timeout: 30000 });
    const { name, bytes } = await extractAndDownload(page);
    expect(name).toBe('compress-password.jpg');
    picturesIn(name, bytes);
    await page.getByRole('button', { name: 'Start again' }).click();
    await pickReady(page, 'restricted.pdf');
    await expect(page.getByLabel(/^Password for /)).toHaveCount(0);
  });

  test('a damaged file says so, links to Repair PDF and offers to choose another', async ({ page }) => {
    await open(page);
    await pick(page, 'damaged-xref.pdf');
    await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible();
    await expectRepairLink(page);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
  });

  /** An engine that reads the file as the real one does, then throws as a hostile file would. */
  const failingEngine = (thrown: string) =>
    `export const loads = { read: ['qpdf'], job: ['qpdf', 'fflate'] }; export const inspect = async () => ({ kind: 'ready', pages: 3 }); export const run = async () => { ${thrown} };`;

  test('pictures past 256 MB stop the job with a sentence naming the limit, keeping the file; the work stop names none', async ({ page, context }) => {
    for (const [thrown, sentence] of [
      [
        "const error = new Error('x'); error.name = 'OutputTooLarge'; error.limit = 268435456; throw error;",
        'This file has too much in it to copy its pictures out, more than the 256 MB this tool makes at once. Use Split PDF first, then extract images from the parts.',
      ],
      ["const error = new Error('x'); error.name = 'OutputTooLarge'; throw error;", 'This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts.'],
    ] as const) {
      await context.unrouteAll({ behavior: 'wait' });
      await context.route(/\/_astro\/extract-images-[A-Za-z0-9_-]{8}\.js$/, (route) => route.fulfill({ contentType: 'text/javascript', body: failingEngine(thrown) }));
      await open(page);
      await pickReady(page, 'text.pdf');
      await mainButton(page).click();
      await expect(failedHeading(page)).toBeFocused({ timeout: 30000 });
      await expect(page.getByText(sentence, { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Go back to your file', exact: true }).click();
      await expect(rows(page)).toContainText('text.pdf');
    }
  });

  test('a file over 100 MB shows the notice, and the main button works @desktop', async ({ page }) => {
    test.setTimeout(120_000);
    const large = join(tmpdir(), 'pdfkaro-e2e-large.pdf');
    if (!existsSync(large)) execFileSync(process.execPath, [join(here, '../fixtures/make-large.mjs'), large], { stdio: 'ignore' });
    await open(page);
    await picker(page).setInputFiles(large);
    await expect(page.getByRole('heading', { name: 'This file is more than 100 MB' })).toBeVisible({ timeout: 60000 });
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await mainButton(page).click();
    // make-large.mjs' file holds text and drawing only.
    await expect(page.getByRole('heading', { name: words.none })).toBeFocused({ timeout: 90000 });
  });
});

// ---------------------------------------------------------------------------
// Nothing is uploaded.

const filesAfterPick = () => toolFiles('extract-images').all;
const fetchedPaths = (seen: Seen[]) => [...new Set(seen.filter((request) => !request.url.startsWith('blob:')).map((request) => new URL(request.url).pathname))];

async function watchedRun(page: Page, given: Given, typed?: string) {
  await pick(page, given);
  if (typed) {
    await page.getByLabel(/^Password for /).fill(typed);
    await page.keyboard.press('Enter');
  }
  await expect(rows(page).filter({ hasText: /Getting ready|Trying the password/ })).toHaveCount(0, { timeout: 30000 });
  await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
}

/** Extracts and downloads, without fetching anything from the page. */
async function download(page: Page, atResult?: () => Promise<void>) {
  await mainButton(page).click();
  await expect(resultHeading(page)).toBeFocused({ timeout: 90000 });
  await atResult?.();
  const waiting = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await waiting;
  return { name: done.suggestedFilename(), bytes: new Uint8Array(readFileSync((await done.path())!)) };
}

async function expectNothingHeld(page: Page, context: BrowserContext, secrets: string[], consoleText: string[]) {
  const held = await traces(page, context);
  expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
  const address = new URL(held.address);
  expect(address.search).toBe('');
  expect(address.hash).toBe('');
  for (const secret of secrets) {
    expect(held.title).not.toContain(secret);
    expect(decodeURIComponent(held.address)).not.toContain(secret);
    for (const line of consoleText) expect(line).not.toContain(secret);
  }
}

const markers = ['SECRET-CAMERA-MAKE', 'SECRET-CAMERA-MODEL', 'SECRET-GPS-PLACE', 'SECRET-TRAILING-BYTES', 'SECRET-MASKED', 'Kinds of picture to extract'];

test.describe('nothing is uploaded', () => {
  test('compress-scans.pdf under a telling name, extract-kinds.pdf, and compress-password.pdf with its password: no request, header, console line, title, address or the page holds them', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    await open(page);
    const seen = watch(context, page);
    await watchedRun(page, { name: 'qz7scans.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('compress-scans.pdf')) });
    const scans = await download(page);
    expect(scans.name).toBe('qz7scans.zip');
    expect(Object.keys(picturesIn(scans.name, scans.bytes))).toEqual(['qz7scans-picture-1.jpg', 'qz7scans-picture-2.jpg', 'qz7scans-picture-3.png']);
    await page.getByRole('button', { name: 'Start again' }).click();
    await watchedRun(page, 'extract-kinds.pdf');
    const kinds = await download(page);
    expect(Object.keys(picturesIn(kinds.name, kinds.bytes))).toHaveLength(25);
    await page.getByRole('button', { name: 'Start again' }).click();
    await watchedRun(page, { name: 'qz7photo.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('compress-password.pdf')) }, password);
    const photo = await download(page);
    expect(photo.name).toBe('qz7photo.jpg');
    picturesIn(photo.name, photo.bytes);

    const secrets = ['qz7scans.pdf', 'qz7scans', 'qz7photo.pdf', 'qz7photo', password, ...markers];
    await headersRead(seen);
    // The result's next steps, named, are plain addresses holding nothing of the file (add-next-steps).
    await expectNextStepAddresses(page, secrets, ['Image to PDF']);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const fetched = fetchedPaths(seen);
    // qpdf (pick and job), PDF.js with its worker and data (pick), fflate, the engine and its static imports were fetched; pdf-lib was not.
    for (const name of [/\/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, /\/extract-images-/, /\/pdf-[A-Za-z0-9_-]{8}\.js$/, /\/pdf\.worker\.min-/, /\/pdfjs-data-/, /\/thumbnail-/, /\/fflate-/, /\/content-/, /\/picture-[A-Za-z0-9_-]{8}\.js$/, /\/pages-/, /\/plain-/, /\/zlib-/, /\/ccitt-[A-Za-z0-9_-]{8}\.js$/, /\/decode-[A-Za-z0-9_-]{8}\.js$/]) {
      expect(fetched.some((each) => name.test(each)), String(name)).toBe(true);
    }
    // The fax decoder is the file fetched under that name: its marker is in it.
    const ccitt = fetched.find((each) => /\/ccitt-[A-Za-z0-9_-]{8}\.js$/.test(each))!;
    expect(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../..', buildFolder(test.info()), '_astro', ccitt.split('/').pop()!), 'utf8')).toContain('The fax data is damaged.');
    for (const other of [/\/pdflib-/, /\/stamp-/, /\/shrink-/, /\/picture-pages-/, /\/pdf-to-images-/, /\/webp-tiff-to-pdf-/]) {
      expect(fetched.some((each) => other.test(each)), String(other)).toBe(false);
    }
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(page.locator('astro-island')).not.toContainText('qz7photo');
    await expectNothingHeld(page, context, secrets, consoleText);
  });
});
});
