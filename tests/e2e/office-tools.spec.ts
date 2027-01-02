// The seven converters to and from Office files and web pages in a real browser, at a phone width and a desktop width,
// with the real engines (add-office-to-pdf, add-pdf-to-office). Each is run on a file and its download read; then the
// files each turns away; letters only the browser can draw; Cancel; and the no-upload watcher, for files whose words,
// links and picture addresses all name a place nothing may ask for.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { strFromU8, unzipSync } from 'fflate';
import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses } from './next-steps';
import { headersRead, violations, watch } from './no-upload';
import { heldTag } from './pages';
import { toolFiles } from './tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => readFileSync(join(here, '../fixtures', name));
type Given = { name: string; mimeType: string; buffer: Buffer };
const given = (name: string, from: string, mimeType = ''): Given => ({ name, mimeType, buffer: fixture(from) });
const password = 'open-sesame';

const picker = (page: Page) => page.locator('input[type=file]').first();
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

async function start(page: Page, button: string, file: Given, typed?: string) {
  await picker(page).setInputFiles([file]);
  if (typed) {
    const field = page.getByLabel(/^Password for /);
    await field.fill(typed);
    await field.press('Enter');
  }
  const main = page.getByRole('button', { name: button });
  await expect(main).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await main.click();
}

const finished = (page: Page, heading: string) => expect(page.getByRole('heading', { name: heading })).toBeFocused({ timeout: 60_000 });

async function download(page: Page) {
  const waiting = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await waiting;
  return { name: done.suggestedFilename(), bytes: readFileSync((await done.path())!) };
}

const parts = (file: Buffer) => Object.fromEntries(Object.entries(unzipSync(new Uint8Array(file))).map(([path, data]) => [path, strFromU8(data)]));
const toPdf = 'Convert to PDF and download';
const pdfReady = 'Your PDF is ready';
const steps = ['Compress PDF', 'Merge PDF', 'Protect with a password'];

const converters: { id: string; path: string; file: Given; button: string; done: string; output: string; steps: string[]; secrets: string[]; typed?: string }[] = [
  { id: 'word-to-pdf', path: '/word-to-pdf', file: given('qz7report.docx', 'office/document.docx'), button: toPdf, done: pdfReady, output: 'qz7report.pdf', steps, secrets: ['qz7report', 'Annual', 'SECRET', 'example.'] },
  { id: 'excel-to-pdf', path: '/excel-to-pdf', file: given('qz7report.xlsx', 'office/workbook.xlsx'), button: toPdf, done: pdfReady, output: 'qz7report.pdf', steps, secrets: ['qz7report', '138,420', '138420', 'SECRET', 'example.'] },
  { id: 'powerpoint-to-pdf', path: '/powerpoint-to-pdf', file: given('qz7report.pptx', 'office/slides.pptx'), button: toPdf, done: pdfReady, output: 'qz7report.pdf', steps, secrets: ['qz7report', 'Plans for', 'SECRET', 'example.'] },
  { id: 'web-page-to-pdf', path: '/html-to-pdf', file: given('qz7report.html', 'office/page.html', 'text/html'), button: toPdf, done: pdfReady, output: 'qz7report.pdf', steps, secrets: ['qz7report', 'A saved page', 'SECRET', 'example.'] },
  { id: 'web-page-to-pdf', path: '/html-to-pdf', file: given('qz7report.mhtml', 'office/page.mhtml', 'multipart/related'), button: toPdf, done: pdfReady, output: 'qz7report.pdf', steps, secrets: ['qz7report', 'A saved page', 'SECRET', 'example.'] },
  { id: 'pdf-to-word', path: '/pdf-to-word', file: given('qz7report.pdf', 'password.pdf', 'application/pdf'), typed: password, button: 'Convert to Word and download', done: 'Your Word document is ready', output: 'qz7report.docx', steps: [], secrets: ['qz7report', password] },
  { id: 'pdf-to-excel', path: '/pdf-to-excel', file: given('qz7report.pdf', 'password.pdf', 'application/pdf'), typed: password, button: 'Convert to Excel and download', done: 'Your Excel workbook is ready', output: 'qz7report.xlsx', steps: [], secrets: ['qz7report', password] },
  { id: 'pdf-to-powerpoint', path: '/pdf-to-powerpoint', file: given('qz7report.pdf', 'password.pdf', 'application/pdf'), typed: password, button: 'Convert to PowerPoint and download', done: 'Your presentation is ready', output: 'qz7report.pptx', steps: [], secrets: ['qz7report', password] },
];

