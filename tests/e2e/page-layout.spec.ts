// The page layout tools in a real browser, at a phone width and a desktop width, with the real engines: Insert blank
// pages, Pages per sheet, Booklet and Interleave two scans (add-page-layout-tools). Each: its first state, what holds the
// main button, a job by mouse or keyboard with the downloaded file read back, a protected file, a damaged file, the words
// below it, and the promise that nothing about a file leaves the device.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { createQpdf } from '../../src/engines/qpdf';
import { headersRead, traces, violations, watch } from './no-upload';
import { toolFiles } from './tool-files';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => join(here, '../fixtures', name);
const open = 'open-sesame';

const picker = (page: Page) => page.locator('input[type=file]').first();
const rows = (page: Page) => page.locator('astro-island ol > li');
const passwordField = (page: Page) => page.getByLabel(/^Password for /);
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function openPage(page: Page, slug: string) {
  await page.goto(slug);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

/** The same fixture under another name, for the tests that watch for names. */
const named = (name: string, from: string) => ({ name, mimeType: 'application/pdf', buffer: readFileSync(fixture(from)) });

/** Presses the main button, waits for the result with focus on its heading, and downloads it. */
async function finish(page: Page, action: string, heading: string, atResult?: () => Promise<void>) {
  const button = page.getByRole('button', { name: action, exact: true });
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30000 });
  await button.click();
  await expect(page.getByRole('heading', { name: heading })).toBeFocused({ timeout: 60000 });
  await atResult?.();
  const waiting = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const download = await waiting;
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync((await download.path())!)) };
}

