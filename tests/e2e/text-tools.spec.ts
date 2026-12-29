// The four text tools in a real browser, at a phone width and a desktop width, with the real engines (add-text-tools):
// Page count and file info, Compare two PDFs, PDF to Markdown, and Text and Markdown to PDF. Each is run on a file, its
// result read on the page and in the download, on the files it turns away, and under the no-upload watcher.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from '@cantoo/pdf-lib';
import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses } from './next-steps';
import { headersRead, violations, watch } from './no-upload';
import { toolFiles } from './tool-files';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const password = 'open-sesame';

type Given = { name: string; mimeType: string; buffer: Buffer };
const pdf = (name: string, from: string): Given => ({ name, mimeType: 'application/pdf', buffer: readFileSync(fixture(from)) });
const text = (name: string, buffer: Buffer | string, mimeType = 'text/plain'): Given => ({ name, mimeType, buffer: Buffer.from(buffer as string) });

/** A PDF with one page of lines for each list given. */
async function pages(name: string, ...lists: string[][]): Promise<Given> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont('Helvetica');
  for (const list of lists) {
    const page = doc.addPage([400, 400]);
    list.forEach((line, at) => page.drawText(line, { x: 30, y: 360 - at * 20, size: 12, font }));
  }
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
}

const picker = (page: Page) => page.locator('input[type=file]').first();
const rows = (page: Page) => page.locator('astro-island ol > li');
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