for (const each of converters) {
  test.describe('converted on the device', heldTag(each.id), () => {
    test(`${each.path} (${each.file.name}): gives the file, and no request, address, title, console line or storage holds its name, words or password`, async ({ page, context, baseURL }) => {
      const said: string[] = [];
      page.on('console', (message) => said.push(message.text()));
      await open(page, each.path);
      const seen = watch(context, page);
      await start(page, each.button, each.file, each.typed);
      await finished(page, each.done);
      await noSidewaysScroll(page);
      const made = await download(page);
      expect(made.name).toBe(each.output);
      expect(made.bytes.subarray(0, 4).toString('latin1')).toBe(each.output.endsWith('.pdf') ? '%PDF' : 'PK\x03\x04');
      await headersRead(seen);
      await expectNextStepAddresses(page, each.secrets, each.steps);
      expect(violations(seen, new URL(baseURL!).origin, each.secrets, toolFiles(each.id).all)).toEqual([]);
      const places = [...said, await page.title(), page.url(), JSON.stringify(await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, document.cookie]))].join('\n');
      for (const secret of each.secrets) expect(places).not.toContain(secret);
      await page.getByRole('button', { name: 'Start again' }).click();
      for (const secret of each.secrets.filter((word) => word !== 'example.')) await expect(page.locator('astro-island')).not.toContainText(secret);
    });
  });
}

test.describe('files turned away', () => {
  const old = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(1_000)]);
  const turned: { id: string; path: string; file: Given; heading: string; advice: string }[] = [
    { id: 'word-to-pdf', path: '/word-to-pdf', file: { name: 'old.doc', mimeType: 'application/msword', buffer: old }, heading: 'old.doc is in an older Word format, or has a password.', advice: 'save a copy as a Word document (.docx) with no password' },
    { id: 'word-to-pdf', path: '/word-to-pdf', file: given('sums.docx', 'office/workbook.xlsx'), heading: 'sums.docx is not a Word document.', advice: 'For a workbook use Excel to PDF.' },
    { id: 'word-to-pdf', path: '/word-to-pdf', file: { name: 'cut.docx', mimeType: '', buffer: fixture('office/document.docx').subarray(0, 4_000) }, heading: 'cut.docx is damaged and cannot be read.', advice: 'Open it in Word, save a new copy, and choose the copy.' },
    { id: 'excel-to-pdf', path: '/excel-to-pdf', file: { name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: old }, heading: 'old.xls is in an older Excel format, or has a password.', advice: '(.xlsx) with no password' },
    { id: 'powerpoint-to-pdf', path: '/powerpoint-to-pdf', file: given('words.pptx', 'office/document.docx'), heading: 'words.pptx is not a PowerPoint presentation.', advice: 'For a document use Word to PDF.' },
  ];
  for (const each of turned) {
    test(`${each.path}: ${each.heading}`, heldTag(each.id), async ({ page }) => {
      await open(page, each.path);
      await picker(page).setInputFiles([each.file]);
      await expect(page.getByRole('heading', { name: each.heading })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText(each.advice).first()).toBeVisible();
      // As on every one-file tool, a file turned away leaves no main button to press.
      await expect(page.getByRole('button', { name: toPdf })).toHaveCount(0);
      await noSidewaysScroll(page);
    });
  }

  test('/word-to-pdf: a file of another kind is refused by its first bytes', heldTag('word-to-pdf'), async ({ page }) => {
    await open(page, '/word-to-pdf');
    await picker(page).setInputFiles([given('renamed.docx', 'text.pdf')]);
    await expect(page.getByText('renamed.docx is not a Word document, so it was not added.')).toBeVisible({ timeout: 30_000 });
  });

  test('/pdf-to-word: a scan gives no file, with a sentence, and a damaged PDF is named', heldTag('pdf-to-word'), async ({ page }) => {
    await open(page, '/pdf-to-word');
    await start(page, 'Convert to Word and download', given('scan.pdf', 'scanned.pdf', 'application/pdf'));
    await finished(page, 'No words were found in this PDF.');
    await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Start again' }).click();
    await picker(page).setInputFiles([given('broken.pdf', 'damaged-xref.pdf', 'application/pdf')]);
    await expect(page.getByRole('heading', { name: 'broken.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30_000 });
  });
});

test('/word-to-pdf: Cancel ends the job, keeps the file listed, and the next press finishes', heldTag('word-to-pdf'), async ({ page }) => {
  await open(page, '/word-to-pdf');
  // A document long enough that its job is still running when Cancel is pressed.
  const { zipSync, strToU8 } = await import('fflate');
  const all = unzipSync(new Uint8Array(fixture('office/document.docx')));
  all['word/document.xml'] = strToU8(strFromU8(all['word/document.xml']!).replace('<w:body>', `<w:body>${'<w:p><w:r><w:t>Words on a line of their own, many times over</w:t></w:r></w:p>'.repeat(60_000)}`));
  await start(page, toPdf, { name: 'long.docx', mimeType: '', buffer: Buffer.from(zipSync(all, { level: 1 })) });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('long.docx').first()).toBeVisible();
  const main = page.getByRole('button', { name: toPdf });
  await expect(main).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
  await main.click();
  await finished(page, pdfReady);
});