/** Each page's text, and its size as shown, read by PDF.js. */
async function read(bytes: Uint8Array): Promise<{ text: string; width: number; height: number }[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const text = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ').trim();
      pages.push({ text, width: Math.round(width), height: Math.round(height) });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
const original = (name: string) => read(new Uint8Array(readFileSync(fixture(name))));

/** Passes qpdf's check with no password. */
async function expectPlain(bytes: Uint8Array) {
  const qpdf = await createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
  qpdf.write('/r.pdf', bytes);
  expect(qpdf.call(['--check', '/r.pdf']).code).toBe(0);
}

/** The heading, the sentence, the text below and no exclamation mark, in the served page before any script runs. */
async function expectWords(html: string, words: readonly string[]) {
  for (const each of words) expect(html).toContain(each);
  const body = html.replace(/<script[^]*?<\/script>|<style[^]*?<\/style>/g, '');
  expect(body.replace(/<!/g, '')).not.toContain('!');
}

/** A damaged file: the shared notice with the Repair link, and no main button. */
async function expectDamaged(page: Page, action: string) {
  await picker(page).setInputFiles(fixture('damaged-xref.pdf'));
  await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
  await expectRepairLink(page);
  await expect(page.getByRole('button', { name: action })).toHaveCount(0);
}

/** Runs `job` with every request watched: only the tool's own files are fetched, nothing names a secret, and nothing is stored. */
async function expectNothingSent(page: Page, baseURL: string, slug: string, toolId: string, secrets: string[], next: string[], job: () => Promise<unknown>) {
  const context = page.context();
  const said: string[] = [];
  page.on('console', (message) => said.push(message.text()));
  page.on('worker', (worker) => worker.on('console', (message) => said.push(message.text())));
  await openPage(page, slug);
  const seen = watch(context, page);
  await job();
  await headersRead(seen);
  const all = [...new Set(secrets.flatMap((secret) => [secret, encodeURIComponent(secret)]))];
  await expectNextStepAddresses(page, all, next);
  expect(violations(seen, new URL(baseURL).origin, all, toolFiles(toolId).all)).toEqual([]);
  const held = await traces(page, context);
  expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
  for (const secret of all) {
    expect(held.title).not.toContain(secret);
    expect(decodeURIComponent(held.address)).not.toContain(secret);
    for (const line of said) expect(line).not.toContain(secret);
  }
}

// ---------------------------------------------------------------------------

test.describe('Insert blank pages', heldTag('add-blank-pages'), () => {
  const slug = '/add-pages-to-pdf';
  const action = 'Insert and download';
  const done = 'Your new file is ready';
  const next = ['Add page numbers', 'Compress PDF', 'Merge PDF'];
  const after = (page: Page, number: number) => page.getByRole('button', { name: `Blank page after page ${number}`, exact: true });
  const first = (page: Page) => page.getByRole('group', { name: 'Blank page before page 1' });

  test('the pages are shown, nothing chosen holds the main button, and blank pages land where they were asked for', async ({ page }) => {
    await openPage(page, slug);
    await expect(page.getByRole('heading', { level: 1, name: 'Insert blank pages in a PDF' })).toBeVisible();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(rows(page)).toHaveCount(3, { timeout: 30000 });
    await expect(rows(page).locator('img')).toHaveCount(3, { timeout: 30000 });
    const main = page.getByRole('button', { name: action });
    await expect(main).toHaveAttribute('aria-disabled', 'true');
    await expect(main).toHaveAccessibleDescription('Choose where at least one blank page goes.');
    // Reading the file does not carry the focus past every page to the choice below them.
    await expect(first(page).getByRole('radio', { name: 'No' })).toBeChecked();
    await expect(first(page).getByRole('radio', { name: 'No' })).not.toBeFocused();
    await after(page, 1).click();
    await after(page, 3).focus();
    await page.keyboard.press('Enter');
    await expect(after(page, 3)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('A blank page goes after each of pages 1 and 3.')).toBeVisible();
    await after(page, 3).click();
    await first(page).getByRole('radio', { name: 'Yes' }).check();
    await expect(page.getByText('A blank page goes after page 1. One goes before page 1.')).toBeVisible();
    await noSidewaysScroll(page);
    const { name, bytes } = await finish(page, action, done, async () => {
      await expect(page.locator('astro-island section')).toContainText('5 pages');
      await expect(page.getByText('Each blank page is the size of the page before it.')).toBeVisible();
      await expectNextSteps(page, next);
    });
    expect(name).toBe('text-blank-pages.pdf');
    const own = await original('text.pdf');
    expect(await read(bytes)).toEqual([{ ...own[0]!, text: '' }, own[0], { ...own[0]!, text: '' }, own[1], own[2]]);
    await expectPlain(bytes);
    await noSidewaysScroll(page);
  });

  test('the choice before page 1 is enough on its own; a protected file opens with its password, and the new one has none', async ({ page }) => {
    await openPage(page, slug);
    await picker(page).setInputFiles(fixture('password.pdf'));
    await passwordField(page).fill(open);
    await page.keyboard.press('Enter');
    await first(page).getByRole('radio', { name: 'Yes' }).check({ timeout: 30000 });
    await expect(page.getByText('A blank page goes before page 1.')).toBeVisible();
    const { bytes } = await finish(page, action, done);
    const pages = await read(bytes);
    expect(pages[0]!.text).toBe('');
    expect(pages[1]!.text).not.toBe('');
    await expectPlain(bytes);
  });

  test('a damaged file, and the words below the tool', async ({ page, request }) => {
    await openPage(page, slug);
    await expectDamaged(page, action);
    await expectWords(await (await request.get(slug)).text(), ['Is my file uploaded?', 'How big are the blank pages?', 'report-blank-pages.pdf']);
  });

  test('nothing about the file is sent or kept', async ({ page, baseURL }) => {
    const own = (await original('multilingual.pdf')).map((each) => each.text.slice(0, 30));
    await expectNothingSent(page, baseURL!, slug, 'add-blank-pages', ['qz7blank.pdf', 'qz7blank', ...own], next, async () => {
      await picker(page).setInputFiles(named('qz7blank.pdf', 'multilingual.pdf'));
      await after(page, 2).click({ timeout: 30000 });
      expect((await finish(page, action, done)).name).toBe('qz7blank-blank-pages.pdf');
    });
  });
});

test.describe('Pages per sheet', heldTag('pages-per-sheet'), () => {
  const slug = '/pdf-pages-per-sheet';
  const action = 'Make sheets and download';
  const done = 'Your sheets are ready';
  const next = ['Compress PDF', 'Add page numbers', 'Merge PDF'];
  const count = (page: Page) => page.getByRole('group', { name: 'Pages on each sheet' });
  const paper = (page: Page) => page.getByRole('group', { name: 'Paper size' });

  test('works without touching a choice: three pages on two sheets on their side, with the text kept', async ({ page }) => {
    await openPage(page, slug);
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(count(page).getByRole('radio', { name: '2' })).toBeFocused({ timeout: 30000 });
    await expect(count(page).getByRole('radio')).toHaveCount(4);
    await expect(paper(page).getByRole('radio', { name: 'A4, 210 by 297 mm' })).toBeChecked();
    await noSidewaysScroll(page);
    const { name, bytes } = await finish(page, action, done, async () => {
      await expect(page.getByText('Links, bookmarks and accessibility tags are not kept.')).toBeVisible();
      await expectNextSteps(page, next);
    });
    expect(name).toBe('text-sheets.pdf');
    const own = await original('text.pdf');
    const sheets = await read(bytes);
    expect(sheets.map(({ width, height }) => [width, height])).toEqual([[842, 595], [842, 595]]);
    expect(sheets[0]!.text).toContain(own[0]!.text);
    expect(sheets[0]!.text).toContain(own[1]!.text);
    expect(sheets[1]!.text).toBe(own[2]!.text);
    await expectPlain(bytes);
    await noSidewaysScroll(page);
  });

  test('keyboard only: 9 on a Letter sheet, from a protected file', async ({ page }) => {
    await openPage(page, slug);
    await picker(page).setInputFiles(fixture('password.pdf'));
    await passwordField(page).fill(open);
    await page.keyboard.press('Enter');
    await expect(count(page).getByRole('radio', { name: '2' })).toBeFocused({ timeout: 30000 });
    for (let press = 0; press < 3; press++) await page.keyboard.press('ArrowDown');
    await expect(count(page).getByRole('radio', { name: '9' })).toBeChecked();
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    await expect(paper(page).getByRole('radio', { name: 'Letter, 8.5 by 11 inches' })).toBeChecked();
    const { bytes } = await finish(page, action, done);
    const [sheet, ...others] = await read(bytes);
    expect(others).toEqual([]);
    expect([sheet!.width, sheet!.height].sort()).toEqual([612, 792]);
    await expectPlain(bytes);
  });

  test('a damaged file, and the words below the tool', async ({ page, request }) => {
    await openPage(page, slug);
    await expectDamaged(page, action);
    await expectWords(await (await request.get(slug)).text(), ['Is my file uploaded?', 'What order do the pages go in?', 'Do not use this to hide something private.', 'report-sheets.pdf']);
  });

  test('nothing about the file is sent or kept', async ({ page, baseURL }) => {
    const own = (await original('multilingual.pdf')).map((each) => each.text.slice(0, 30));
    await expectNothingSent(page, baseURL!, slug, 'pages-per-sheet', ['qz7sheet.pdf', 'qz7sheet', ...own], next, async () => {
      await picker(page).setInputFiles(named('qz7sheet.pdf', 'multilingual.pdf'));
      await count(page).getByRole('radio', { name: '4' }).check({ timeout: 30000 });
      const { name, bytes } = await finish(page, action, done);
      expect(name).toBe('qz7sheet-sheets.pdf');
      expect(await read(bytes)).toHaveLength(2);
    });
  });
});

test.describe('Booklet', heldTag('pdf-booklet'), () => {
  const slug = '/pdf-booklet';
  const action = 'Make booklet and download';
  const done = 'Your booklet is ready to print';
  const next = ['Compress PDF', 'Protect with a password'];

  test('works without touching the choice: three pages on one sheet of paper, the first on the right, with how to print it', async ({ page }) => {
    await openPage(page, slug);
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.getByRole('radio', { name: 'A4, 210 by 297 mm' })).toBeFocused({ timeout: 30000 });
    const { name, bytes } = await finish(page, action, done, async () => {
      await expect(page.getByText('Print on both sides of the paper and choose to flip on the short edge. Keep the sheets in order, then fold the whole stack in half.')).toBeVisible();
      await expectNextSteps(page, next);
    });
    expect(name).toBe('text-booklet.pdf');
    const own = await original('text.pdf');
    const sides = await read(bytes);
    expect(sides.map(({ width, height }) => [width, height])).toEqual([[842, 595], [842, 595]]);
    expect(sides[0]!.text).toBe(own[0]!.text);
    expect(sides[1]!.text.indexOf(own[1]!.text)).toBe(0);
    expect(sides[1]!.text).toContain(own[2]!.text);
    await expectPlain(bytes);
    await noSidewaysScroll(page);
  });

  test('a damaged file, a protected one on Letter, and the words below the tool', async ({ page, request }) => {
    await openPage(page, slug);
    await expectDamaged(page, action);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await picker(page).setInputFiles(fixture('password.pdf'));
    await passwordField(page).fill(open);
    await page.keyboard.press('Enter');
    await page.getByRole('radio', { name: 'Letter, 8.5 by 11 inches' }).check({ timeout: 30000 });
    const { bytes } = await finish(page, action, done);
    expect((await read(bytes))[0]).toMatchObject({ width: 792, height: 612 });
    await expectPlain(bytes);
    await expectWords(await (await request.get(slug)).text(), ['Is my file uploaded?', 'flipping on the short edge', 'Does it work for books that open from the right?', 'report-booklet.pdf']);
  });

  test('nothing about the file is sent or kept', async ({ page, baseURL }) => {
    const own = (await original('multilingual.pdf')).map((each) => each.text.slice(0, 30));
    await expectNothingSent(page, baseURL!, slug, 'pdf-booklet', ['qz7fold.pdf', 'qz7fold', ...own], next, async () => {
      await picker(page).setInputFiles(named('qz7fold.pdf', 'multilingual.pdf'));
      expect((await finish(page, action, done)).name).toBe('qz7fold-booklet.pdf');
    });
  });
});

