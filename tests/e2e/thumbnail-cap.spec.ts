// PDF.js's bounds in a real browser (add-thumbnail-cap), with the built site's guarded PDF.js worker: crafted files,
// built here (tests/unit/pdfjs-bombs.ts) and never committed, are listed on a PDF tool's page with no picture and the
// page keeps answering; a page past the bounds stops PDF to JPG and PDF to text with the page-too-large sentence, and
// Crop PDF leaves that page as it was. Every request is checked by the no-upload watcher.

import { PDFDocument } from '@cantoo/pdf-lib';
import { type Download, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { heldTag, heldTagFor } from './pages';
import { headersRead, violations, watch } from './no-upload';
import { toolFiles } from './tool-files';
import * as bombs from '../unit/pdfjs-bombs';

const G = 2 ** 30;
const M = 2 ** 20;

/** The crafted files listed on a page, each under a telling name the no-upload watcher looks for. */
const listed: [string, () => Promise<Uint8Array>][] = [
  ['qz7drawing', () => bombs.onePage(bombs.pageDrawing(G))],
  ['qz7widgets', () => bombs.onePage(bombs.sharedNames(800, M))],
  ['qz7masks', () => bombs.onePage(bombs.pictureMasks(100))],
  ['qz7nested', () => bombs.onePage(bombs.nestedDictionaries(12_000_000))],
  ['qz7objstm', () => bombs.onePage(bombs.objectStreamPage(12_000_000))],
  ['qz7cmaps', () => bombs.onePage(bombs.characterMaps(8))],
  ['qz7program', () => bombs.onePage(bombs.postScript(16))],
  ['qz7annots', () => bombs.onePage(bombs.annotations(250_000, 'Widget'))],
];

const asFile = (name: string, bytes: Uint8Array) => ({ name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
const rows = (page: Page) => page.locator('astro-island ol > li');
const picker = (page: Page) => page.locator('input[type=file]').first();
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

test.describe('crafted files on a PDF tool page', () => {
  for (const [name, make] of listed) {
    test(`Merge PDF lists ${name} with no picture, the next file's picture comes within 5 s, and the page keeps answering`, async ({ page, context, baseURL }) => {
      test.setTimeout(180_000);
      const file = await make();
      await open(page, '/merge-pdf');
      const seen = watch(context, page);
      // The crafted file first, an ordinary file after it: thumbnails are drawn one after another, so the ordinary
      // file's picture shows only once the crafted file's thumbnail has ended.
      await picker(page).setInputFiles([asFile(name, file), asFile('qz7plain', await bombs.onePage(bombs.plainPage()))]);
      await expect(rows(page)).toHaveCount(2);
      await expect(rows(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 120_000 });
      const listedAt = Date.now();
      await expect(rows(page).nth(1).locator('img')).toHaveCount(1, { timeout: 5000 });
      expect(Date.now() - listedAt).toBeLessThan(5000);
      await expect(rows(page).nth(0).locator('img')).toHaveCount(0);
      await expect(rows(page).nth(0)).toContainText(`${name}.pdf`);
      // The page answers: Remove takes the crafted file out, and the main button, with one file left, says why it waits.
      await page.getByRole('button', { name: `Remove ${name}.pdf` }).click();
      await expect(rows(page)).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Merge and download' })).toHaveAccessibleDescription('Add at least one more file to merge.');
      await noSidewaysScroll(page);
      await headersRead(seen);
      expect(violations(seen, new URL(baseURL!).origin, [`${name}.pdf`, name, 'qz7plain'], toolFiles('merge-pdf').all)).toEqual([]);
    });

    test(`Flatten PDF lists ${name} with no picture and the page keeps answering`, heldTag('flatten-pdf'), async ({ page, context, baseURL }) => {
      test.setTimeout(180_000);
      const file = await make();
      await open(page, '/flatten-pdf');
      const seen = watch(context, page);
      await picker(page).setInputFiles(asFile(name, file));
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page)).toContainText(`${name}.pdf`);
      await page.waitForTimeout(5000);
      await expect(rows(page).locator('img')).toHaveCount(0);
      // The page answers: its own script runs at once.
      const started = Date.now();
      await page.evaluate(() => document.title);
      expect(Date.now() - started).toBeLessThan(1000);
      await headersRead(seen);
      expect(violations(seen, new URL(baseURL!).origin, [`${name}.pdf`, name], toolFiles('flatten-pdf').all)).toEqual([]);
    });
  }
});

test('Rotate PDF turns away ten pages whose dictionaries hold 2 million empty dictionaries as too many parts, before any thumbnail', async ({ page, context, baseURL }) => {
  test.setTimeout(180_000);
  // Since fix-page-tree-counts every tool lists a file's dictionaries when it reads it: this file's listing is about
  // 256 MB, past the 64 MB cap, so it is turned away before PDF.js is asked to draw it. PDF.js's own bounds on such
  // pages stay tested in tests/unit/thumbnail-cap.test.ts.
  await open(page, '/rotate-pdf');
  const seen = watch(context, page);
  await picker(page).setInputFiles(asFile('qz7tree', await bombs.pageDictionaries(10, 2_000_000)));
  await expect(page.getByRole('heading', { name: 'qz7tree.pdf has too many parts inside for this tool to check.' })).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('astro-island ol > li')).toHaveCount(0);
  const started = Date.now();
  await page.evaluate(() => document.title);
  expect(Date.now() - started).toBeLessThan(1000);
  await noSidewaysScroll(page);
  await headersRead(seen);
  expect(violations(seen, new URL(baseURL!).origin, ['qz7tree.pdf', 'qz7tree'], toolFiles('rotate-pdf').all)).toEqual([]);
});

