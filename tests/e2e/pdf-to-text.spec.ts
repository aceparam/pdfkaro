// PDF to text in a real browser, at a phone width and a desktop width, with the real engine: the page and its
// words, choosing a file, a text file downloaded and read back, progress and Cancel, every state, the keyboard,
// and the promise that nothing about a file, its text or its password leaves the device (add-pdf-to-text).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type BrowserContext, type FileChooser, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNoNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { formatSize } from '../../src/widget/format';
import { headersRead, traces, violations, watch, type Seen } from './no-upload';
import { toolFiles } from './tool-files';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const password = 'open-sesame';

const path = '/pdf-to-text';
const words = {
  title: 'Convert PDF to text in your browser - PDFkaro',
  description: 'Copy the text of a PDF into a plain text file. The file stays on your device and is not uploaded.',
  heading: 'Convert PDF to text',
  sentence: 'Copy the text of a PDF into a plain text file. Your file stays on your device.',
  button: 'Convert to text and download',
  done: 'Your text file is ready',
  failed: 'The conversion did not finish.',
  none: 'No text was found in this file.',
  noneAdvice: 'A scan or a photo of pages holds pictures of words, not text. Text in Chinese, Japanese or Korean in some files cannot be read by this tool either.',
};
const notes = [
  'The PDF itself was not changed.',
  'A page that is a scan or a picture has no text to copy, so the file has only the line with its page number.',
  'Letters in Hindi, Telugu, Arabic and other scripts with joined letters may be missing (each shown as the replacement mark \u{fffd}) or out of order. Check the text before you use it.',
  'A line “Some text on page 3 may be missing” means this tool may not have read all the text on that page, often Chinese, Japanese or Korean.',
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
  // A fixture's name, or an absolute path to a file made outside the repo.
  await picker(page).setInputFiles(typeof file === 'string' ? (isAbsolute(file) ? file : fixture(file)) : file);
}
/** Picks a file and waits until it has been read. */
async function pickReady(page: Page, file: Given) {
  await pick(page, file);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).filter({ hasText: /Getting ready|Trying the password/ })).toHaveCount(0, { timeout: 30000 });
  // The main button is available once the worker's pick set has settled (add-uniform-requests); a press before then
  // does nothing.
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

/** Converts, downloads and gives the file's name, bytes and the type the page gave it. */
async function convertAndDownload(page: Page, atResult?: () => Promise<void>) {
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

/**
 * A one-page file whose text PDF.js takes about two minutes to read: forms nested 4 deep and 23 wide drawing one
 * 1,000-letter piece, written once outside the repo. Its job would stop at the 256 MB limit; the test cancels it first.
 */
function slowFile(): string {
  const path = join(tmpdir(), 'pdfkaro-e2e-slow-text.pdf');
  if (existsSync(path)) return path;
  const objects: Buffer[] = [];
  const add = (body: string | Buffer) => objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body));
  const stream = (dict: string, data: string) => {
    const packed = deflateSync(Buffer.from(data));
    return Buffer.concat([Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`), packed, Buffer.from('\nendstream')]);
  };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Count 1 /Kids [9 0 R] >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const letters = Array.from({ length: 1000 }, (_, index) => String.fromCharCode(97 + (index % 26))).join('');
  add(stream('/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >>', `BT /F1 0.4 Tf 20 700 Td (${letters}) Tj ET`));
  for (let level = 0; level < 4; level++) add(stream(`/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /XObject << /B ${4 + level} 0 R >> >>`, Array.from({ length: 23 }, () => '/B Do').join(' ')));
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /T 8 0 R >> >> /Contents 10 0 R >>`);
  add(stream('', '/T Do'));
  const parts = [Buffer.from('%PDF-1.7\n')];
  let offset = parts[0]!.length;
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(offset);
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
    parts.push(part);
    offset += part.length;
  });
  const table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map((each) => `${String(each).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(Buffer.from(`${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`));
  writeFileSync(path, Buffer.concat(parts));
  return path;
}

const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);

/** text.pdf's text as this tool writes it. */
const textPdf = [1, 2, 3]
  .map((page) => [`--- Page ${page} ---`, `Ordinary document, page ${page}`, ...Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of plain text on page ${page}, so that the page has words to keep.`)].join('\n'))
  .join('\n\n')
  .concat('\n');

