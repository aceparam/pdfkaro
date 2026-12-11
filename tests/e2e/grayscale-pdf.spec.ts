// Grayscale PDF in a real browser, at a phone width and a desktop width, with the real engine: choosing a file,
// turning a coloured file grey (checked with qpdf and drawn by PDF.js), a file with nothing to turn grey, a file that
// needs a password, progress, Cancel and failures (a page with too much drawing among them), every other state, the
// words below the tool, and the promise that nothing about a file leaves the device or reaches storage, the title,
// the address or either console.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { type BrowserContext, type ConsoleMessage, type Download, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { createQpdf } from '../../src/engines/qpdf';
import { formatSize } from '../../src/widget/format';
import { headersRead, traces, violations, watch, type Seen } from './no-upload';
import { toolFiles } from './tool-files';
import { allNeutral, draw } from '../unit/grayscale-helpers';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => join(here, '../fixtures', name);
const open = 'open-sesame';
/** The marked password of the file protected in the no-upload test. */
const marked = 'Qz7 pw#%@ Kv4';
const outputLimitSentence = 'The new file would be far larger than expected, so it was not made. The file may be damaged. Try another copy of it.';
const noneHeading = 'Nothing in this file was turned grey.';
const noneAdvice =
  'No new file was made. Its pages may already use only grey, or their colours may be kinds this tool leaves as they are, such as spot colours, Lab colours or JPEG 2000 pictures.';
const resultNotes = [
  "Pages now show in grey, and print in grey on office printers. The text can still be searched. The colours in the pages' drawing and pictures are still stored in the file, and it stays about the same size. A few kinds of colour, such as spot colours, are left as they are; the questions below name them.",
  "Links, form fields, notes, bookmarks, attached files and the document's details are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.",
];
const pageTooLarge = 'Page 14 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest.';

const picker = (page: Page) => page.locator('input[type=file]').first();
const mainButton = (page: Page) => page.getByRole('button', { name: 'Convert to grayscale and download' });
const rows = (page: Page) => page.locator('astro-island ol > li');
const summary = (page: Page) => page.locator('astro-island p[tabindex="-1"]');
const status = (page: Page) => page.locator('[role=status]').first();
const passwordField = (page: Page) => page.getByLabel(/^Password for /);
const resultHeading = (page: Page) => page.getByRole('heading', { name: 'Your grayscale file is ready' });
const failedHeading = (page: Page) => page.getByRole('heading', { name: 'The file was not converted.' });
const anotherFile = (page: Page) => page.getByLabel('Choose another file');
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' });
const goBack = (page: Page) => page.getByRole('button', { name: 'Go back to your file', exact: true });
const startAgain = (page: Page) => page.getByRole('button', { name: 'Start again' });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function openPage(page: Page) {
  await page.goto('/grayscale-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

type Given = string | { name: string; mimeType: string; buffer: Buffer };
async function pick(page: Page, file: Given) {
  await picker(page).setInputFiles(typeof file === 'string' ? fixture(file) : file);
}
const nameOf = (file: Given) => (typeof file === 'string' ? file : file.name);
const asFile = (name: string, bytes: Uint8Array): Given => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });

/** Waits until this file is listed and read, with the main button on screen. */
async function waitUntilRead(page: Page, file: Given) {
  await expect(rows(page).filter({ hasText: nameOf(file) })).toHaveCount(1, { timeout: 30000 });
  await expect(rows(page).filter({ hasText: /Getting ready|Trying the password/ })).toHaveCount(0, { timeout: 30000 });
  await expect(mainButton(page)).toBeVisible({ timeout: 30000 });
}

async function pickReady(page: Page, file: Given, password?: string) {
  await pick(page, file);
  await expect(rows(page)).toHaveCount(1);
  if (password !== undefined) {
    await expect(passwordField(page)).toBeFocused({ timeout: 30000 });
    await passwordField(page).fill(password);
    await page.keyboard.press('Enter');
  }
  await waitUntilRead(page, file);
}

async function drop(page: Page, names: string[]) {
  const files = names.map((name) => ({ name, data: readFileSync(fixture(name)).toString('base64') }));
  await page.evaluate((given) => {
    const transfer = new DataTransfer();
    for (const { name, data } of given) transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: 'application/pdf' }));
    for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, files);
}

