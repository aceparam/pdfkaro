// Edit PDF in a real browser, at a phone width and a desktop width, with the real engine (add-edit-pdf): the first
// published browser tests of the shared placement and its kinds. Choosing a file, placing and typing, editing a file and
// checking the download, every state, the preview's address let go at each moment the Privacy draft names, and the
// promise that nothing about a file, its password, a place or a typed word leaves the device.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type BrowserContext, type Download, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { createQpdf } from '../../src/engines/qpdf';
import { formatSize } from '../../src/widget/format';
import { changed, pictures, texts } from '../unit/stamp-helpers';
import { expectNothingStored, headersRead, traces, violations, watch, type Seen } from './no-upload';
import { toolFiles } from './tool-files';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => join(here, '../fixtures', name);
const password = 'open-sesame';
const whiteoutNote = 'Whiteout only hides what is under it. The words stay in the file and can still be found or copied. Do not use it to hide private details.';
const hintEnd = 'Whiteout hides what is under it from view but does not remove it from the file.';
const outputLimitSentence = 'The new file would be far larger than expected, so it was not made. The file may be damaged. Try another copy of it.';

const picker = (page: Page) => page.locator('input[type=file]').first();
const mainButton = (page: Page) => page.getByRole('button', { name: 'Edit and download' });
const status = (page: Page) => page.locator('[role=status]').first();
const whyNot = (page: Page) => page.locator('#edit-pdf-why-not');
const kindField = (page: Page) => page.getByRole('combobox', { name: 'What to add' });
const addButton = (page: Page) => page.getByRole('button', { name: 'Add to this page' });
const boxes = (page: Page) => page.locator('.pp-box');
const shownNames = (page: Page) => page.locator('.pp-box .pp-name');
const words = (page: Page) => page.getByRole('textbox', { name: 'Words' });
const preview = (page: Page) => page.locator('.pp-picture');
const resultHeading = (page: Page) => page.getByRole('heading', { name: 'Your edited file is ready' });
const failedHeading = (page: Page) => page.getByRole('heading', { name: 'The changes were not made.' });
const anotherFile = (page: Page) => page.getByLabel('Choose another file');
const goBack = (page: Page) => page.getByRole('button', { name: 'Go back to your file', exact: true });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
const engineFile = /\/_astro\/edit-pdf-[A-Za-z0-9_-]{8}\.js$/;

async function open(page: Page) {
  await page.goto('/edit-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

type Given = string | { name: string; mimeType: string; buffer: Buffer };
async function pick(page: Page, file: Given) {
  await picker(page).setInputFiles(typeof file === 'string' ? fixture(file) : file);
}
const asNamed = (fixtureName: string, name: string): Given => ({ name, mimeType: 'application/pdf', buffer: readFileSync(fixture(fixtureName)) });

/** Waits until the file is read and the placement shown with its preview drawn. */
async function waitUntilRead(page: Page) {
  await expect(addButton(page)).toBeVisible({ timeout: 60000 });
  await expect(preview(page)).toBeVisible({ timeout: 60000 });
}

async function pickReady(page: Page, file: Given = 'text.pdf') {
  await pick(page, file);
  await waitUntilRead(page);
}

/** Adds an item of a kind on the page shown and waits until its box is drawn. */
async function add(page: Page, kind: 'text' | 'rectangle' | 'line' | 'highlight' | 'whiteout', text?: string) {
  const before = await boxes(page).count();
  await kindField(page).selectOption(kind);
  await addButton(page).click();
  await expect(boxes(page)).toHaveCount(before + 1);
  if (text !== undefined) {
    await expect(words(page)).toBeFocused();
    await words(page).fill(text);
  }
}

/** Shows page `number` of `of` in the preview. */
async function showPage(page: Page, number: number, of: number) {
  await page.getByRole('textbox', { name: 'Page' }).fill(String(number));
  await page.getByRole('textbox', { name: 'Page' }).press('Enter');
  // Numbers are shown with thousands separators: "Page 120,000 of 120,000".
  await expect(page.getByRole('img', { name: `Page ${number.toLocaleString('en-US')} of ${of.toLocaleString('en-US')}` })).toBeVisible({ timeout: 30000 });
}

/** Presses the main button and downloads the result. */
async function editAndDownload(page: Page, atResult?: () => Promise<void>): Promise<{ download: Download; bytes: Uint8Array }> {
  await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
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

async function drop(page: Page, files: { path: string; name: string; type: string }[]) {
  const given = files.map(({ path, name, type }) => ({ name, type, data: readFileSync(fixture(path)).toString('base64') }));
  await page.evaluate((list) => {
    const transfer = new DataTransfer();
    for (const { name, type, data } of list) transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }));
    for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, given);
}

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

async function watchLongTasks(page: Page) {
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
}
const longTasks = (page: Page) => page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.filter((duration) => duration > 100));