/** Records every line above the bar and every value of the bar, from the first change after it is called. */
async function recordProgress(page: Page) {
  await page.evaluate(() => {
    const seen: { line: string; value: number }[] = [];
    (window as unknown as { progress: typeof seen }).progress = seen;
    const note = () => {
      const line = document.querySelector('p[class*=progressLine]')?.textContent ?? '';
      const bar = document.querySelector('[role=progressbar]');
      if (!line || !bar) return;
      const value = Number(bar.getAttribute('aria-valuenow'));
      const last = seen.at(-1);
      if (!last || last.line !== line || last.value !== value) seen.push({ line, value });
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-valuenow'] });
  });
}
const recorded = (page: Page) => page.evaluate(() => (window as unknown as { progress: { line: string; value: number }[] }).progress);

// ---------------------------------------------------------------------------

// Every test of this held tool's page carries its tag (hold-phase-2-tools, design decision 9): @held while the tool is held
// back, so they run in the full test build's projects only, and move to the published build when it is released. Not
// re-indented, so every multi-line string keeps its bytes.
test.describe('PDF to text', heldTag('pdf-to-text'), () => {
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
    expect(fetched.filter((each) => /tool\.worker|pdf-to-text-|thumbnail|pdf\.worker|ToolWorkspace.*\.js/.test(each))).toEqual([]);
    await noSidewaysScroll(page);
    const html = await (await request.get(path)).text();
    for (const each of [
      'How to copy the text of a PDF',
      'Why was no text found?',
      'Why is some text missing or out of order?',
      'Will it copy text I cannot see?',
      'A black box drawn over text does not remove it, and neither does a redaction mark that has not been applied: this tool copies that text out.',
      'Does it copy form fields and comments?',
      'Can I convert only some pages?',
      'Is my file uploaded?',
      'This tool copies the text even from a file that is set to forbid copying. Copy only text you are allowed to.',
    ])
      expect(html).toContain(each);
    // The page line is quoted as the file writes it, with no-break spaces, not turned into dashes or code.
    const below = await page.locator('main section').last().innerText();
    // Word joiners hold the hyphens and the no-break spaces together, so the line does not wrap inside its quote.
    expect(below).toContain('\u201c-\u2060-\u2060-\u2060\u00a0Page\u00a03\u00a0-\u2060-\u2060-\u201d');
    expect(below).not.toContain('!');
    expect(below).not.toMatch(/[\u2013\u2014] ?Page/);
    expect(html).not.toContain('<code>');
    expect(readFileSync(join(here, '../../src/content/tools/pdf-to-text.md'), 'utf8')).toMatch(/^---\nstatus: Draft\. Waiting for the owner to review/);
    // Four related tools, published ones only, never itself.
    for (const href of ['/pdf-to-jpg', '/pdf-to-png', '/extract-pdf-pages', '/split-pdf']) expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain('href="/pdf-to-text"');
    await pickReady(page, 'text.pdf');
    await expect(mainButton(page)).toBeVisible();
  });

  test('the home page and the Convert from PDF hub list it after PDF to PNG', async ({ page }) => {
    for (const where of ['/', '/convert-from-pdf']) {
      await page.goto(where);
      const links = await page.locator('a[href^="/pdf-to-"]').evaluateAll((all) => all.map((link) => link.getAttribute('href')));
      expect(links, where).toEqual(['/pdf-to-jpg', '/pdf-to-png', '/pdf-to-text', '/pdf-to-markdown']);
    }
  });
});

test.describe('choosing a file', () => {
  test('lists one row with its first page, pages and size; a second file replaces it; not a PDF is refused by name', async ({ page }) => {
    await open(page);
    await pickReady(page, 'text.pdf');
    const size = formatSize(readFileSync(fixture('text.pdf')).length);
    await expect(rows(page)).toContainText('text.pdf');
    await expect(rows(page)).toContainText(`3 pages, ${size}`);
    await expect(rows(page).locator('img')).toHaveCount(1, { timeout: 20000 });
    await expect(mainButton(page)).toBeFocused();
    await pickReady(page, 'mixed.pdf');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText('mixed.pdf');
    await pick(page, 'not-a-pdf.pdf');
    await expect(page.locator('p:not([role=status])', { hasText: 'not-a-pdf.pdf is not a PDF, so it was not added.' })).toBeVisible();
    await noSidewaysScroll(page);
  });
});