/** Presses the main button and downloads the result. */
async function convertAndDownload(page: Page, atResult?: () => Promise<void>): Promise<{ download: Download; bytes: Uint8Array }> {
  await mainButton(page).click();
  await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
  await atResult?.();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await download;
  return { download: done, bytes: new Uint8Array(readFileSync((await done.path())!)) };
}

const qpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
async function qpdfOn(bytes: Uint8Array, args: string[]) {
  const tool = await qpdf();
  tool.write('/r.pdf', bytes);
  return tool.call([...args, '/r.pdf']);
}

/** Not encrypted, passing qpdf's check with no password. */
async function expectPlain(bytes: Uint8Array) {
  expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
  const { out } = await qpdfOn(bytes, ['--json=2', '--json-key=encrypt']);
  expect((JSON.parse(out) as { encrypt: { encrypted: boolean } }).encrypt.encrypted).toBe(false);
}

/** Each page's text, read by PDF.js. */
async function pageTexts(bytes: Uint8Array, password?: string): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), password, verbosity: 0 });
  try {
    const doc = await task.promise;
    const texts: string[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const content = await (await doc.getPage(number)).getTextContent();
      texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
    }
    return texts;
  } finally {
    await task.destroy();
  }
}

/** Records every line above the bar and every value of the bar, from the first change after it is called. */
async function recordProgress(page: Page) {
  await page.evaluate(() => {
    const seen: { line: string; value: number }[] = [];
    (window as unknown as { progress: typeof seen }).progress = seen;
    const take = () => {
      const line = document.querySelector('p[class*=progressLine]')?.textContent ?? '';
      const bar = document.querySelector('[role=progressbar]');
      if (!line || !bar) return;
      const value = Number(bar.getAttribute('aria-valuenow'));
      const last = seen.at(-1);
      if (!last || last.line !== line || last.value !== value) seen.push({ line, value });
    };
    new MutationObserver(take).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-valuenow'] });
  });
}
const recorded = (page: Page) => page.evaluate(() => (window as unknown as { progress: { line: string; value: number }[] }).progress);

/** Records each new text of the status region, from the first change after it is called. */
async function recordStatus(page: Page) {
  await page.evaluate(() => {
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    const region = document.querySelector('[role=status]')!;
    new MutationObserver(() => said.push(region.textContent ?? '')).observe(region, { subtree: true, childList: true, characterData: true });
  });
}
const saidInStatus = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said);

/** No password field carries a `value` attribute, and the page's HTML does not hold the password. */
async function expectNotInMarkup(page: Page, password: string) {
  const markup = await page.evaluate(() => ({
    attributes: [...document.querySelectorAll('input[type=password]')].map((input) => input.getAttribute('value')),
    html: document.documentElement.outerHTML,
  }));
  for (const value of markup.attributes) expect(value).toBeNull();
  expect(markup.html).not.toContain(password);
}

const engineFile = /\/_astro\/grayscale-pdf-[A-Za-z0-9_-]{8}\.js$/;
/**
 * An engine in place of the real one: it reads password.pdf's way (needs a password, opened by open-sesame, wrong
 * otherwise; any other file is ready) and then does what `run` says, with `options` the job's options.
 */
const fakeEngine = (run: string) =>
  `export const loads = { read: ['qpdf'], job: ['qpdf', 'pdfjs'] }; export const inspect = async (file, password) => file.length !== ${readFileSync(fixture('password.pdf')).length} ? { kind: 'ready', pages: 3 } : password === undefined ? { kind: 'needs-password' } : password === '${open}' ? { kind: 'ready', pages: 3 } : { kind: 'wrong-password' };
   export const run = async (files, options) => { ${run} };`;
/** A fake run that gives a small file only when sent open-sesame, so a result proves the password was kept. */
const givesWithPassword = `if (options.passwords?.[0] !== '${open}') throw new Error('x'); return [new Uint8Array([37, 80, 68, 70, 45])];`;