test.describe('Interleave two scans', heldTag('interleave-pdf'), () => {
  const slug = '/alternate-mix-pdf';
  const action = 'Interleave and download';
  const done = 'Your new file is ready';
  const next = ['Reorder pages', 'Delete pages', 'Compress PDF'];
  const order = (page: Page) => page.getByRole('group', { name: 'Order of the second file' });

  test('one file and three files hold the main button, each with its reason; two run, the second read from its last page', async ({ page }) => {
    await openPage(page, slug);
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(rows(page)).toHaveCount(1);
    const main = page.getByRole('button', { name: action });
    await expect(rows(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 30000 });
    await expect(page.getByText('Choose two files, the fronts first and then the backs.').first()).toBeVisible();
    await expect(main).not.toBeEnabled();
    await page.getByLabel('Add a file').setInputFiles([fixture('multilingual.pdf'), fixture('images.pdf')]);
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 30000 });
    await expect(main).toHaveAttribute('aria-disabled', 'true');
    await expect(main).toHaveAccessibleDescription('This works on two files. Remove the ones you do not need.');
    // Adding files does not take the focus to the choice.
    await expect(order(page).getByRole('radio', { name: /^Last page first/ })).toBeChecked();
    await expect(order(page).getByRole('radio', { name: /^Last page first/ })).not.toBeFocused();
    await noSidewaysScroll(page);
    await page.getByRole('button', { name: 'Remove images.pdf' }).click();
    const { name, bytes } = await finish(page, action, done, async () => {
      await expect(page.locator('astro-island section')).toContainText('8 pages');
      await expect(page.getByText('If one file had more pages, the rest of its pages are at the end.')).toBeVisible();
      await expectNextSteps(page, next);
    });
    expect(name).toBe('text-interleaved.pdf');
    const [fronts, backs] = [await original('text.pdf'), await original('multilingual.pdf')];
    const wanted = [fronts[0], backs[4], fronts[1], backs[3], fronts[2], backs[2], backs[1], backs[0]].map((each) => each!.text);
    expect((await read(bytes)).map((each) => each.text)).toEqual(wanted);
    await expectPlain(bytes);
  });

  test('first page first, with a protected second file, and the files moved', async ({ page }) => {
    await openPage(page, slug);
    await picker(page).setInputFiles([fixture('text.pdf'), fixture('password.pdf')]);
    await passwordField(page).fill(open, { timeout: 30000 });
    await page.keyboard.press('Enter');
    await order(page).getByRole('radio', { name: 'First page first' }).check({ timeout: 30000 });
    await page.getByRole('button', { name: 'Move password.pdf up' }).click();
    const { name, bytes } = await finish(page, action, done);
    expect(name).toBe('password-interleaved.pdf');
    const own = await original('text.pdf');
    expect((await read(bytes))[1]!.text).toBe(own[0]!.text);
    await expectPlain(bytes);
  });

  test('a damaged file is named in the list, and the words below the tool', async ({ page, request }) => {
    await openPage(page, slug);
    await picker(page).setInputFiles([fixture('text.pdf'), fixture('damaged-xref.pdf')]);
    await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('button', { name: action })).not.toBeEnabled();
    await expectWords(await (await request.get(slug)).text(), ['Are my files uploaded?', 'Why is the second file read from its last page?', 'fronts-interleaved.pdf']);
  });

  test('nothing about the files is sent or kept', async ({ page, baseURL }) => {
    const own = (await original('multilingual.pdf')).map((each) => each.text.slice(0, 30));
    await expectNothingSent(page, baseURL!, slug, 'interleave-pdf', ['qz7front.pdf', 'qz7front', 'qz7back.pdf', 'qz7back', ...own], next, async () => {
      await picker(page).setInputFiles([named('qz7front.pdf', 'text.pdf'), named('qz7back.pdf', 'multilingual.pdf')]);
      await expect(rows(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 30000 });
      expect((await finish(page, action, done)).name).toBe('qz7front-interleaved.pdf');
    });
  });
});
