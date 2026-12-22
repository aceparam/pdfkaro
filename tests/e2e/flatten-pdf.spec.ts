// Flatten PDF in a real browser, at a phone width and a desktop width, with the real engine: choosing a file,
// flattening a form (checked with qpdf and PDF.js), a file with nothing to flatten, a form turned away, a file that
// needs a password, a damaged file, progress, Cancel and failures, the words below the tool, and the promise that
// nothing about a file leaves the device or reaches storage, the title, the address or either console.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { type BrowserContext, type ConsoleMessage, type Download, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { createQpdf } from '../../src/engines/qpdf';
import { formatSize } from '../../src/widget/format';
import { headersRead, traces, violations, watch, type Seen } from './no-upload';
import { toolFiles } from './tool-files';
import { drawingBombForm, fontPlaceCases, fontPlaceForm, predictorForm, sharedFontForm, sharedLongName } from '../unit/flatten-files';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => join(here, '../fixtures', name);
const open = 'open-sesame';
/** The marked password of the form protected in the no-upload test. */
const marked = 'Qz7 pw#%@ Kv4';
const outputLimitSentence = 'The new file would be far larger than expected, so it was not made. The file may be damaged. Try another copy of it.';
const noneHeading = 'There is nothing to flatten in this file.';
const noneAdvice = 'No new file was made. It has no form fields, and no comments with a drawing of their own. This tool does not flatten links, bookmarks or attached files.';
const awayAdvice =
  'It may have fields that cannot be drawn the way your PDF reader shows them yet. For example, fields with letters outside Western European ones, fields of several lines, centred text, or password fields. A page may also have too many comments, or the file may be too large to check. Open it in your PDF reader and print it to a new PDF instead.';
const resultNotes = [
  'Form fields and comments that have their own drawing are now part of the page, as they look when printed. The words written in those comments, other than what is drawn on the page, are not kept. Comments with no drawing of their own keep their words. Text under a drawn mark, such as a black box, and the hidden part of a long field value can still be found and copied. Redaction marks not yet applied are kept as marks, and nothing under them is removed.',
  "Links, attached files, bookmarks and the document's details are kept. In a file with accessibility tags, a screen reader may not read the drawn field values. A digital signature is removed; only its look is kept. The new file has no password and no restrictions, even if the file you chose had them.",
];