/** Serves `first` for the engine until `next()` is called, then `then`: each worker fetches the engine again. */
async function routeEngine(context: BrowserContext, first: string, then: string) {
  let body = first;
  await context.route(engineFile, (route) => route.fulfill({ contentType: 'text/javascript', body }));
  return {
    next: () => {
      body = then;
    },
  };
}


/** A coloured file made here: red text, a blue line, a green box and an RGB picture, on `pages` pages. */
async function colouredFile(pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pages; index++) {
    const page = doc.addPage([300, 300]);
    page.drawText(`Red words on page ${index + 1}`, { x: 20, y: 250, size: 16, font, color: rgb(0.9, 0.1, 0.1) });
    page.drawLine({ start: { x: 20, y: 220 }, end: { x: 280, y: 220 }, thickness: 6, color: rgb(0.1, 0.2, 0.9) });
    page.drawRectangle({ x: 20, y: 40, width: 120, height: 150, color: rgb(0.1, 0.7, 0.2) });
  }
  return doc.save({ useObjectStreams: false });
}

// ---------------------------------------------------------------------------

// Every test of this held tool's page carries its tag (hold-phase-2-tools, design decision 9): @held while the tool is held
// back, so they run in the full test build's projects only, and move to the published build when it is released. Not
// re-indented, so every multi-line string keeps its bytes.
test.describe('Grayscale PDF', heldTag('grayscale-pdf'), () => {
test.describe('choosing a file', () => {
  test('one row with its first page, pages and size, no Remove and no summary line; "Getting ready" first; then focus on the main button and the status line said once', async ({ page }) => {
    await openPage(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Convert a PDF to grayscale' })).toBeVisible();
    await expect(page.getByText('Turn the colours in a PDF grey and keep its text. Your file stays on your device.')).toBeVisible();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await expect(mainButton(page)).toHaveCount(0);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(engineFile, async (route) => {
      await held;
      await route.continue();
    });
    await pick(page, 'text.pdf');
    await expect(rows(page)).toContainText('Getting ready');
    await recordStatus(page);
    release();
    await waitUntilRead(page, 'text.pdf');
    const size = formatSize(readFileSync(fixture('text.pdf')).length);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText(`3 pages, ${size}`);
    await expect(rows(page).locator('img')).toHaveCount(1, { timeout: 20000 });
    await expect(summary(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Remove text/ })).toHaveCount(0);
    await expect(page.locator('astro-island fieldset, astro-island input[type=radio], astro-island input[type=text]')).toHaveCount(0);
    await expect(status(page)).toHaveText(`text.pdf, 3 pages, ${size}.`);
    expect((await saidInStatus(page)).filter((said) => said === `text.pdf, 3 pages, ${size}.`)).toHaveLength(1);
    await expect(mainButton(page)).toBeFocused();
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await noSidewaysScroll(page);
  });

  test('keyboard only: Tab goes from "Choose another file" to the main button, Enter starts the job, and focus reaches the result, then Download', async ({ page }) => {
    await openPage(page);
    await pickReady(page, 'text.pdf');
    await anotherFile(page).focus();
    await page.keyboard.press('Tab');
    await expect(mainButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(resultHeading(page)).toBeFocused({ timeout: 60000 });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Download' })).toBeFocused();
  });

  test('two files dropped at once: the first is listed, and the page says the tool takes one file', async ({ page }) => {
    await openPage(page);
    await drop(page, ['text.pdf', 'rich.pdf']);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText('text.pdf');
    await expect(page.locator('p:not([role=status])', { hasText: 'This tool takes one file, so rich.pdf was not added.' })).toBeVisible();
  });

  test('a file that is not a PDF is refused by name', async ({ page }) => {
    await openPage(page);
    await pick(page, 'not-a-pdf.pdf');
    await expect(page.getByText('not-a-pdf.pdf is not a PDF, so it was not added.')).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await expect(mainButton(page)).toHaveCount(0);
  });
});

test.describe('turning a file grey', () => {
  test('a coloured file of 3 pages: "Reading the file", "Page N of 3", then writing, a bar that never goes back; the three notes; report-grayscale.pdf with its text kept and every pixel neutral', async ({ page }) => {
    test.setTimeout(120_000);
    const original = await colouredFile(3);
    await openPage(page);
    await pickReady(page, asFile('report.pdf', original));
    await recordProgress(page);
    const { download, bytes } = await convertAndDownload(page, () => expectNextSteps(page, ['Compress PDF', 'Merge PDF', 'Protect with a password']));
    expect(download.suggestedFilename()).toBe('report-grayscale.pdf');
    await expect(page.locator('astro-island section')).toContainText(`${formatSize(bytes.length)}, 3 pages`);
    for (const each of resultNotes) await expect(page.getByText(each)).toBeVisible();
    const lines = [...new Set((await recorded(page)).map((step) => step.line))].filter((line) => line !== 'Starting on 1 file');
    expect(lines).toEqual(expect.arrayContaining(['Page 3 of 3', 'Writing the grayscale file']));
    for (const line of lines) expect(line).toMatch(/^(Reading the file|Page [1-3] of 3|Writing the grayscale file)$/);
    const values = (await recorded(page)).map((step) => step.value);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    await expectPlain(bytes);
    expect(await pageTexts(bytes)).toEqual(await pageTexts(original));
    for (const drawn of await draw(bytes)) expect(allNeutral(drawn)).toBe(true);
    for (const drawn of await draw(original)) expect(allNeutral(drawn)).toBe(false);
    await noSidewaysScroll(page);
  });

  test('password.pdf: the field with its note and focus in it; a wrong password said; open-sesame opens it; the result has no password', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pick(page, 'password.pdf');
    const field = page.getByLabel('Password for password.pdf');
    await expect(field).toBeFocused({ timeout: 30000 });
    await expect(field).toHaveAccessibleDescription('The password stays in your browser. It is not sent anywhere.');
    await expect(mainButton(page)).toHaveCount(0);
    await field.fill('not-it');
    await page.keyboard.press('Enter');
    await expect(page.getByText('That password did not open the file. Check it and try again.')).toBeVisible({ timeout: 30000 });
    await expect(field).toBeFocused();
    await field.fill(open);
    await page.keyboard.press('Enter');
    await expect(mainButton(page)).toBeFocused({ timeout: 30000 });
    await expectNotInMarkup(page, open);
    const { download, bytes } = await convertAndDownload(page);
    expect(download.suggestedFilename()).toBe('password-grayscale.pdf');
    await expectPlain(bytes);
    expect(Buffer.from(bytes).toString('latin1')).not.toContain(open);
  });

  test('grey-only.pdf: nothing turned grey, with focus on the heading, its advice, no Download, no notes, and Start again emptying the page', async ({ page }) => {
    await openPage(page);
    await pickReady(page, 'grey-only.pdf');
    let downloads = 0;
    page.on('download', () => (downloads += 1));
    await mainButton(page).click();
    const heading = page.getByRole('heading', { name: noneHeading });
    await expect(heading).toBeFocused({ timeout: 30000 });
    await expect(heading).toHaveAccessibleDescription(noneAdvice);
    await expect(page.getByText(noneAdvice)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0);
    for (const each of resultNotes) await expect(page.getByText(each)).toHaveCount(0);
    expect(downloads).toBe(0);
    await startAgain(page).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await noSidewaysScroll(page);
  });
});

test.describe('Cancel and failures', () => {
  test('Cancel stops the job and lists the file again, with the main button ready and no password asked; the next job runs with it', async ({ page, context }) => {
    const engine = await routeEngine(context, fakeEngine('await new Promise(() => {});'), fakeEngine(givesWithPassword));
    await openPage(page);
    await pickReady(page, 'password.pdf', open);
    await mainButton(page).click();
    await cancel(page).click();
    await expect(mainButton(page)).toBeFocused();
    await expect(rows(page)).toContainText('password.pdf');
    await expect(passwordField(page)).toHaveCount(0);
    await expect(resultHeading(page)).toHaveCount(0);
    engine.next();
    await mainButton(page).click();
    await expect(resultHeading(page)).toBeFocused({ timeout: 30000 });
    await expect(page.locator('astro-island section')).toContainText('password-grayscale.pdf');
  });

  const cases: [string, string, string][] = [
    ['the browser runs out of memory', "throw new RangeError('Array buffer allocation failed');", 'Your browser ran out of memory. Try on a computer, or split the file first and convert the parts.'],
    ['the new file would be far too large', "const error = new Error('x'); error.name = 'OutputLimit'; throw error;", outputLimitSentence],
    ['page 14 has too much drawing on it', "const error = new Error('x'); error.name = 'PageTooLarge'; error.page = 14; throw error;", pageTooLarge],
  ];
  for (const [what, run, sentence] of cases) {
    test(`when ${what}, the page says so under "The file was not converted."; "Go back to your file" lists it, focus on the main button, and the job runs again without the password typed again`, async ({ page, context }) => {
      const engine = await routeEngine(context, fakeEngine(run), fakeEngine(givesWithPassword));
      await openPage(page);
      await pickReady(page, 'password.pdf', open);
      await mainButton(page).click();
      await expect(failedHeading(page)).toBeFocused({ timeout: 30000 });
      await expect(page.getByText(sentence)).toBeVisible();
      await noSidewaysScroll(page);
      engine.next();
      await goBack(page).click();
      await expect(rows(page)).toContainText('password.pdf');
      await expect(passwordField(page)).toHaveCount(0);
      await expect(mainButton(page)).toBeFocused();
      await mainButton(page).click();
      await expect(resultHeading(page)).toBeFocused({ timeout: 30000 });
    });
  }

  test('when the engine cannot be fetched, the page says so', async ({ page, context }) => {
    await context.route(engineFile, (route) => route.abort());
    await openPage(page);
    await pick(page, 'text.pdf');
    await expect(failedHeading(page)).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('The tool could not be loaded. Check your connection and try again.')).toBeVisible();
  });
});

test.describe('problems with the file', () => {
  for (const name of ['damaged-xref.pdf', 'damaged-cut.pdf']) {
    test(`${name} says it is damaged, shows no main button, and offers to choose another`, async ({ page }) => {
      await openPage(page);
      await pick(page, name);
      await expect(page.getByRole('heading', { name: `${name} is damaged and cannot be read.` })).toBeVisible({ timeout: 30000 });
      await expectRepairLink(page);
      await expect(mainButton(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'Choose another file' }).click();
      await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    });
  }

  test('a file over 100 MB shows the notice, and the main button is ready @desktop', async ({ page }) => {
    const large = join(tmpdir(), 'pdfkaro-e2e-large.pdf');
    if (!existsSync(large)) execFileSync(process.execPath, [join(here, '../fixtures/make-large.mjs'), large], { stdio: 'ignore' });
    await openPage(page);
    await picker(page).setInputFiles(large);
    await expect(page.getByRole('heading', { name: 'This file is more than 100 MB' })).toBeVisible({ timeout: 60000 });
    await expect(mainButton(page)).toBeVisible({ timeout: 60000 });
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('a file of 120,000 pages shows the notice, and the main button is ready @desktop', async ({ page }) => {
    test.setTimeout(240_000);
    const path = join(tmpdir(), 'pdfkaro-many-pages.pdf');
    if (!existsSync(path)) execFileSync(process.execPath, [join(here, '../fixtures/make-many-pages.mjs'), tmpdir()], { stdio: 'ignore' });
    await openPage(page);
    await picker(page).setInputFiles(path);
    await expect(page.getByRole('heading', { name: 'This file has more than 20,000 pages' })).toBeVisible({ timeout: 120000 });
    await expect(mainButton(page)).toBeFocused({ timeout: 120000 });
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });
});

test.describe('the words below the tool', () => {
  test('the title, heading, sentence, steps and questions are in the served page, before any script runs', async ({ request }) => {
    const html = await (await request.get('/grayscale-pdf')).text();
    expect(html).toContain('<title>Convert a PDF to grayscale in your browser - PDFkaro</title>');
    expect(html).toContain('content="Turn the colours in a PDF grey, keeping its text searchable and its links and forms working. The file stays on your device and is not uploaded."');
    for (const words of [
      'Convert a PDF to grayscale</h1>',
      'Turn the colours in a PDF grey and keep its text. Your file stays on your device.',
      'How to turn a PDF grey',
      'Press “Convert to grayscale and download”',
      'Is my file uploaded?',
      'Can I still search and copy the text?',
      'Will this make my file smaller?',
      'It stays about the same size, because the colours in the pages’ drawing and pictures stay stored underneath.',
      'Are the colours really gone?',
      'a print shop’s tools may list three or four extra inks',
      'What stays in colour?',
      'spot colours, Lab colours, JPEG 2000 pictures, colour emoji or other colour characters in fonts, and attached files',
      'A few rarer kinds, and parts of a page that could not be read safely, are also left as they are.',
      'Why did it stop on one page?',
      'The page shows an error naming that page.',
      'report-grayscale.pdf',
    ]) {
      expect(html).toContain(words);
    }
  });
});

// ---------------------------------------------------------------------------
// Nothing is uploaded.

/** This tool's own files that may load after a pick, by exact name, built from its engine's declared libraries (tool-files.ts). */
const filesAfterPick = () => toolFiles('grayscale-pdf').all;
const fetchedPaths = (seen: Seen[]) => [...new Set(seen.filter((request) => !request.url.startsWith('blob:')).map((request) => new URL(request.url).pathname))];

/** Every console message of the page and of each of its workers, as its text and its arguments, and every page error. */
function listen(page: Page) {
  const said: string[] = [];
  const errors: string[] = [];
  const take = (message: ConsoleMessage) => {
    said.push(message.text());
    for (const arg of message.args()) {
      void arg
        .jsonValue()
        .then((value) => said.push(JSON.stringify(value) ?? String(value)))
        .catch(() => said.push(String(arg)));
    }
  };
  page.on('console', take);
  page.on('worker', (worker) => worker.on('console', take));
  page.on('pageerror', (error) => errors.push(`${error.name}: ${error.message}`));
  return { said, errors };
}

async function expectNothingHeld(page: Page, context: BrowserContext, secrets: string[], said: string[]) {
  const held = await traces(page, context);
  expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
  const address = new URL(held.address);
  expect(address.search).toBe('');
  expect(address.hash).toBe('');
  for (const secret of secrets) {
    expect(held.title).not.toContain(secret);
    expect(decodeURIComponent(held.address)).not.toContain(secret);
    for (const line of said) expect(line).not.toContain(secret);
  }
}

/** Each secret as typed and URL-encoded. */
const withEncoded = (secrets: string[]) => [...new Set(secrets.flatMap((secret) => [secret, encodeURIComponent(secret)]))];

/**
 * A coloured file made here, protected with the marked password: red text SECRET-text, a link to
 * https://example.invalid/SECRET-uri, a named destination SECRET-dest, a bookmark SECRET-bookmark and a field filled
 * with SECRET-field.
 */
async function markedFile(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 400]);
  page.drawText('SECRET-text', { x: 40, y: 340, size: 18, font, color: rgb(0.9, 0.1, 0.1) });
  const field = doc.getForm().createTextField('name');
  field.addToPage(page, { x: 40, y: 200, width: 200, height: 20 });
  field.setText('SECRET-field');
  const context = doc.context;
  const link = context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 300, 200, 320], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('https://example.invalid/SECRET-uri') } }));
  const annots = page.node.lookup(PDFName.of('Annots'), PDFArray);
  annots.push(link);
  const destination = context.obj([page.ref, PDFName.of('Fit')]);
  doc.catalog.set(PDFName.of('Names'), context.obj({ Dests: context.obj({ Names: [PDFString.of('SECRET-dest'), destination] }) }));
  const outlines = context.nextRef();
  const item = context.register(context.obj({ Title: PDFString.of('SECRET-bookmark'), Parent: outlines, Dest: destination, C: [1, 0, 0] }));
  context.assign(outlines, context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
  doc.catalog.set(PDFName.of('Outlines'), outlines);
  const plain = await doc.save({ useObjectStreams: false });
  const tool = await qpdf();
  tool.write('/in.pdf', plain);
  const made = tool.call(['/in.pdf', '--encrypt', `--user-password=${marked}`, `--owner-password=${marked}`, '--bits=256', '--', '/out.pdf']);
  expect(made.code).toBe(0);
  return tool.read('/out.pdf');
}