test.describe('converting', () => {
  test('text.pdf: text.txt, typed as UTF-8 text, word for word with page lines, no byte order mark, no CR; progress by page; the notes', async ({ page }) => {
    await open(page);
    await pickReady(page, 'text.pdf');
    await recordProgress(page);
    const { name, bytes, type } = await convertAndDownload(page, () => expectNoNextSteps(page));
    expect(name).toBe('text.txt');
    expect(type).toBe('text/plain;charset=utf-8');
    expect([bytes[0], bytes[1], bytes[2]]).not.toEqual([0xef, 0xbb, 0xbf]);
    const text = decode(bytes);
    expect(text).not.toContain('\r');
    expect(text).toBe(textPdf);
    await expect(page.locator('astro-island section')).toContainText(formatSize(bytes.length));
    for (const note of notes) await expect(page.getByText(note)).toBeVisible();
    const lines = [...new Set((await recorded(page)).map((step) => step.line))].filter((line) => !line.startsWith('Starting'));
    expect(lines).toEqual(['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3']);
    const values = (await recorded(page)).map((step) => step.value);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    await noSidewaysScroll(page);
  });

  test('done by keyboard alone: Tab, Space and Enter choose the file through the picker, convert, download and start again', async ({ page }) => {
    // Listen before the page loads: Playwright catches file choosers only once a listener is attached.
    const choosers: FileChooser[] = [];
    page.on('filechooser', (chooser) => choosers.push(chooser));
    await open(page);
    // Tab from the top of the page until the picker has focus.
    for (let presses = 0; presses < 40 && !(await picker(page).evaluate((input) => input === document.activeElement)); presses++) await page.keyboard.press('Tab');
    await expect(picker(page)).toBeFocused();
    await page.keyboard.press('Space');
    await expect.poll(() => choosers.length).toBe(1);
    await choosers[0]!.setFiles(fixture('form.pdf'));
    // Focus moves to the main button once the file is listed; it starts a job once the file has been read.
    await expect(rows(page).filter({ hasText: /Getting ready/ })).toHaveCount(0, { timeout: 30000 });
    await expect(mainButton(page)).toBeFocused({ timeout: 30000 });
    // The button is available once the worker's pick set has settled (add-uniform-requests).
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
    await page.keyboard.press('Enter');
    await expect(resultHeading(page)).toBeFocused({ timeout: 30000 });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Download' })).toBeFocused();
    const download = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    expect((await download).suggestedFilename()).toBe('form.txt');
    const again = page.getByRole('button', { name: 'Start again' });
    for (let presses = 0; presses < 10 && !(await again.evaluate((button) => button === document.activeElement)); presses++) await page.keyboard.press('Tab');
    await expect(again).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  });

  test('Cancel during a job of about two minutes stops the work and lists the file again', async ({ page }) => {
    await open(page);
    await pickReady(page, slowFile());
    await mainButton(page).click();
    // The one page takes PDF.js about two minutes to read, so Cancel is pressed while it is surely still working.
    await expect(page.locator('p[class*=progressLine]')).toHaveText('Page 1 of 1', { timeout: 30000 });
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(mainButton(page)).toBeFocused();
    await expect(rows(page)).toContainText('pdfkaro-e2e-slow-text.pdf');
    await expect(resultHeading(page)).toHaveCount(0);
    // The worker was ended: nothing finishes later.
    await page.waitForTimeout(2000);
    await expect(resultHeading(page)).toHaveCount(0);
  });

  test('scanned.pdf: no text found, with focus on the heading and its advice read with it, no Download', async ({ page }) => {
    await open(page);
    await pickReady(page, 'scanned.pdf');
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
  test('a protected file asks for its password; a wrong one says so; the right one gives its three pages', async ({ page }) => {
    await open(page);
    await pick(page, 'password.pdf');
    const field = page.getByLabel('Password for password.pdf');
    await expect(field).toBeFocused();
    await expect(page.getByText(/stays in (this|your) browser/).first()).toBeVisible();
    await expect(mainButton(page)).toHaveCount(0);
    await field.fill('not-it');
    await page.keyboard.press('Enter');
    await expect(page.getByText('That password did not open the file. Check it and try again.')).toBeVisible();
    await field.fill(password);
    await page.keyboard.press('Enter');
    await expect(mainButton(page)).toBeFocused();
    const { name, bytes } = await convertAndDownload(page);
    expect(name).toBe('password.txt');
    expect(decode(bytes)).toBe(textPdf);
  });

  test('a file with restrictions only asks for no password', async ({ page }) => {
    await open(page);
    await pickReady(page, 'restricted.pdf');
    await expect(page.getByLabel(/^Password for /)).toHaveCount(0);
    const { bytes } = await convertAndDownload(page);
    expect(decode(bytes)).toBe(textPdf);
  });

  test('a damaged file says so, links to Repair PDF and offers to choose another', async ({ page }) => {
    await open(page);
    await pick(page, 'damaged-xref.pdf');
    await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible();
    await expectRepairLink(page);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
  });

  test('when the engine cannot be fetched, the page says so', async ({ page, context }) => {
    await context.route(/\/_astro\/pdf-to-text-/, (route) => route.abort());
    await open(page);
    await pick(page, 'text.pdf');
    await expect(failedHeading(page)).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('The tool could not be loaded. Check your connection and try again.')).toBeVisible();
  });

  /** An engine that reads the file as the real one does, then throws as a hostile file would. */
  const failingEngine = (thrown: string) =>
    `export const loads = { read: ['qpdf'], job: ['pdfjs'] }; export const inspect = async () => ({ kind: 'ready', pages: 3 }); export const run = async () => { ${thrown} };`;

  test('text past 256 MB stops the job with its own sentence naming the limit, keeping the file; the work stop names none', async ({ page, context }) => {
    for (const [thrown, sentence] of [
      [
        "const error = new Error('x'); error.name = 'OutputTooLarge'; error.limit = 268435456; throw error;",
        'This file has too much text to copy, more than the 256 MB this tool makes at once. Use Split PDF first, then convert the parts.',
      ],
      ["const error = new Error('x'); error.name = 'OutputTooLarge'; throw error;", 'This file has too much text to copy at once. Use Split PDF first, then convert the parts.'],
    ] as const) {
      await context.unrouteAll({ behavior: 'wait' });
      await context.route(/\/_astro\/pdf-to-text-[A-Za-z0-9_-]{8}\.js$/, (route) => route.fulfill({ contentType: 'text/javascript', body: failingEngine(thrown) }));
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
    const { name, type } = await convertAndDownload(page);
    expect(name).toBe('pdfkaro-e2e-large.txt');
    expect(type).toBe('text/plain;charset=utf-8');
  });
});

// ---------------------------------------------------------------------------
// Nothing is uploaded.

const filesAfterPick = () => toolFiles('pdf-to-text').all;
const fetchedPaths = (seen: Seen[]) => [...new Set(seen.filter((request) => !request.url.startsWith('blob:')).map((request) => new URL(request.url).pathname))];

async function watchedRun(page: Page, given: Given, typed?: string) {
  await pick(page, given);
  if (typed) {
    await page.getByLabel(/^Password for /).fill(typed);
    await page.keyboard.press('Enter');
  }
  await expect(rows(page).filter({ hasText: /Getting ready|Trying the password/ })).toHaveCount(0, { timeout: 30000 });
}

/** Converts, downloads, and gives the text file read back, without fetching anything from the page. */
async function downloadText(page: Page, atResult?: () => Promise<void>) {
  await mainButton(page).click();
  await expect(resultHeading(page)).toBeFocused({ timeout: 90000 });
  await atResult?.();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await download;
  return { name: done.suggestedFilename(), text: decode(new Uint8Array(readFileSync((await done.path())!))) };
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

const richSecrets = ['Chapter one', 'Chapter two', 'note.txt', 'Bookmarks, a link and an attachment', 'A note kept inside the PDF'];
const taggedSecrets = ['SECRET-ALT-TEXT', 'SECRET-ACTUAL-TEXT', 'SECRET-DEST-NAME', 'SECRET-THREAD-TITLE', 'SECRET-TAGGED-VALUE', 'SECRET-TAGGED-FIELD', 'SECRET-LINK', 'SECRET-NOTE', 'A tagged file'];
const fontSecrets = ['Helvetica', 'LiberationSans'];
// The lines each text file is checked to hold before the requests are judged for them.
const textLines = ['Visit example.org', 'SECRET-PAGE-TWO-TEXT', 'Line 17 of plain text on page 2, so that the page has words to keep.'];

test.describe('nothing is uploaded', () => {
  test('rich.pdf under a telling name, tagged.pdf, and password.pdf with its password: each text file holds its line, and no request, header, console line, title, address or the page holds them', async ({ page, context, baseURL }) => {
    test.setTimeout(120_000);
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    await open(page);
    const seen = watch(context, page);
    await watchedRun(page, { name: 'qz7rich.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('rich.pdf')) });
    const rich = await downloadText(page);
    expect(rich.name).toBe('qz7rich.txt');
    expect(rich.text).toContain(textLines[0]);
    for (const line of textLines) expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(line);
    await page.getByRole('button', { name: 'Start again' }).click();
    await watchedRun(page, 'tagged.pdf');
    const tagged = await downloadText(page);
    expect(tagged.text).toContain(textLines[1]);
    await page.getByRole('button', { name: 'Start again' }).click();
    await watchedRun(page, { name: 'qz7report.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('password.pdf')) }, password);
    const report = await downloadText(page);
    expect(report.name).toBe('qz7report.txt');
    expect(report.text).toContain(textLines[2]);
    for (const line of textLines) expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(line);

    const secrets = ['qz7rich.pdf', 'qz7rich', 'qz7report.pdf', 'qz7report', password, ...textLines, ...richSecrets, ...taggedSecrets, ...fontSecrets];
    await headersRead(seen);
    // The result is a zip or a text file, so it shows no next steps (add-next-steps).
    await expectNextStepAddresses(page, secrets, []);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const fetched = fetchedPaths(seen);
    // qpdf (at the pick), PDF.js with its worker and data, the thumbnail step and the engine were fetched; fflate,
    // pdf-lib and the other engines were not.
    for (const name of [/\/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, /\/pdf-to-text-/, /\/pdf-[A-Za-z0-9_-]{8}\.js$/, /\/pdf\.worker\.min-/, /\/pdfjs-data-/, /\/thumbnail-/]) {
      expect(fetched.some((each) => name.test(each)), String(name)).toBe(true);
    }
    for (const other of [/\/fflate-/, /\/pdflib-/, /\/pdf-to-images-/, /\/repair-pdf-/, /\/picture-/, /\/plain-/, /\/stamp-/, /\/pages-/, /\/shrink-/, /\/content-/, /\/flatten-pdf-/, /\/fill-pdf-form-/]) {
      expect(fetched.some((each) => other.test(each)), String(other)).toBe(false);
    }
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(page.locator('astro-island')).not.toContainText('qz7report');
    for (const line of textLines) expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(line);
    await expectNothingHeld(page, context, secrets, consoleText);
  });

  test("the console watcher reads PDF.js's own worker, nested in the tool worker: a line planted there is seen", async ({ page, context }) => {
    // The plant: PDF.js's worker file, served with one console line before its own code. If the page's console
    // events did not carry that worker's lines, the no-upload test above could not see a leak from it.
    await context.route(/\/_astro\/pdf\.worker\.min-[A-Za-z0-9_-]{8}\.mjs$/, async (route) => {
      const response = await route.fetch();
      route.fulfill({ response, body: `console.log('qz7-planted-in-pdfjs-worker');\n${await response.text()}` });
    });
    const consoleText: string[] = [];
    // The same listener the no-upload test above uses: the page's console events.
    page.on('console', (message) => consoleText.push(message.text()));
    await open(page);
    await pickReady(page, 'text.pdf');
    await expect.poll(() => consoleText.some((line) => line.includes('qz7-planted-in-pdfjs-worker')), { timeout: 20000 }).toBe(true);
  });
});
});