const picker = (page: Page) => page.locator('input[type=file]').first();
const mainButton = (page: Page) => page.getByRole('button', { name: 'Flatten and download' });
const rows = (page: Page) => page.locator('astro-island ol > li');
const status = (page: Page) => page.locator('[role=status]').first();
const passwordField = (page: Page) => page.getByLabel(/^Password for /);
const resultHeading = (page: Page) => page.getByRole('heading', { name: 'Your flattened file is ready' });
const failedHeading = (page: Page) => page.getByRole('heading', { name: 'The file was not flattened.' });
const anotherFile = (page: Page) => page.getByLabel('Choose another file');
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' });
const goBack = (page: Page) => page.getByRole('button', { name: 'Go back to your file', exact: true });
const startAgain = (page: Page) => page.getByRole('button', { name: 'Start again' });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function openPage(page: Page) {
  await page.goto('/flatten-pdf');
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
async function flattenAndDownload(page: Page, atResult?: () => Promise<void>): Promise<{ download: Download; bytes: Uint8Array }> {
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

/** Not encrypted, passing qpdf's check, with no form left. */
async function expectFlat(bytes: Uint8Array) {
  expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
  const { out } = await qpdfOn(bytes, ['--json=2', '--json-key=encrypt', '--json-key=acroform']);
  const json = JSON.parse(out) as { encrypt: { encrypted: boolean }; acroform: { hasacroform: boolean; fields: unknown[] } };
  expect(json.encrypt.encrypted).toBe(false);
  expect(json.acroform.hasacroform).toBe(false);
  expect(json.acroform.fields).toEqual([]);
}

/** Each page's text, read by PDF.js. */
async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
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

const engineFile = /\/_astro\/flatten-pdf-[A-Za-z0-9_-]{8}\.js$/;
/**
 * An engine in place of the real one: it reads password.pdf's way (needs a password, opened by open-sesame, wrong
 * otherwise; any other file is ready) and then does what `run` says, with `options` the job's options.
 */
const fakeEngine = (run: string) =>
  `export const loads = { read: ['qpdf'], job: ['qpdf'] }; export const inspect = async (file, password) => file.length !== ${readFileSync(fixture('password.pdf')).length} ? { kind: 'ready', pages: 3 } : password === undefined ? { kind: 'needs-password' } : password === '${open}' ? { kind: 'ready', pages: 3 } : { kind: 'wrong-password' };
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

// ---------------------------------------------------------------------------

// Every test of this held tool's page carries its tag (hold-phase-2-tools, design decision 9): @held while the tool is held
// back, so they run in the full test build's projects only, and move to the published build when it is released. Not
// re-indented, so every multi-line string keeps its bytes.
test.describe('Flatten PDF', heldTag('flatten-pdf'), () => {
test.describe('choosing a file', () => {
  test('one row with its first page, pages and size; "Getting ready" first; then focus on the main button and the status line said once', async ({ page }) => {
    await openPage(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Flatten a PDF' })).toBeVisible();
    await expect(page.getByText('Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited. Your file stays on your device.')).toBeVisible();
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
    await pick(page, 'form.pdf');
    await expect(rows(page)).toContainText('Getting ready');
    await recordStatus(page);
    release();
    await waitUntilRead(page, 'form.pdf');
    const size = formatSize(readFileSync(fixture('form.pdf')).length);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText(`1 page, ${size}`);
    await expect(rows(page).locator('img')).toHaveCount(1, { timeout: 20000 });
    await expect(page.locator('astro-island fieldset, astro-island input[type=radio], astro-island input[type=text]')).toHaveCount(0);
    await expect(status(page)).toHaveText(`form.pdf, 1 page, ${size}.`);
    expect((await saidInStatus(page)).filter((said) => said === `form.pdf, 1 page, ${size}.`)).toHaveLength(1);
    await expect(mainButton(page)).toBeFocused();
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await noSidewaysScroll(page);
  });

  test('keyboard only: Tab goes from "Choose another file" to the main button, Enter starts the job, and focus reaches the result, then Download', async ({ page }) => {
    await openPage(page);
    await pickReady(page, 'form.pdf');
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
    await drop(page, ['form.pdf', 'rich.pdf']);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText('form.pdf');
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

test.describe('flattening', () => {
  test('form.pdf: form-flattened.pdf with the notes, no form left, and the value still searchable', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pickReady(page, 'form.pdf');
    const { download, bytes } = await flattenAndDownload(page, () => expectNextSteps(page, ['Compress PDF', 'Merge PDF', 'Protect with a password']));
    expect(download.suggestedFilename()).toBe('form-flattened.pdf');
    await expect(page.locator('astro-island section')).toContainText(`${formatSize(bytes.length)}, 1 page`);
    for (const each of resultNotes) await expect(page.getByText(each)).toBeVisible();
    await expectFlat(bytes);
    expect((await pageTexts(bytes))[0]).toContain('Sample text');
    await noSidewaysScroll(page);
  });

  test('password.pdf: the field with its note and focus in it; a wrong password said; open-sesame opens it; nothing to flatten', async ({ page }) => {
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
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: noneHeading })).toBeFocused({ timeout: 30000 });
  });

  test('text.pdf: nothing to flatten, with focus on the heading, its advice, no Download, no notes, and Start again emptying the page', async ({ page }) => {
    await openPage(page);
    await pickReady(page, 'text.pdf');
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
    engine.next();
    await mainButton(page).click();
    await expect(resultHeading(page)).toBeFocused({ timeout: 30000 });
    await expect(page.locator('astro-island section')).toContainText('password-flattened.pdf');
  });

  const cases: [string, string, string][] = [
    ['the browser runs out of memory', "throw new RangeError('Array buffer allocation failed');", 'Your browser ran out of memory. Try on a computer.'],
    ['the new file would be far too large', "const error = new Error('x'); error.name = 'OutputLimit'; throw error;", outputLimitSentence],
  ];
  for (const [what, run, sentence] of cases) {
    test(`when ${what}, the page says so under "The file was not flattened."; "Go back to your file" lists it and the job runs again without the password typed again`, async ({ page, context }) => {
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
});

test.describe('problems with the file', () => {
  test('damaged-xref.pdf says it is damaged, shows no main button, links to Repair PDF and offers to choose another', async ({ page }) => {
    await openPage(page);
    await pick(page, 'damaged-xref.pdf');
    await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
    await expectRepairLink(page);
    await expect(mainButton(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
  });

  test('flatten-cannot-draw.pdf is turned away with its own heading and advice, read in the status region, with no main button', async ({ page }) => {
    await openPage(page);
    await pick(page, 'flatten-cannot-draw.pdf');
    const heading = 'flatten-cannot-draw.pdf cannot be flattened by this tool.';
    await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 30000 });
    await expect(page.locator('p:not([role=status])', { hasText: awayAdvice })).toBeVisible();
    // The row says the tool's own words, not the shared "Saved in a way this tool cannot read".
    await expect(page.locator('astro-island')).toContainText('Cannot be flattened by this tool');
    await expect(page.locator('astro-island')).not.toContainText('Saved in a way this tool cannot read');
    await expect(mainButton(page)).toHaveCount(0);
    await expect(page.locator('[role=status]', { hasText: heading })).toContainText(awayAdvice);
    await noSidewaysScroll(page);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
  });
});

test.describe('a file too large to check', () => {
  test('compress-json-bomb.pdf is turned away by the shared reading as too many parts, which claims nothing about fields or comments', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pick(page, 'compress-json-bomb.pdf');
    // Its listing passes the cap, so every tool's reading turns it away first (fix-page-tree-counts).
    await expect(page.getByRole('heading', { name: 'compress-json-bomb.pdf has too many parts inside for this tool to check.' })).toBeVisible({ timeout: 90000 });
    await expect(page.locator('astro-island')).toContainText('Too many parts to check');
    await expect(page.locator('p:not([role=status])', { hasText: 'Open it in a PDF reader, print it to a new PDF, and choose the new file.' })).toBeVisible();
    await expect(mainButton(page)).toHaveCount(0);
  });
});

test.describe('full field names past the bound (fix-flatten-full-names)', () => {
  test('a 512 KB name shared by 2,000 kids that are not widgets is turned away as too large to check, with no main button', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    const name = 'long-names.pdf';
    await pick(page, asFile(name, sharedLongName(512 * 1024, 2000, 'drawn-widget')));
    const heading = `${name} cannot be flattened by this tool.`;
    await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 60000 });
    await expect(page.locator('astro-island')).toContainText('Cannot be flattened by this tool');
    await expect(page.locator('p:not([role=status])', { hasText: awayAdvice })).toBeVisible();
    await expect(page.locator('[role=status]', { hasText: heading })).toContainText(awayAdvice);
    await expect(mainButton(page)).toHaveCount(0);
    await noSidewaysScroll(page);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
  });
});

test.describe('where qpdf finds a field\'s font, the resources it copies (fix-flatten-font-lookup) and the drawings it measures (fix-field-drawing-reads)', () => {
  const cases: [string, string, () => Uint8Array][] = [
    ['a field whose own drawing names its font as Symbol', 'drawing-symbol.pdf', () => fontPlaceForm(fontPlaceCases.B)],
    ['1,000 fields whose drawings share one 30,000-entry font list', 'shared-fonts.pdf', () => sharedFontForm(1000, 30_000)],
    // fix-field-drawing-reads: drawings measured by the tool's own decoder, never unpacked by qpdf.
    ['a field drawing that unpacks to 1 GiB, asked to be drawn', 'drawing-bomb.pdf', () => drawingBombForm(1024 * 1024 * 1024, { need: true, value: true })],
  ];
  for (const [what, name, make] of cases) {
    test(`${what} is turned away with the tool's words, its advice and "Choose another file", with no main button`, async ({ page }) => {
      test.setTimeout(120_000);
      await openPage(page);
      await pick(page, asFile(name, make()));
      const heading = `${name} cannot be flattened by this tool.`;
      await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 60000 });
      await expect(page.locator('astro-island')).toContainText('Cannot be flattened by this tool');
      await expect(page.locator('p:not([role=status])', { hasText: awayAdvice })).toBeVisible();
      await expect(page.locator('[role=status]', { hasText: heading })).toContainText(awayAdvice);
      await expect(mainButton(page)).toHaveCount(0);
      await noSidewaysScroll(page);
      await page.getByRole('button', { name: 'Choose another file' }).click();
      await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    });
  }

  // fix-filter-chains: a predictor row past 4 MiB is found from the dictionaries alone at reading, before Flatten's own
  // plan, so the file gets the shared too-many-parts words rather than Flatten's.
  test('a field drawing whose predictor asks for rows of 500,000,000 columns is turned away at reading as too many parts, with "Choose another file" and no main button', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pick(page, asFile('huge-rows.pdf', predictorForm('huge', { need: true, value: true })));
    await expect(page.getByRole('heading', { name: 'huge-rows.pdf has too many parts inside for this tool to check.' })).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('heading', { name: 'huge-rows.pdf cannot be flattened by this tool.' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Go to Repair PDF' })).toHaveCount(0);
    await expect(mainButton(page)).toHaveCount(0);
    await noSidewaysScroll(page);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
  });
});