test.describe('nothing is uploaded', () => {
  test('qz7report.pdf, coloured and protected with "Qz7 pw#%@ Kv4", with SECRET- strings in its text, a link, a destination, a bookmark and a field: only the listed files fetched, nothing named, both consoles silent on them', async ({ page, context, baseURL }) => {
    test.setTimeout(120_000);
    const file = await markedFile();
    const heard = listen(page);
    await openPage(page);
    const seen = watch(context, page);
    await pick(page, asFile('qz7report.pdf', file));
    await expect(passwordField(page)).toBeFocused({ timeout: 30000 });
    await passwordField(page).fill(marked);
    await page.keyboard.press('Enter');
    await waitUntilRead(page, 'qz7report.pdf');
    await expectNotInMarkup(page, marked);
    const { download, bytes } = await convertAndDownload(page);
    expect(download.suggestedFilename()).toBe('qz7report-grayscale.pdf');
    await expectPlain(bytes);
    for (const drawn of await draw(bytes)) expect(allNeutral(drawn)).toBe(true);

    const secrets = withEncoded(['qz7report.pdf', 'qz7report', marked, 'Qz7', 'pw#%@', 'Kv4', 'SECRET-text', 'SECRET-uri', 'https://example.invalid/SECRET-uri', 'SECRET-dest', 'SECRET-bookmark', 'SECRET-field']);
    await headersRead(seen);
    // The result's next steps, named, are plain addresses holding nothing of the file (add-next-steps).
    await expectNextStepAddresses(page, secrets, ['Compress PDF', 'Merge PDF', 'Protect with a password']);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const fetched = fetchedPaths(seen);
    // The engine was fetched with qpdf, fflate, the content reader (its own file since Repair PDF imports it too), the
    // shared zlib steps and the page reading.
    for (const name of [/\/grayscale-pdf-/, /\/content-/, /\/qpdf-/, /\/fflate-/, /\/zlib-/, /\/inspect-/, /\/plain-/, /\/pages-[A-Za-z0-9_-]{8}\.js$/, /\/decode-/]) expect(fetched.some((path) => name.test(path)), String(name)).toBe(true);
    // Nothing of pdf-lib, the drawing step, the picture reader or steps, the option values or another tool.
    for (const other of [/\/repair-pdf-/, /\/stamp-/, /\/option-values-/, /\/pdflib-/, /\/picture-/, /\/shrink-/, /\/crop-pdf-/, /\/resize-pdf-/, /\/protect-pdf-/, /\/compress-pdf-/, /\/compress-to-target-/, /\/merge-pdf-/, /\/sign-pdf-/, /\/flatten-pdf-/, /\/fill-pdf-form-/]) {
      expect(fetched.some((path) => other.test(path)), String(other)).toBe(false);
    }
    await expectNothingHeld(page, context, secrets, heard.said);
    expect(heard.errors).toEqual([]);
  });

  test('rich.pdf, tagged.pdf and form.pdf: no bookmark title, attachment name, document title, hidden text or field value leaves, and the address holds nothing', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const secrets = withEncoded([
      'Chapter one', 'Chapter two', 'note.txt', 'Bookmarks, a link and an attachment',
      'SECRET-ALT-TEXT', 'SECRET-ACTUAL-TEXT', 'SECRET-DEST-NAME', 'SECRET-THREAD-TITLE', 'SECRET-PAGE-TWO-TEXT', 'SECRET-TAGGED-VALUE', 'SECRET-TAGGED-FIELD', 'SECRET-LINK', 'SECRET-NOTE',
      'A tagged file', 'A fillable form', 'Sample text',
    ]);
    const heard = listen(page);
    await openPage(page);
    const seen = watch(context, page);
    for (const name of ['rich.pdf', 'tagged.pdf', 'form.pdf']) {
      await pickReady(page, name);
      await convertAndDownload(page);
      await startAgain(page).click();
    }
    await headersRead(seen);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    await expectNothingHeld(page, context, secrets, heard.said);
    expect(heard.errors).toEqual([]);
  });
});
});