test('/html-to-pdf: the paper asked for is used, and letters in other scripts are drawn by the browser', heldTag('web-page-to-pdf'), async ({ page }) => {
  await open(page, '/html-to-pdf');
  await picker(page).setInputFiles([given('page.html', 'office/page.html', 'text/html')]);
  await page.getByRole('radio', { name: 'Letter' }).check();
  await page.getByRole('button', { name: toPdf }).click();
  await finished(page, pdfReady);
  const { PDFDocument, PDFName, PDFRawStream } = await import('@cantoo/pdf-lib');
  const made = await PDFDocument.load((await download(page)).bytes);
  expect(made.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  const streams = made.context.enumerateIndirectObjects().flatMap(([, each]) => (each instanceof PDFRawStream ? [each] : []));
  const unpacked = (each: (typeof streams)[number]) => (each.dict.get(PDFName.of('Filter')) === PDFName.of('FlateDecode') ? inflateSync(each.contents) : Buffer.from(each.contents));
  // The Hindi words are drawn: a one-colour picture that is not empty.
  const drawn = streams.filter((each) => String(each.dict.get(PDFName.of('ImageMask'))) === 'true').map(unpacked);
  expect(drawn.some((bytes) => new Set(bytes).size > 2)).toBe(true);
  // And they can be searched and copied: their letters are in the layer over the picture.
  const letters = [...'हिन्दी'].map((letter) => letter.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  expect(streams.map((each) => unpacked(each).toString('latin1').toLowerCase()).some((text) => text.includes(letters))).toBe(true);
});

test.describe('what the Office files hold', () => {
  const words = (xml: string) => [...xml.matchAll(/<(?:w:|a:)?t(?: [^>]*)?>([^<]*)<\//g)].map((each) => each[1]).join('');
  test('a Word document of a PDF made here holds its words as words', heldTag('pdf-to-word'), async ({ page }) => {
    await open(page, '/pdf-to-word');
    await start(page, 'Convert to Word and download', given('text.pdf', 'text.pdf', 'application/pdf'));
    await finished(page, 'Your Word document is ready');
    const file = parts((await download(page)).bytes);
    expect(words(file['word/document.xml']!).length).toBeGreaterThan(200);
  });

  test('slides show a page’s pictures behind its words', heldTag('pdf-to-powerpoint'), async ({ page }) => {
    await open(page, '/pdf-to-powerpoint');
    await start(page, 'Convert to PowerPoint and download', given('multilingual.pdf', 'multilingual.pdf', 'application/pdf'));
    await finished(page, 'Your presentation is ready');
    const file = parts((await download(page)).bytes);
    expect(Object.keys(file).filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))).toHaveLength(5);
    expect(Object.keys(file).filter((path) => path.startsWith('ppt/media/')).length).toBeGreaterThanOrEqual(3);
  });
});
