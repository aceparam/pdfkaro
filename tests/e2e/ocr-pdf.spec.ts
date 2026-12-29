// OCR in a real browser, at a phone width and a desktop width, with the real Tesseract: the page and its words, a scan
// read and its words found in the new file, the language picked and the one set of data it asks for, progress and Cancel,
// every state, the keyboard, and the promise that nothing about a file or its words leaves the device (add-ocr).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from '@cantoo/pdf-lib';
import { type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from './fixtures';
import { expectNextStepAddresses } from './next-steps';
import { headersRead, traces, violations, watch, type Seen } from './no-upload';
import { heldTag } from './pages';
import { expectRepairLink } from './repair-link';
import { toolFiles } from './tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const scan = readFileSync(fixture('ocr/scan.pdf'));
const password = 'open-sesame';

const path = '/ocr-pdf';
const words = {
  title: 'OCR: make a scanned PDF searchable - PDFkaro',
  heading: 'Make a scanned PDF searchable',
  sentence: 'Read the words in a scanned PDF (OCR), so you can search and copy them. Your file stays on your device.',
  button: 'Read the pages and download',
  done: 'Your searchable file is ready',
  failed: 'The pages were not read.',
  none: 'No words were added.',
};
const languages = ['English', 'Hindi, with any English words', 'Telugu, with any English words', 'Spanish', 'French', 'German'];
const nextSteps = ['PDF to text', 'Compress PDF', 'Split PDF'];

const picker = (page: Page) => page.locator('input[type=file]').first();
const mainButton = (page: Page) => page.getByRole('button', { name: words.button });
const rows = (page: Page) => page.locator('astro-island ol > li');
const resultHeading = (page: Page) => page.getByRole('heading', { name: words.done });
const failedHeading = (page: Page) => page.getByRole('heading', { name: words.failed });
const progressLine = (page: Page) => page.locator('p[class*=progressLine]');
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function open(page: Page) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

type Given = string | { name: string; mimeType: string; buffer: Buffer };
const asPdf = (name: string, bytes: Uint8Array): Given => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
async function pickReady(page: Page, file: Given) {
  await picker(page).setInputFiles(typeof file === 'string' ? fixture(file) : file);
  await expect(rows(page).filter({ hasText: /Getting ready|Trying the password/ })).toHaveCount(0, { timeout: 30000 });
  await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
}

async function download(page: Page) {
  const waiting = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await waiting;
  return { name: done.suggestedFilename(), bytes: new Uint8Array(readFileSync((await done.path())!)) };
}

/** Each page's text, read by PDF.js in Node: a reader that shares nothing with the tool's writing. */
async function textOf(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const pages: string[] = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const { items } = await (await doc.getPage(number)).getTextContent();
    pages.push(items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join(''));
  }
  await doc.loadingTask.destroy();
  return pages;
}

const paths = (seen: Seen[]) => [...new Set(seen.filter((request) => !request.url.startsWith('blob:')).map((request) => new URL(request.url).pathname))];
/** The names of the languages whose data was asked for. */
const dataAsked = (seen: Seen[]) => paths(seen).map((each) => /\/ocr-([a-z]{3})-[A-Za-z0-9_-]{8}\.js$/.exec(each)?.[1]).filter((name) => name && name !== 'pdf').sort();