test.describe('the words below the tool', () => {
  test('the title, heading, sentence, steps and questions are in the served page, before any script runs', async ({ request }) => {
    const html = await (await request.get('/flatten-pdf')).text();
    expect(html).toContain('<title>Flatten a PDF in your browser - PDFkaro</title>');
    expect(html).toContain('content="Make form fields and comments part of the page, so they can no longer be filled in or edited. The file stays on your device and is not uploaded."');
    for (const words of [
      'Flatten a PDF</h1>',
      'How to flatten a PDF',
      'Press “Flatten and download”',
      'Is my file uploaded?',
      'What does flattening do?',
      'Marks set to print but not to show on screen become visible on screen too',
      'What is left as it is?',
      'stay as comments with their words and author',
      'What happens to the words in comments?',
      'Does it hide what is under a black box?',
      'Text under a drawn black box or highlight can still be found and copied',
      'Why can my form not be flattened?',
      'Will it still work with a screen reader?',
      'Is a signed form still signed?',
      'A digital signature is removed; only its look is kept.',
    ]) {
      expect(html).toContain(words);
    }
  });
});

// ---------------------------------------------------------------------------
// Nothing is uploaded.

/** This tool's own files that may load after a pick, by exact name, built from its engine's declared libraries (tool-files.ts). */
const filesAfterPick = () => toolFiles('flatten-pdf').all;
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
 * A form made here, protected with the marked password: a field SECRET-field-name filled with SECRET-field-value, a
 * drawn note SECRET-drawn-note with a reply SECRET-reply-words, a link to https://example.invalid/SECRET-uri and a
 * bookmark SECRET-bookmark.
 */