/** Picks files, types the password when one is given, and presses the main button once it is available. */
async function start(page: Page, button: string, files: Given[], typed?: string) {
  await picker(page).setInputFiles(files);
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

/** The value under a label of the report shown on the page. */
const entry = (page: Page, label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');

test.describe('Page count and file info', heldTag('pdf-info'), () => {
  test('shows the page count, sizes, details and restrictions on the page, and gives the same list as a text file', async ({ page }) => {
    await open(page, '/pdf-info');
    await start(page, 'Show the file’s details', [pdf('report.pdf', 'rich.pdf')]);
    await finished(page, 'The file’s details');
    await expect(entry(page, 'Pages')).toHaveText(/^\d+$/);
    await expect(entry(page, 'Page size').first()).toHaveText(/ mm/);
    await expect(entry(page, 'Password to open')).toHaveText('No');
    await expect(page.locator('dl')).not.toHaveCount(0);
    await noSidewaysScroll(page);
    const given = await download(page);
    expect(given.name).toBe('report-info.txt');
    const list = given.bytes.toString('utf8');
    expect(list).toContain(`Pages: ${await entry(page, 'Pages').textContent()}\n`);
    expect(list).toContain(`Title: ${await entry(page, 'Title').textContent()}\n`);
    expect(list).not.toContain('report');
    // Starting again forgets the list.
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(page.locator('astro-island dl')).toHaveCount(0);
  });

  test('a protected file asks for its password, then says it needs one; a damaged file is named', async ({ page }) => {
    await open(page, '/pdf-info');
    await start(page, 'Show the file’s details', [pdf('locked.pdf', 'password.pdf')], password);
    await finished(page, 'The file’s details');
    await expect(entry(page, 'Password to open')).toHaveText('Yes');
    await page.getByRole('button', { name: 'Start again' }).click();
    await picker(page).setInputFiles([pdf('broken.pdf', 'damaged-xref.pdf')]);
    await expect(page.getByRole('heading', { name: 'broken.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30_000 });
  });
});

test.describe('Compare two PDFs', heldTag('compare-pdf'), () => {
  const first = ['Contract', 'The price is 100 rupees.', 'Paid every month.'];
  const last = ['Signed by both sides.'];

  test('names removed and added lines in words and marks, with a page put in found once', async ({ page }) => {
    await open(page, '/compare-pdf');
    await start(page, 'Compare and show', [await pages('old.pdf', first, last), await pages('new.pdf', ['Contract', 'The price is 120 rupees.', 'Paid every month.'], ['A new page.'], last)]);
    await finished(page, 'The comparison is ready');
    await expect(entry(page, 'First file')).toHaveText('old.pdf');
    await expect(entry(page, 'Second file')).toHaveText('new.pdf');
    await expect(entry(page, 'Lines only in the first file')).toHaveText('1');
    await expect(entry(page, 'Lines only in the second file')).toHaveText('2');
    await expect(page.locator('del')).toHaveText(['The price is 100 rupees.']);
    await expect(page.locator('ins')).toHaveText(['The price is 120 rupees.', 'A new page.']);
    // Told by the word beside each line and by its line through or under, not by colour.
    await expect(entry(page, 'Removed')).toHaveText('The price is 100 rupees.');
    expect(await page.locator('del').evaluate((each) => getComputedStyle(each).textDecorationLine)).toBe('line-through');
    expect(await page.locator('ins').first().evaluate((each) => getComputedStyle(each).textDecorationLine)).toBe('underline');
    await noSidewaysScroll(page);
    const given = await download(page);
    expect(given.name).toBe('old-compared.txt');
    const list = given.bytes.toString('utf8');
    expect(list).toContain('Removed: The price is 100 rupees.\nAdded: The price is 120 rupees.');
    expect(list).not.toMatch(/old|new\.pdf/);
  });

  test('waits for two files, and says to remove a third', async ({ page }) => {
    await open(page, '/compare-pdf');
    const main = page.getByRole('button', { name: 'Compare and show' });
    await picker(page).setInputFiles([await pages('a.pdf', first)]);
    await expect(rows(page)).toHaveCount(1);
    await expect(main).toHaveAttribute('aria-disabled', 'true');
    await expect(main).toHaveAccessibleDescription('Choose two PDF files to compare.', { timeout: 30_000 });
    await picker(page).setInputFiles([await pages('b.pdf', first), await pages('c.pdf', last)]);
    await expect(rows(page)).toHaveCount(3);
    await expect(main).toHaveAccessibleDescription('This tool compares two files. Remove the others first.', { timeout: 30_000 });
    await expect(main).toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('button', { name: /^Remove c\.pdf|^Remove$/ }).last().click();
    await expect(main).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 });
    await main.click();
    await finished(page, 'The comparison is ready');
    await expect(page.getByText('The text of the two files is the same.')).toBeVisible();
  });
});

test.describe('PDF to Markdown', heldTag('pdf-to-markdown'), () => {
  test('gives a .md file with a heading by its size; a scan has no text', async ({ page }) => {
    await open(page, '/pdf-to-markdown');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont('Helvetica');
    const sheet = doc.addPage([400, 400]);
    sheet.drawText('A large title', { x: 30, y: 360, size: 24, font });
    ['Some words of the page, with a * in them,', 'going on over the line.'].forEach((line, at) => sheet.drawText(line, { x: 30, y: 320 - at * 14, size: 11, font }));
    await start(page, 'Convert to Markdown and download', [{ name: 'report.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }]);
    await finished(page, 'Your Markdown file is ready');
    await noSidewaysScroll(page);
    const given = await download(page);
    expect(given.name).toBe('report.md');
    expect(given.bytes.toString('utf8')).toBe('# A large title\n\nSome words of the page, with a \\* in them, going on over the line.\n');
    await page.getByRole('button', { name: 'Start again' }).click();
    await start(page, 'Convert to Markdown and download', [pdf('scan.pdf', 'scanned.pdf')]);
    await finished(page, 'No text was found in this file.');
  });
});

test.describe('Text and Markdown to PDF', heldTag('text-to-pdf'), () => {
  test('text: a PDF on the paper chosen; a file with other letters names them and makes nothing', async ({ page }) => {
    // A file turned away leaves its notice with the one way on.
    const another = () => page.getByRole('button', { name: 'Choose another file' }).click();
    await open(page, '/text-to-pdf');
    await expect(picker(page)).toHaveAttribute('accept', /text\/plain.*\.txt/);
    await picker(page).setInputFiles([text('hindi.txt', readFileSync(fixture('text/hindi.txt')))]);
    await expect(page.getByRole('heading', { name: /^hindi\.txt holds characters this tool cannot write yet: .*न.*, .*म.*, .*स/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Convert and download' })).toHaveCount(0);
    await another();
    await picker(page).setInputFiles([text('old.txt', readFileSync(fixture('text/latin1.txt')))]);
    await expect(page.getByText('It may be saved in an older encoding.').first()).toBeVisible({ timeout: 30_000 });
    await another();
    await picker(page).setInputFiles([pdf('report.pdf', 'text.pdf')]);
    await expect(page.getByRole('status').filter({ hasText: 'report.pdf is not a text file, so it was not added.' })).toBeVisible();

    await picker(page).setInputFiles([text('notes.txt', readFileSync(fixture('text/notes.txt')))]);
    await page.getByRole('radio', { name: 'Letter, 8.5 by 11 inches' }).check({ timeout: 30_000 });
    await noSidewaysScroll(page);
    await page.getByRole('button', { name: 'Convert and download' }).click();
    await finished(page, 'Your PDF is ready');
    const given = await download(page);
    expect(given.name).toBe('notes.pdf');
    const doc = await PDFDocument.load(new Uint8Array(given.bytes), { updateMetadata: false });
    expect(doc.getPages().map((each) => each.getSize())).toEqual([{ width: 612, height: 792 }]);
    expect([doc.getTitle(), doc.getAuthor(), doc.getProducer()]).toEqual([undefined, undefined, undefined]);
  });

  test('Markdown: a .md file with no type of its own is taken, and its picture is not fetched', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (sent) => asked.push(sent.url()));
    await open(page, '/markdown-to-pdf');
    await start(page, 'Convert and download', [text('notes.md', readFileSync(fixture('text/notes.md')), '')]);
    await finished(page, 'Your PDF is ready');
    const given = await download(page);
    expect(given.name).toBe('notes.pdf');
    expect((await PDFDocument.load(new Uint8Array(given.bytes), { updateMetadata: false })).getPageCount()).toBe(1);
    expect(asked.filter((url) => url.includes('example.org'))).toEqual([]);
  });
});

const uploads: { id: string; path: string; button: string; done: string; files: () => Promise<Given[]>; typed?: string; steps: string[]; secrets: string[] }[] = [
  { id: 'pdf-info', path: '/pdf-info', button: 'Show the file’s details', done: 'The file’s details', files: async () => [pdf('qz7report.pdf', 'password.pdf')], typed: password, steps: [], secrets: ['qz7report', password] },
  {
    id: 'compare-pdf',
    path: '/compare-pdf',
    button: 'Compare and show',
    done: 'The comparison is ready',
    files: async () => [await pages('qz7old.pdf', ['qz7secret one']), await pages('qz7new.pdf', ['qz7secret two'])],
    steps: [],
    secrets: ['qz7old', 'qz7new', 'qz7secret'],
  },
  { id: 'pdf-to-markdown', path: '/pdf-to-markdown', button: 'Convert to Markdown and download', done: 'Your Markdown file is ready', files: async () => [await pages('qz7report.pdf', ['qz7secret words'])], steps: [], secrets: ['qz7report', 'qz7secret'] },
  ...['/text-to-pdf', '/markdown-to-pdf'].map((path) => ({
    id: 'text-to-pdf',
    path,
    button: 'Convert and download',
    done: 'Your PDF is ready',
    files: async () => [text('qz7notes.txt', 'qz7secret words and ![qz7picture](https://example.org/qz7.png)')],
    steps: ['Add page numbers', 'Merge PDF', 'Protect with a password'],
    secrets: ['qz7notes', 'qz7secret', 'qz7picture', 'example.org'],
  })),
];

for (const each of uploads) {
  test.describe('nothing is uploaded', heldTag(each.id), () => {
    test(`${each.path}: no request, address, title or console line holds the file's name, words or password, and only the tool's own files are fetched`, async ({ page, context, baseURL }) => {
      const said: string[] = [];
      page.on('console', (message) => said.push(message.text()));
      await open(page, each.path);
      const seen = watch(context, page);
      await start(page, each.button, await each.files(), each.typed);
      await finished(page, each.done);
      await download(page);
      await headersRead(seen);
      await expectNextStepAddresses(page, each.secrets, each.steps);
      expect(violations(seen, new URL(baseURL!).origin, each.secrets, toolFiles(each.id).all)).toEqual([]);
      const places = [...said, await page.title(), page.url(), JSON.stringify(await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, document.cookie]))].join('\n');
      for (const secret of each.secrets) expect(places).not.toContain(secret);
      // Nothing of the file is left on the page once it starts again.
      await page.getByRole('button', { name: 'Start again' }).click();
      for (const secret of each.secrets) await expect(page.locator('astro-island')).not.toContainText(secret);
    });
  });
}