test.describe('OCR', heldTag('ocr-pdf'), () => {
  test.describe.configure({ timeout: 90_000 });

  test.describe('the page', () => {
    test('has its words, one picker for one PDF, and fetches nothing of the tool before a pick', async ({ page, request }) => {
      const fetched: string[] = [];
      page.on('request', (sent) => fetched.push(new URL(sent.url()).pathname));
      await open(page);
      await expect(page).toHaveTitle(words.title);
      await expect(page.locator('h1')).toHaveText(words.heading);
      await expect(page.getByText(words.sentence)).toBeVisible();
      await expect(picker(page)).toHaveAttribute('accept', 'application/pdf');
      await expect(picker(page)).not.toHaveAttribute('multiple', /.*/);
      expect(fetched.filter((each) => /tool\.worker|ocr-|tesseract|qpdf|pdf\.worker/.test(each.replace(path, '')))).toEqual([]);
      const html = await (await request.get(path)).text();
      for (const each of ['How accurate is it?', 'Which languages can it read?', 'Some words will still be wrong or missing.', 'your request for it shows which language you picked']) expect(html).toContain(each);
      await noSidewaysScroll(page);
    });

    test('the home page and the Read and check hub list it', async ({ page }) => {
      for (const where of ['/', '/read-and-check']) {
        await page.goto(where);
        await expect(page.locator('main a[href$="/ocr-pdf"]'), where).toHaveText('Make a scan searchable (OCR)');
      }
    });
  });

  test.describe('reading a scan', () => {
    test('three pages: the scan gets its words, the page with a number and the blank page do not; progress by page; what the result says', async ({ page }) => {
      await open(page);
      await pickReady(page, 'ocr/scan.pdf');
      await expect(page.getByRole('radio')).toHaveCount(languages.length);
      for (const name of languages) await expect(page.getByRole('radio', { name, exact: true })).toBeVisible();
      await expect(page.getByRole('radio', { name: 'English', exact: true })).toBeChecked();
      await expect(page.getByRole('radio', { name: 'English', exact: true })).toBeFocused();
      await page.evaluate(() => {
        const lines: string[] = [];
        (window as unknown as { lines: string[] }).lines = lines;
        new MutationObserver(() => {
          const line = document.querySelector('p[class*=progressLine]')?.textContent;
          if (line && lines.at(-1) !== line) lines.push(line);
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      await mainButton(page).click();
      await expect(resultHeading(page)).toBeFocused({ timeout: 90000 });
      const lines = await page.evaluate(() => (window as unknown as { lines: string[] }).lines);
      expect(lines.filter((line) => /^Page/.test(line))).toEqual(['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3']);
      await expect(page.getByText('Some words may be wrong or missing. Check any name, number or date before you rely on it.')).toBeVisible();
      await expect(page.locator('astro-island section')).toContainText('3 pages');
      await noSidewaysScroll(page);
      const { name, bytes } = await download(page);
      expect(name).toBe('scan-searchable.pdf');
      const [first, second, third] = await textOf(bytes);
      for (const line of ['Meeting notes', 'The harbour bridge opens on Tuesday.', 'Bring the green folder and two copies.']) expect(first).toContain(line);
      expect(second!.trim()).toBe('2');
      expect(third).toBe('');
    });

    test('by keyboard alone: arrows pick a language, Tab and Enter read the pages; only that language and English are fetched', async ({ page, context }) => {
      await open(page);
      const seen = watch(context, page);
      await pickReady(page, 'ocr/scan.pdf');
      await expect(page.getByRole('radio', { name: 'English', exact: true })).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('radio', { name: languages[1], exact: true })).toBeChecked();
      expect(dataAsked(seen)).toEqual([]);
      // Tab goes past "Choose another file" to the main button.
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(mainButton(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(resultHeading(page)).toBeFocused({ timeout: 90000 });
      expect(dataAsked(seen)).toEqual(['eng', 'hin']);
      expect((await textOf((await download(page)).bytes))[0]).toContain('harbour bridge');
    });

    test('Cancel stops the reading and keeps the file and the language; the job can then be run', async ({ page }) => {
      const long = await PDFDocument.load(scan);
      const forty = await PDFDocument.create();
      for (const copy of await forty.copyPages(long, Array.from({ length: 40 }, () => 0))) forty.addPage(copy);
      await open(page);
      await pickReady(page, asPdf('forty.pdf', await forty.save()));
      await page.getByRole('radio', { name: 'French', exact: true }).check();
      await mainButton(page).click();
      await expect(progressLine(page)).toHaveText(/^Page [2-9] of 40$/, { timeout: 60000 });
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(mainButton(page)).toBeFocused();
      await expect(rows(page)).toContainText('forty.pdf');
      await expect(page.getByRole('radio', { name: 'French', exact: true })).toBeChecked();
      await page.waitForTimeout(1500);
      await expect(resultHeading(page)).toHaveCount(0);
      await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
    });
  });

  test.describe('other endings', () => {
    test('a file made of text: no words added, the reasons read with the heading, no Download', async ({ page }) => {
      await open(page);
      await pickReady(page, 'text.pdf');
      await mainButton(page).click();
      const heading = page.getByRole('heading', { name: words.none });
      await expect(heading).toBeFocused({ timeout: 60000 });
      await expect(heading).toHaveAccessibleDescription(/Every page already has text, or no words could be read/);
      await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0);
      await noSidewaysScroll(page);
    });

    test('a protected file asks for its password and is then read', async ({ page }) => {
      await open(page);
      await picker(page).setInputFiles(fixture('password.pdf'));
      const field = page.getByLabel('Password for password.pdf');
      await expect(field).toBeFocused();
      await expect(mainButton(page)).toHaveCount(0);
      await field.fill(password);
      await page.keyboard.press('Enter');
      await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
      await mainButton(page).click();
      // Its pages are made of text, so there is nothing to add: the job opened it with the password.
      await expect(page.getByRole('heading', { name: words.none })).toBeFocused({ timeout: 60000 });
    });

    test('a damaged file says so and links to Repair PDF', async ({ page }) => {
      await open(page);
      await picker(page).setInputFiles(fixture('damaged-xref.pdf'));
      await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible();
      await expectRepairLink(page);
    });

    test("when the language's data does not arrive, the page says so and goes back to the file; the next try works", async ({ page, context }) => {
      let block = true;
      await context.route(/\/_astro\/ocr-deu-[A-Za-z0-9_-]{8}\.js$/, (route) => (block ? route.abort() : route.continue()));
      await open(page);
      await pickReady(page, 'ocr/scan.pdf');
      await page.getByRole('radio', { name: 'German', exact: true }).check();
      await mainButton(page).click();
      await expect(failedHeading(page)).toBeFocused({ timeout: 60000 });
      await expect(page.getByText('The tool could not be loaded. Check your connection and try again.')).toBeVisible();
      block = false;
      await page.getByRole('button', { name: 'Go back to your file', exact: true }).click();
      await expect(page.getByRole('radio', { name: 'German', exact: true })).toBeChecked();
      await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
      await mainButton(page).click();
      await expect(resultHeading(page)).toBeFocused({ timeout: 90000 });
    });
  });

  test('nothing is uploaded: no request, header, console line, title, address or store holds the file’s name or a word read from it, no other host is asked, and only English data is fetched', async ({ page, context, baseURL }) => {
    test.setTimeout(120_000);
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    // A form field and its value, so a leak of what is in the file, not only of what is read, would show.
    const doc = await PDFDocument.load(scan);
    doc.setTitle('SECRET-TITLE');
    const field = doc.getForm().createTextField('SECRET-FIELD');
    field.setText('SECRET-VALUE');
    field.addToPage(doc.getPage(2), { x: 50, y: 50, width: 200, height: 20 });
    await open(page);
    const seen = watch(context, page);
    await pickReady(page, asPdf('qz7letter.pdf', await doc.save()));
    await mainButton(page).click();
    await expect(resultHeading(page)).toBeFocused({ timeout: 90000 });
    const { name, bytes } = await download(page);
    expect(name).toBe('qz7letter-searchable.pdf');
    expect((await textOf(bytes))[0]).toContain('harbour');
    const secrets = ['qz7letter', 'SECRET-TITLE', 'SECRET-FIELD', 'SECRET-VALUE', 'Meeting notes', 'harbour', 'green folder'];
    await headersRead(seen);
    await expectNextStepAddresses(page, secrets, nextSteps);
    expect(violations(seen, new URL(baseURL!).origin, secrets, toolFiles('ocr-pdf').all)).toEqual([]);
    const asked = paths(seen);
    for (const file of [/\/tesseract-core-simd-lstm-[A-Za-z0-9_-]{8}\.wasm$/, /\/tesseract-core-simd-lstm-[A-Za-z0-9_-]{8}\.js$/, /\/ocr-pdf-/, /\/pdf\.worker\.min-/, /\/pdflib-/]) expect(asked.some((each) => file.test(each)), String(file)).toBe(true);
    expect(dataAsked(seen)).toEqual(['eng']);
    // No word read is on the page either: the result says nothing of what was read.
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    for (const word of ['harbour', 'green folder', 'SECRET']) expect(html).not.toContain(word);
    const held = await traces(page, context);
    expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
    for (const secret of secrets) {
      expect(held.title).not.toContain(secret);
      expect(held.address).not.toContain(secret);
      for (const line of consoleText) expect(line).not.toContain(secret);
    }
    // Tesseract writes notes about a page to its console; ours are dropped.
    expect(consoleText.filter((line) => /tesseract|resolution|diacritics|image/i.test(line))).toEqual([]);
  });
});