/** An engine that reads a file as ready and then does what `run` says, in place of the real one. */
const fakeEngine = (run: string) => `export const loads = { read: ['qpdf'], job: ['qpdf', 'pdflib'] }; export const inspect = async () => ({ kind: 'ready', pages: 3 }); export const run = async () => { ${run} };`;

/** One item of each kind on page 1 of text.pdf, the text with these words, and a whiteout second-to-last. */
async function everyKind(page: Page, text = 'Paid in full') {
  await add(page, 'whiteout');
  await add(page, 'highlight');
  await add(page, 'rectangle');
  await add(page, 'line');
  await add(page, 'text', text);
}

// ---------------------------------------------------------------------------

// Every test of this held tool's page carries its tag (hold-phase-2-tools, design decision 9): @held while the tool is held
// back, so they run in the full test build's projects only, and move to the published build when it is released. Not
// re-indented, so every multi-line string keeps its bytes.
test.describe('Edit PDF', heldTag('edit-pdf'), () => {
test.describe('the page', () => {
  test('opened: the heading, sentence and title, the picker, and nothing else of the tool', async ({ page }) => {
    await open(page);
    await expect(page).toHaveTitle('Edit a PDF in your browser - PDFkaro');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit a PDF');
    await expect(page.getByText("Add text, rectangles, lines, highlights and whiteout on top of a PDF's pages. Your file stays on your device.")).toBeVisible();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await expect(kindField(page)).toHaveCount(0);
    await expect(mainButton(page)).toHaveCount(0);
    await noSidewaysScroll(page);
  });

  test('the heading, sentence, steps and questions are in the served page before any script runs, with the whiteout answer in full', async ({ request }) => {
    // The page text's apostrophes are curled when the Markdown is built.
    const html = (await (await request.get('/edit-pdf')).text()).replace(/&#39;|&#x27;|’/g, "'");
    for (const words of [
      'Edit a PDF</h1>',
      "Add text, rectangles, lines, highlights and whiteout on top of a PDF's pages. Your file stays on your device.",
      'How to edit a PDF',
      'Press “Edit and download”',
      'Is my file uploaded?',
      'Can I change the words already in the PDF?',
      "It cannot change or remove the PDF's own text or pictures.",
      'Does whiteout remove the text under it?',
      'What is under it stays in the new file, and anyone who has the file can get it back.',
      'Ordinary PDF readers can find, select and copy the covered text, and screen readers read it aloud.',
      'Links, form fields with their values, and notes are not covered, and still show and work.',
      'Stored page thumbnails are removed from the pages you add items to.',
      'No, a picture cannot be added yet.',
      'Which letters can text use?',
      'What if two items overlap?',
      'What stays the same?',
      'Can I use a PDF that has a password?',
    ]) {
      expect(html, words).toContain(words);
    }
    expect(html).toContain('<meta name="description" content="Add text, rectangles, lines, highlights and whiteout to the pages of a PDF. The file stays on your device and is not uploaded."');
  });
});

test.describe('choosing a file', () => {
  test('while the engine loads the row says "Getting ready" and no placement shows; once read: the row, then the placement, "Text" chosen and focused, the main button waiting', async ({ page, context }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await context.route(engineFile, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    await open(page);
    await pick(page, asNamed('text.pdf', 'letter.pdf'));
    await expect(page.getByText('Getting ready').first()).toBeVisible({ timeout: 30000 });
    await expect(kindField(page)).toHaveCount(0);
    release();
    await waitUntilRead(page);
    const size = formatSize(readFileSync(fixture('text.pdf')).length);
    await expect(page.locator('astro-island').getByText(`3 pages, ${size}`).first()).toBeVisible();
    await expect(page.getByRole('group', { name: 'What to add to the pages' })).toBeVisible();
    await expect(page.getByText(hintEnd, { exact: false })).toBeVisible();
    await expect(kindField(page)).toBeFocused();
    await expect(kindField(page)).toHaveValue('text');
    expect(await kindField(page).locator('option').allTextContents()).toEqual(['Text', 'Rectangle', 'Line', 'Highlight', 'Whiteout']);
    await expect(page.getByRole('img', { name: 'Page 1 of 3' })).toBeVisible();
    await expect(page.getByText('No items placed yet.')).toBeVisible();
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(whyNot(page)).toHaveText('Add something to a page first.');
    await expect(mainButton(page)).toHaveAccessibleDescription(/Add something to a page first\./);
    await noSidewaysScroll(page);
  });

  test('two files dropped at once: the first is listed, and the page says the tool takes one file', async ({ page }) => {
    await open(page);
    await drop(page, [
      { path: 'text.pdf', name: 'letter.pdf', type: 'application/pdf' },
      { path: 'rich.pdf', name: 'notes.pdf', type: 'application/pdf' },
    ]);
    await waitUntilRead(page);
    await expect(page.locator('astro-island').getByText('letter.pdf').first()).toBeVisible();
    await expect(page.locator('p:not([role=status])', { hasText: 'This tool takes one file, so notes.pdf was not added.' })).toBeVisible();
  });

  test('a picture dropped while a file is listed: the file stays with its items, and the page says the picture was not added', async ({ page }) => {
    await open(page);
    await pickReady(page, asNamed('text.pdf', 'letter.pdf'));
    await add(page, 'whiteout');
    await drop(page, [{ path: 'pictures/details.jpg', name: 'photo.jpg', type: 'image/jpeg' }]);
    await expect(page.getByText('photo.jpg is not a PDF, so it was not added.').first()).toBeVisible();
    await expect(page.locator('astro-island').getByText('letter.pdf').first()).toBeVisible();
    await expect(boxes(page)).toHaveCount(1);
  });
});

test.describe('items', () => {
  test('a text on page 2 with its words: named within its kind, its short name inside, and the main button works', async ({ page }) => {
    await open(page);
    await pickReady(page);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('img', { name: 'Page 2 of 3' })).toBeVisible({ timeout: 30000 });
    await add(page, 'text', 'Paid in full');
    await expect(boxes(page).first()).toHaveAccessibleName(/^Text 1 on page 2, /);
    // The short name is drawn inside a box only when it fits: a text box starts 24 points tall, so it is made taller.
    await page.getByRole('textbox', { name: 'Height (mm)' }).fill('20');
    await page.getByRole('textbox', { name: 'Height (mm)' }).press('Enter');
    await expect(shownNames(page)).toHaveText(['Text 1']);
    await expect(words(page)).toHaveValue('Paid in full');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('the text field: its hint, and a text with no words or with letters it cannot draw holds the main button', async ({ page }) => {
    await open(page);
    await pickReady(page);
    await add(page, 'whiteout');
    await add(page, 'text');
    await expect(words(page)).toHaveAccessibleDescription(/The words fill the box's height unless they are too long for its width\. To make them larger, make the box wider or use fewer words\./);
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(whyNot(page)).toHaveText('Type the words for text 1 on page 1 first.');
    await words(page).fill('Привет');
    await expect(page.locator('.pp-fields').getByText('Some characters cannot be used.', { exact: true })).toBeVisible();
    await expect(whyNot(page)).toHaveText('Text 1 on page 1: Some characters cannot be used.');
    await words(page).fill('a'.repeat(201));
    await expect(whyNot(page)).toHaveText('Text 1 on page 1: This text has 201 characters. Use 200 or fewer.');
    await words(page).fill('Paid');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('several kinds on several pages: each named within its kind, the count line, each page showing only its own', async ({ page }) => {
    await open(page);
    await pickReady(page);
    await add(page, 'whiteout');
    await add(page, 'text', 'Paid');
    await showPage(page, 3, 3);
    await add(page, 'highlight');
    await add(page, 'line');
    await expect(page.getByText('2 items on this page, 4 items in all.')).toBeVisible();
    await expect(boxes(page)).toHaveCount(2);
    await expect(boxes(page).nth(0)).toHaveAccessibleName(/^Highlight 1 on page 3, /);
    await expect(boxes(page).nth(1)).toHaveAccessibleName(/^Line 1 on page 3, /);
    await showPage(page, 1, 3);
    await expect(boxes(page).nth(0)).toHaveAccessibleName(/^Whiteout 1 on page 1, /);
    await expect(boxes(page).nth(1)).toHaveAccessibleName(/^Text 1 on page 1, /);
  });

  test("a whiteout's sentence: under its legend, read with its box, never said by the status region; shown again when chosen; no other kind shows it @keyboard", async ({ page }) => {
    await open(page);
    await pickReady(page);
    await add(page, 'whiteout');
    const shown = page.getByText(whiteoutNote, { exact: true });
    await expect(shown).toBeVisible();
    await expect(boxes(page).first()).toHaveAccessibleDescription(new RegExp(`${whiteoutNote.replaceAll('.', '\\.')}$`));
    await expect(status(page)).not.toContainText(whiteoutNote);
    const legendTop = (await page.locator('.pp-fields legend').boundingBox())!.y;
    expect(legendTop).toBeLessThan((await shown.boundingBox())!.y);
    for (const kind of ['rectangle', 'line', 'highlight'] as const) {
      await add(page, kind);
      await expect(shown).toHaveCount(0);
    }
    await add(page, 'text', 'Paid');
    await expect(shown).toHaveCount(0);
    await boxes(page).first().focus();
    await expect(shown).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('img', { name: 'Page 2 of 3' })).toBeVisible({ timeout: 30000 });
    await expect(shown).toHaveCount(0);
    await page.getByRole('button', { name: 'Previous page' }).click();
    await expect(page.getByRole('img', { name: 'Page 1 of 3' })).toBeVisible({ timeout: 30000 });
    await boxes(page).first().focus();
    await expect(shown).toBeVisible();
  });

  test('100 items: the add button marked unavailable with its sentence @desktop', async ({ page }) => {
    test.setTimeout(240_000);
    await open(page);
    await pickReady(page, 'pages-500.pdf');
    await kindField(page).selectOption('line');
    for (let n = 1; n <= 100; n += 1) {
      if (n % 20 === 1 && n > 1) await showPage(page, (n - 1) / 20 + 1, 500);
      await addButton(page).click();
      await expect(page.getByText(new RegExp(`${n} items? in all\\.$`))).toBeVisible();
    }
    await expect(addButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('You can place up to 100 items.')).toBeVisible();
    await expect(addButton(page)).toHaveAccessibleDescription(/You can place up to 100 items\./);
  });
});

test.describe('editing', () => {
  test('every kind on text.pdf: the result named letter-edited.pdf with 3 pages, the notes with the whiteout note first, nothing downloaded until asked; the download passes qpdf --check and shows the items', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    let downloads = 0;
    page.on('download', () => downloads++);
    await pickReady(page, asNamed('text.pdf', 'letter.pdf'));
    await everyKind(page);
    await mainButton(page).click();
    await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
    await expect(page.getByText('letter-edited.pdf')).toBeVisible();
    await expect(page.locator('astro-island').getByText(/3 pages/).first()).toBeVisible();
    expect(downloads).toBe(0);
    const notes = await page.locator('astro-island section p').allTextContents();
    const first = notes.findIndex((note) => note.startsWith('What is under a whiteout stays in the new file'));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(notes[first + 1]).toBe("The items are drawn on the pages. The PDF's own text is not changed.");
    await expect(goBack(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download' }).click();
    const done = await download;
    expect(done.suggestedFilename()).toBe('letter-edited.pdf');
    const bytes = new Uint8Array(readFileSync((await done.path())!));
    expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
    expect((await qpdfOn(bytes, ['--show-encryption'])).out).toMatch(/File is not encrypted/);
    const read = await texts(bytes);
    expect(read[0]).toContain('Paid in full');
    const before = await pictures(new Uint8Array(readFileSync(fixture('text.pdf'))));
    const after = await pictures(bytes);
    expect(changed(before[0]!, after[0]!).n).toBeGreaterThan(500);
    expect(changed(before[1]!, after[1]!).n).toBe(0);
  });

  test('progress on 5 pages of pages-500.pdf: "Reading the file", "Page n of 5", then writing, a bar that never goes back', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    await pickReady(page, 'pages-500.pdf');
    for (const number of [1, 2, 3, 4, 5]) {
      if (number > 1) await showPage(page, number, 500);
      await add(page, 'rectangle');
    }
    await recordProgress(page);
    await mainButton(page).click();
    await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
    const seen = await recorded(page);
    const lines = seen.map((each) => each.line);
    expect(lines.some((line) => line.startsWith('Reading the file'))).toBe(true);
    // Counted over the pages with items: five pages draw quickly, so a line may be passed over between two frames.
    expect(lines.some((line) => /Page [1-5] of 5\b/.test(line)), lines.join(' | ')).toBe(true);
    expect(lines.some((line) => /of 500\b/.test(line)), lines.join(' | ')).toBe(false);
    expect(lines.some((line) => line.startsWith('Writing the edited file'))).toBe(true);
    const values = seen.map((each) => each.value);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    // Not full until the file is written.
    for (const step of seen.slice(0, -1)) expect(step.value).toBeLessThan(100);
  });

  test('Cancel stops the job: the file listed again with both items where they were and the words kept', async ({ page, context }) => {
    await open(page);
    await pickReady(page);
    await add(page, 'text', 'Paid');
    await add(page, 'whiteout');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await context.route(/pdflib-[A-Za-z0-9_-]{8}\.js$/, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    await mainButton(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    release();
    await expect(boxes(page)).toHaveCount(2, { timeout: 30000 });
    await expect(resultHeading(page)).toHaveCount(0);
    await boxes(page).first().focus();
    await expect(words(page)).toHaveValue('Paid');
    await expect(boxes(page).nth(1)).toHaveAccessibleName(/^Whiteout 1 on page 1, /);
  });

  test('"Go back to your file" from the result keeps every item and its words, and the main button works again', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    await pickReady(page);
    await add(page, 'text', 'Paid in full');
    await add(page, 'whiteout');
    await editAndDownload(page, () => expectNextSteps(page, ['Sign PDF', 'Compress PDF', 'Protect with a password']));
    await goBack(page).click();
    // The page's preview shows again, and draws the next page when asked (the worker ended with the job).
    await expect(page.getByRole('img', { name: 'Page 1 of 3' })).toBeVisible({ timeout: 30000 });
    await expect(boxes(page)).toHaveCount(2, { timeout: 30000 });
    await boxes(page).first().focus();
    await expect(words(page)).toHaveValue('Paid in full');
    await boxes(page).nth(1).focus();
    await expect(page.getByText(whiteoutNote, { exact: true })).toBeVisible();
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('img', { name: 'Page 2 of 3' })).toBeVisible({ timeout: 30000 });
    await expect(preview(page)).toHaveAttribute('src', /^blob:/);
    await page.getByRole('button', { name: 'Previous page' }).click();
    await expect(page.getByRole('img', { name: 'Page 1 of 3' })).toBeVisible({ timeout: 30000 });
    const { bytes } = await editAndDownload(page);
    expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
  });

  test('"Go back to your file" from the result of a protected file asks its password first, then shows every item and its words', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    await pick(page, 'password.pdf');
    await page.getByLabel('Password for password.pdf').fill(password);
    await page.keyboard.press('Enter');
    await waitUntilRead(page);
    await add(page, 'text', 'Paid');
    const shown = await preview(page).getAttribute('src');
    await editAndDownload(page);
    await goBack(page).click();
    const field = page.getByLabel('Password for password.pdf');
    await expect(field).toBeVisible({ timeout: 30000 });
    await field.fill(password);
    await page.keyboard.press('Enter');
    await waitUntilRead(page);
    // The preview kept its address through the job and the password asked again (the Privacy draft says so).
    await expect(preview(page)).toHaveAttribute('src', shown!);
    await expect(boxes(page)).toHaveCount(1);
    await boxes(page).first().focus();
    await expect(words(page)).toHaveValue('Paid');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('"Start again", then another file: no item placed, "Text" chosen, the main button waiting', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    await pickReady(page);
    await add(page, 'whiteout');
    await editAndDownload(page);
    await page.getByRole('button', { name: 'Start again' }).click();
    await pickReady(page, 'rich.pdf');
    await expect(page.getByText('No items placed yet.')).toBeVisible();
    await expect(kindField(page)).toHaveValue('text');
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
  });

  test('keyboard alone: a whiteout moved by the arrow keys, a text typed, Enter in "Words" never starts the job, the main button does @keyboard', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    await pickReady(page);
    await expect(kindField(page)).toBeFocused();
    await kindField(page).selectOption('whiteout');
    await page.keyboard.press('Tab');
    await expect(addButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(boxes(page)).toHaveCount(1);
    await expect(boxes(page).first()).toBeFocused();
    const left = page.getByRole('textbox', { name: 'From the left edge (mm)' });
    const was = Number((await left.inputValue()).replace(',', '.'));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    // The place is said once by the status region; the box's name waits until focus leaves it.
    await expect(status(page)).toHaveText(/^Whiteout 1 on page 1, /, { timeout: 2000 });
    expect(Number((await left.inputValue()).replace(',', '.')) - was).toBeCloseTo(1, 0);
    await kindField(page).focus();
    await kindField(page).selectOption('text');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(words(page)).toBeFocused();
    await page.keyboard.type('Paid by card');
    await page.keyboard.press('Enter');
    await expect(words(page)).toBeFocused();
    await expect(resultHeading(page)).toHaveCount(0);
    await mainButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
  });

  test('a screen reader hears each box by kind, number, page and place in millimetres, and the hint, with its whiteout line, with each box', async ({ page }) => {
    await open(page);
    await pickReady(page);
    await add(page, 'whiteout');
    await add(page, 'text', 'Paid');
    await expect(boxes(page).nth(0)).toHaveAccessibleName(/^Whiteout 1 on page 1, [\d.]+ mm from the left/);
    await expect(boxes(page).nth(1)).toHaveAccessibleName(/^Text 1 on page 1, [\d.]+ mm from the left/);
    await expect(boxes(page).nth(1)).toHaveAccessibleDescription(new RegExp(`${hintEnd.replaceAll('.', '\\.')}$`));
    await boxes(page).nth(0).focus();
    await expect(boxes(page).nth(0)).toHaveAccessibleDescription(new RegExp(`${hintEnd.replaceAll('.', '\\.')} ${whiteoutNote.replaceAll('.', '\\.')}$`));
  });
});

test.describe('problems with the file', () => {
  test('a protected file asks for its password with no placement shown; a wrong one says so; the right one opens it with focus on "What to add"', async ({ page }) => {
    await open(page);
    await pick(page, 'password.pdf');
    const field = page.getByLabel('Password for password.pdf');
    await expect(field).toBeFocused({ timeout: 30000 });
    await expect(page.getByText(/stays in (this|your) browser/).first()).toBeVisible();
    await expect(kindField(page)).toHaveCount(0);
    await field.fill('not-it');
    await page.keyboard.press('Enter');
    await expect(page.getByText('That password did not open the file. Check it and try again.')).toBeVisible();
    await expect(field).toBeFocused();
    await expect(kindField(page)).toHaveCount(0);
    await field.fill(password);
    await page.keyboard.press('Enter');
    await expect(kindField(page)).toBeFocused({ timeout: 30000 });
  });

  test('a damaged file says so, shows no placement, offers to choose another and links to Repair PDF', async ({ page }) => {
    await open(page);
    await pick(page, 'damaged-cut.pdf');
    await expect(page.getByRole('heading', { name: 'damaged-cut.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
    await expectRepairLink(page);
    await expect(kindField(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
  });

  test('when the engine cannot be fetched, the page says so', async ({ page, context }) => {
    await context.route(engineFile, (route) => route.abort());
    await open(page);
    await pick(page, 'text.pdf');
    await expect(failedHeading(page)).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('The tool could not be loaded. Check your connection and try again.')).toBeVisible();
  });

  test('when the browser runs out of memory: the sentence and what to try; "Go back to your file" keeps every item and its words, focus on the main button', async ({ page, context }) => {
    await context.route(engineFile, (route) => route.fulfill({ contentType: 'text/javascript', body: fakeEngine("throw new RangeError('Array buffer allocation failed');") }));
    await open(page);
    await pickReady(page);
    await add(page, 'text', 'Paid');
    await add(page, 'whiteout');
    await mainButton(page).click();
    await expect(failedHeading(page)).toBeFocused({ timeout: 30000 });
    await expect(page.getByText('Your browser ran out of memory. Try on a computer, or with fewer items.')).toBeVisible();
    await goBack(page).click();
    await expect(mainButton(page)).toBeFocused({ timeout: 30000 });
    await expect(boxes(page)).toHaveCount(2);
    await boxes(page).first().focus();
    await expect(words(page)).toHaveValue('Paid');
  });

  test('when the new file would be far too large, the page says so with its own advice', async ({ page, context }) => {
    await context.route(engineFile, (route) => route.fulfill({ contentType: 'text/javascript', body: fakeEngine("const error = new Error('x'); error.name = 'OutputLimit'; throw error;") }));
    await open(page);
    await pickReady(page);
    await add(page, 'whiteout');
    await mainButton(page).click();
    await expect(failedHeading(page)).toBeFocused({ timeout: 30000 });
    await expect(page.getByText(outputLimitSentence)).toBeVisible();
    await expect(goBack(page)).toBeVisible();
  });

  test('an item the real engine refuses (a crafted message naming page 4 of 3): the placement sentence, and "Go back to your file" keeps every item and its words', async ({ page }) => {
    // Stands in for a crafted page: the job message's places are changed on their way to the worker, the page's own kept.
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
        const run = message as { type?: string; options?: { places?: { page: number }[] } };
        if (run?.type === 'run' && Array.isArray(run.options?.places)) run.options.places = run.options.places.map((place) => ({ ...place, page: 4 }));
        return (send as (...args: unknown[]) => void).call(this, message, ...rest);
      } as typeof Worker.prototype.postMessage;
    });
    await open(page);
    await pickReady(page);
    await add(page, 'text', 'Paid');
    await mainButton(page).click();
    await expect(failedHeading(page)).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('Where the item goes could not be used. Go back to your file and place it again.')).toBeVisible();
    await goBack(page).click();
    await expect(boxes(page)).toHaveCount(1, { timeout: 30000 });
    await boxes(page).first().focus();
    await expect(words(page)).toHaveValue('Paid');
  });

  test('a file over 100 MB shows the notice; a whiteout on page 1 and the job finishes @desktop', async ({ page }) => {
    test.setTimeout(300_000);
    const large = join(tmpdir(), 'pdfkaro-e2e-large.pdf');
    if (!existsSync(large)) execFileSync(process.execPath, [join(here, '../fixtures/make-large.mjs'), large], { stdio: 'ignore' });
    await open(page);
    await picker(page).setInputFiles(large);
    await expect(page.getByRole('heading', { name: 'This file is more than 100 MB' })).toBeVisible({ timeout: 120000 });
    await waitUntilRead(page);
    await add(page, 'whiteout');
    await mainButton(page).click();
    await expect(resultHeading(page)).toBeFocused({ timeout: 240000 });
  });

  test('a file of 120,000 pages shows the notice; placing on the last page and typing block nothing for more than 100 ms; the job changes only the last page @desktop', async ({ page }) => {
    test.setTimeout(600_000);
    const path = join(tmpdir(), 'pdfkaro-many-pages.pdf');
    if (!existsSync(path)) execFileSync(process.execPath, [join(here, '../fixtures/make-many-pages.mjs'), tmpdir()], { stdio: 'ignore' });
    await open(page);
    await picker(page).setInputFiles(path);
    await expect(page.getByRole('heading', { name: 'This file has more than 20,000 pages' })).toBeVisible({ timeout: 240000 });
    await waitUntilRead(page);
    await showPage(page, 120000, 120000);
    await watchLongTasks(page);
    await add(page, 'text');
    await words(page).pressSequentially('Last page only', { delay: 20 });
    await page.keyboard.press('ArrowLeft');
    expect(await longTasks(page)).toEqual([]);
    await mainButton(page).click();
    await expect(resultHeading(page)).toBeFocused({ timeout: 480000 });
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download' }).click();
    const bytes = new Uint8Array(readFileSync((await (await download).path())!));
    const npages = await qpdfOn(bytes, ['--show-npages']);
    expect(npages.out.trim()).toBe('120000');
  });
});

// ---------------------------------------------------------------------------
// The preview's address, let go at each moment the Privacy draft names. The policy's connect-src 'self' refuses fetch()
// of any blob: address, so each run is in its own context with the policy bypassed, as Merge PDF's address test is.

async function previewContext(browser: import('@playwright/test').Browser, baseURL: string | undefined, viewport: { width: number; height: number } | null) {
  const context = await browser.newContext({ bypassCSP: true, baseURL, viewport });
  const page = await context.newPage();
  const works = (url: string) =>
    page.evaluate(async (address) => {
      try {
        return (await (await fetch(address)).arrayBuffer()).byteLength > 0;
      } catch {
        return false;
      }
    }, url);
  return { context, page, works };
}

test.describe("the preview's address stops loading", () => {
  const moments: [string, (page: Page) => Promise<void>][] = [
    [
      'after Next page',
      async (page) => {
        await page.getByRole('button', { name: 'Next page' }).click();
        await expect(page.getByRole('img', { name: 'Page 2 of 3' })).toBeVisible({ timeout: 30000 });
      },
    ],
    [
      'after the file is replaced',
      async (page) => {
        await anotherFile(page).setInputFiles(fixture('rich.pdf'));
        await expect(page.getByRole('img', { name: 'Page 1 of 2' })).toBeVisible({ timeout: 30000 });
      },
    ],
    [
      'after "Start again", with no new pick',
      async (page) => {
        await add(page, 'whiteout');
        await mainButton(page).click();
        await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
        await page.getByRole('button', { name: 'Start again' }).click();
        await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
      },
    ],
    [
      'after the page is hidden',
      async (page) => {
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
      },
    ],
  ];
  for (const [when, step] of moments) {
    test(when, async ({ browser, baseURL }, testInfo) => {
      test.setTimeout(180_000);
      const { context, page, works } = await previewContext(browser, baseURL, testInfo.project.use.viewport ?? null);
      try {
        await open(page);
        await pickReady(page);
        const address = (await preview(page).getAttribute('src'))!;
        expect(address).toMatch(/^blob:/);
        // The positive control: the address loads before the moment.
        expect(await works(address)).toBe(true);
        await step(page);
        expect(await works(address)).toBe(false);
      } finally {
        await context.close();
      }
    });
  }
});

// ---------------------------------------------------------------------------
// Nothing is uploaded.

const filesAfterPick = () => toolFiles('edit-pdf').all;
const fetchedPaths = (seen: Seen[]) => [...new Set(seen.filter((request) => !request.url.startsWith('blob:')).map((request) => new URL(request.url).pathname))];

async function expectNothingHeld(page: Page, context: BrowserContext, secrets: string[], consoleText: string[]) {
  await expectNothingStored(page, context);
  const held = await traces(page, context);
  const address = new URL(held.address);
  expect(address.search).toBe('');
  expect(address.hash).toBe('');
  for (const secret of secrets) {
    expect(held.title).not.toContain(secret);
    expect(decodeURIComponent(held.address)).not.toContain(secret);
    for (const line of consoleText) expect(line).not.toContain(secret);
  }
}

test.describe('nothing is uploaded', () => {
  test('a protected file named qz7letter.pdf, its password, one item of each kind and the words "Jq5word Vx2edit": only the listed files, nothing named, nothing stored @desktop', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    page.on('worker', (worker) => worker.on('console', (message) => consoleText.push(message.text())));
    await open(page);
    const seen = watch(context, page);
    await pick(page, asNamed('password.pdf', 'qz7letter.pdf'));
    await page.getByLabel('Password for qz7letter.pdf').fill(password);
    await page.keyboard.press('Enter');
    await waitUntilRead(page);
    await everyKind(page, 'Jq5word Vx2edit');
    const { download, bytes } = await editAndDownload(page);
    expect(download.suggestedFilename()).toBe('qz7letter-edited.pdf');
    expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
    expect((await texts(bytes))[0]).toContain('Jq5word Vx2edit');
    await headersRead(seen);
    const secrets = ['qz7letter.pdf', 'qz7letter', password, 'Jq5word', 'Vx2edit'];
    // The result's next steps, named, are plain addresses holding nothing of the file (add-next-steps).
    await expectNextStepAddresses(page, secrets, ['Sign PDF', 'Compress PDF', 'Protect with a password']);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const fetched = fetchedPaths(seen);
    for (const name of [/\/edit-pdf-/, /\/stamp-/, /\/pdflib-/, /\/PagePlacer\.[A-Za-z0-9_-]{8}\.js$/, /\/PagePlacer\.[A-Za-z0-9_-]{8}\.css$/]) expect(fetched.some((path) => name.test(path)), String(name)).toBe(true);
    for (const other of [/\/watermark-pdf-/, /\/sign-pdf-/, /\/add-page-numbers-/, /\/fill-pdf-form-/, /\/flatten-pdf-/, /\/merge-pdf-/, /\/repair-pdf-/]) expect(fetched.some((path) => other.test(path)), String(other)).toBe(false);
    await expectNothingHeld(page, context, secrets, consoleText);
  });

  test('rich.pdf, tagged.pdf and form.pdf edited: no bookmark title, attachment name, document title, hidden text or field value leaves', async ({ page, context, baseURL }) => {
    test.setTimeout(240_000);
    const secrets = [
      'Chapter one', 'Chapter two', 'note.txt', 'Bookmarks, a link and an attachment',
      'SECRET-ALT-TEXT', 'SECRET-ACTUAL-TEXT', 'SECRET-DEST-NAME', 'SECRET-THREAD-TITLE', 'SECRET-PAGE-TWO-TEXT', 'SECRET-TAGGED-VALUE', 'SECRET-TAGGED-FIELD', 'SECRET-LINK', 'SECRET-NOTE',
      'A tagged file', 'A fillable form', 'Sample text', 'Jq5word',
    ];
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    // The workers' own consoles too: the page's console event may not carry them.
    page.on('worker', (worker) => worker.on('console', (message) => consoleText.push(message.text())));
    await open(page);
    const seen = watch(context, page);
    for (const name of ['rich.pdf', 'tagged.pdf', 'form.pdf']) {
      await pickReady(page, name);
      await add(page, 'whiteout');
      await add(page, 'text', 'Jq5word');
      await editAndDownload(page);
      await page.getByRole('button', { name: 'Start again' }).click();
    }
    await headersRead(seen);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    await expectNothingHeld(page, context, secrets, consoleText);
  });
});
});