async function markedForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 400]);
  page.drawText('A marked form', { x: 40, y: 360, size: 14, font });
  const field = doc.getForm().createTextField('SECRET-field-name');
  field.addToPage(page, { x: 40, y: 200, width: 200, height: 20 });
  field.setText('SECRET-field-value');
  const context = doc.context;
  const drawing = context.register(context.stream('1 1 0 rg 0 0 20 20 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 20], Resources: {} }));
  const note = context.register(context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [40, 300, 60, 320], F: 4, AP: { N: drawing }, Contents: PDFString.of('SECRET-drawn-note') }));
  const reply = context.register(context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [70, 300, 90, 320], F: 4, IRT: note, RT: 'R', Contents: PDFString.of('SECRET-reply-words') }));
  const link = context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 250, 200, 270], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('https://example.invalid/SECRET-uri') } }));
  const annots = page.node.lookup(PDFName.of('Annots'), PDFArray);
  annots.push(note);
  annots.push(reply);
  annots.push(link);
  const outlines = context.nextRef();
  const item = context.register(context.obj({ Title: PDFString.of('SECRET-bookmark'), Parent: outlines, Dest: [page.ref, PDFName.of('Fit')] }));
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
  test('qz7form.pdf protected with "Qz7 pw#%@ Kv4", qz7away.pdf turned away and qz7plain.pdf with nothing to flatten: only the listed files fetched, nothing named, both consoles silent on them', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const file = await markedForm();
    const heard = listen(page);
    const secrets = withEncoded([
      'qz7form.pdf', 'qz7form', 'qz7away.pdf', 'qz7away', 'qz7plain.pdf', 'qz7plain', marked, 'Qz7', 'pw#%@', 'Kv4',
      'SECRET-field-name', 'SECRET-field-value', 'SECRET-drawn-note', 'SECRET-reply-words', 'SECRET-uri', 'https://example.invalid/SECRET-uri', 'SECRET-bookmark',
      'SECRET-नाम', 'SECRET-नमस्ते दुनिया', 'SECRET-పేరు', 'SECRET-నమస్కారం', 'SECRET-اسم', 'SECRET-مرحبا بالعالم', 'SECRET-名字', 'SECRET-你好世界', 'नमस्ते', '你好世界',
    ]);
    await openPage(page);
    const seen = watch(context, page);
    await pick(page, asFile('qz7form.pdf', file));
    await expect(passwordField(page)).toBeFocused({ timeout: 30000 });
    await passwordField(page).fill(marked);
    await page.keyboard.press('Enter');
    await waitUntilRead(page, 'qz7form.pdf');
    await expectNotInMarkup(page, marked);
    const { download, bytes } = await flattenAndDownload(page);
    expect(download.suggestedFilename()).toBe('qz7form-flattened.pdf');
    // At the result, the next steps, named, are plain addresses holding nothing of the file (add-next-steps).
    await expectNextStepAddresses(page, secrets, ['Compress PDF', 'Merge PDF', 'Protect with a password']);
    await expectFlat(bytes);
    await startAgain(page).click();

    await pick(page, asFile('qz7away.pdf', new Uint8Array(readFileSync(fixture('flatten-cannot-draw.pdf')))));
    await expect(page.getByRole('heading', { name: 'qz7away.pdf cannot be flattened by this tool.' })).toBeVisible({ timeout: 30000 });
    await page.getByRole('button', { name: 'Choose another file' }).click();

    await pickReady(page, asFile('qz7plain.pdf', new Uint8Array(readFileSync(fixture('text.pdf')))));
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: noneHeading })).toBeFocused({ timeout: 30000 });

    await headersRead(seen);
    // A job that gave no new file shows no next steps (add-next-steps).
    await expectNextStepAddresses(page, secrets, []);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const fetched = fetchedPaths(seen);
    for (const name of [/\/flatten-pdf-/, /\/qpdf-/, /\/inspect-/, /\/plain-/, /\/pages-[A-Za-z0-9_-]{8}\.js$/, /\/option-values-/, /\/fflate-/, /\/zlib-/, /\/decode-/]) expect(fetched.some((path) => name.test(path)), String(name)).toBe(true);
    for (const other of [/\/repair-pdf-/, /\/fill-pdf-form-/, /\/grayscale-pdf-/, /\/content-/, /\/stamp-/, /\/pdflib-/, /\/picture-/, /\/shrink-/, /\/crop-pdf-/, /\/resize-pdf-/, /\/protect-pdf-/, /\/compress-pdf-/, /\/merge-pdf-/, /\/sign-pdf-/]) {
      expect(fetched.some((path) => other.test(path)), String(other)).toBe(false);
    }
    await expectNothingHeld(page, context, secrets, heard.said);
    expect(heard.errors).toEqual([]);
  });

  test('tagged.pdf and flatten-kinds.pdf: no hidden text, field name, comment or signature data leaves, and the address holds nothing', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const secrets = withEncoded([
      'SECRET-ALT-TEXT', 'SECRET-ACTUAL-TEXT', 'SECRET-DEST-NAME', 'SECRET-THREAD-TITLE', 'SECRET-PAGE-TWO-TEXT', 'SECRET-TAGGED-VALUE', 'SECRET-TAGGED-FIELD', 'SECRET-LINK', 'SECRET-NOTE', 'A tagged file',
      'SECRET-HIGHLIGHT-COMMENT', 'SECRET-AUTHOR', 'SECRET-DRAWN-NOTE', 'SECRET-FIELD-NAME', 'SECRET-SIGNER', 'SECRET-REASON', 'SECRET-CERTIFICATE-BYTES', 'SECRET-ATTACHED', 'SECRET-UNDER', 'SECRET-LONG-TAIL', 'Kept reply words', 'A file to flatten',
    ]);
    const heard = listen(page);
    await openPage(page);
    const seen = watch(context, page);
    for (const name of ['tagged.pdf', 'flatten-kinds.pdf']) {
      await pickReady(page, name);
      await flattenAndDownload(page);
      await startAgain(page).click();
    }
    await headersRead(seen);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    await expectNothingHeld(page, context, secrets, heard.said);
    expect(heard.errors).toEqual([]);
  });
});
});