test('Rotate PDF draws pages 1 and 3 of three pages whose middle page holds 2 million empty dictionaries, and no picture for page 2', async ({ page, context, baseURL }) => {
  test.setTimeout(180_000);
  // The smaller shape of the test above, its listing (about 26 MB) under the reading's cap. Packed in an object stream
  // it is turned away at reading by the opening count (bound-object-streams, Build decision 25); written as a plain
  // object it reads as ready and PDF.js's own reading-unit bound is what stops page 2's thumbnail in the browser
  // (fix-page-tree-counts, stage 2).
  await open(page, '/rotate-pdf');
  const seen = watch(context, page);
  await picker(page).setInputFiles(asFile('qz7packed', await bombs.pageDictionaries(3, 2_000_000)));
  await expect(page.getByRole('heading', { name: 'qz7packed.pdf has too many parts inside for this tool to check.' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('astro-island ol > li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose another file' }).last().click();
  await picker(page).setInputFiles(asFile('qz7small', await bombs.pageDictionaries(3, 2_000_000, { plain: true })));
  const cells = page.locator('astro-island ol > li');
  await expect(cells).toHaveCount(3, { timeout: 120_000 });
  await expect(cells.nth(0).locator('img')).toHaveCount(1, { timeout: 10_000 });
  for (let index = 1; index < 3; index++) await cells.nth(index).scrollIntoViewIfNeeded();
  await expect(cells.nth(2).locator('img')).toHaveCount(1, { timeout: 10_000 });
  await expect(cells.nth(1).locator('img')).toHaveCount(0);
  const started = Date.now();
  await page.evaluate(() => document.title);
  expect(Date.now() - started).toBeLessThan(1000);
  await noSidewaysScroll(page);
  await headersRead(seen);
  expect(violations(seen, new URL(baseURL!).origin, ['qz7packed', 'qz7small.pdf', 'qz7small'], toolFiles('rotate-pdf').all)).toEqual([]);
});

const pageTwo = 'Page 2 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest.';

test.describe('a page past the bounds in a job', () => {
  for (const [path, button, toolId] of [
    ['/pdf-to-jpg', 'Convert to JPG and download', 'pdf-to-images'],
    ['/pdf-to-text', 'Convert to text and download', 'pdf-to-text'],
  ] as const) {
    test(`${path}: page 2 past the bounds stops the job naming page 2, focus on the failure, the keyboard reaching "Go back to your file"`, heldTagFor(path), async ({ page, context, baseURL }) => {
      test.setTimeout(180_000);
      await open(page, path);
      const seen = watch(context, page);
      await picker(page).setInputFiles(asFile('qz7three', await bombs.threePages(bombs.pageDrawing(G))));
      await expect(rows(page)).toHaveCount(1);
      await expect(page.getByRole('button', { name: button })).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
      let downloads = 0;
      page.on('download', () => downloads++);
      await page.getByRole('button', { name: button }).click();
      const failed = page.getByRole('heading', { name: 'The conversion did not finish.' });
      await expect(failed).toBeFocused({ timeout: 30_000 });
      await expect(page.getByText(pageTwo, { exact: true })).toBeVisible();
      // The failure's notice holds the sentence, read with its heading when focus moves to it.
      await expect(page.locator('astro-island section', { has: failed })).toContainText(pageTwo);
      expect(downloads).toBe(0);
      await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0);
      const goBack = page.getByRole('button', { name: 'Go back to your file', exact: true });
      for (let i = 0; i < 10 && !(await goBack.evaluate((element) => element === document.activeElement)); i++) await page.keyboard.press('Tab');
      await expect(goBack).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(rows(page)).toContainText('qz7three.pdf');
      await noSidewaysScroll(page);
      await headersRead(seen);
      expect(violations(seen, new URL(baseURL!).origin, ['qz7three.pdf', 'qz7three'], toolFiles(toolId).all)).toEqual([]);
    });
  }

  test('/pdf-to-jpg: a file whose opening passes the bounds stops the job naming no page to delete', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    await open(page, '/pdf-to-jpg');
    const seen = watch(context, page);
    // Page 1's dictionary holds 1.3 million empty dictionaries: qpdf reads it, PDF.js's opening passes the reading bound.
    // It is written as a plain object: packed in an object stream, the opening count turns it away at reading
    // (bound-object-streams, Build decision 25).
    await picker(page).setInputFiles(asFile('qz7opening', await bombs.onePage(bombs.plainDictionaryPage(1_300_000))));
    await expect(rows(page)).toHaveCount(1);
    const button = page.getByRole('button', { name: 'Convert to JPG and download' });
    await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
    await button.click();
    const failed = page.getByRole('heading', { name: 'The conversion did not finish.' });
    await expect(failed).toBeFocused({ timeout: 30_000 });
    const sentence = 'A page of this file has too much drawing on it to convert here. Split the file, and convert the parts one at a time.';
    await expect(page.locator('astro-island section', { has: failed })).toContainText(sentence);
    await expect(page.getByText('Delete that page')).toHaveCount(0);
    await noSidewaysScroll(page);
    await headersRead(seen);
    expect(violations(seen, new URL(baseURL!).origin, ['qz7opening.pdf', 'qz7opening'], toolFiles('pdf-to-images').all)).toEqual([]);
  });

  test('/crop-pdf: pages 1 and 3 are cut and page 2, past the bounds, is left as it was', heldTag('crop-pdf'), async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    await open(page, '/crop-pdf');
    const seen = watch(context, page);
    // 300 MiB, past the 256 MiB bound: qpdf's own check of the written file runs out of memory on a 1 GiB drawing,
    // whatever PDF.js does (CLAUDE.md entry 34).
    await picker(page).setInputFiles(asFile('qz7crop', await bombs.threeCroppable(bombs.pageDrawing(300 * M))));
    await expect(rows(page)).toHaveCount(1);
    const button = page.getByRole('button', { name: 'Crop and download' });
    await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
    await button.click();
    await expect(page.getByRole('heading', { name: 'Your cropped file is ready' })).toBeFocused({ timeout: 90_000 });
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /^Download/ }).click()]);
    const doc = await PDFDocument.load(await readDownload(download));
    const boxes = doc.getPages().map((each) => each.getCropBox());
    for (const index of [0, 2]) expect(boxes[index]!.width, `page ${index + 1}`).toBeLessThan(200);
    expect(boxes[1]).toEqual({ x: 0, y: 0, width: 600, height: 800 });
    await headersRead(seen);
    expect(violations(seen, new URL(baseURL!).origin, ['qz7crop.pdf', 'qz7crop'], toolFiles('crop-pdf').all)).toEqual([]);
  });
});

async function readDownload(download: Download): Promise<Uint8Array> {
  const stream = await download.createReadStream();
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(part as Buffer);
  return new Uint8Array(Buffer.concat(parts));
}
