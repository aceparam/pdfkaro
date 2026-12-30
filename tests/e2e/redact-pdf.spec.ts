// Redact PDF in a real browser, at a phone width and a desktop width, with the real engine (add-picture-tools): boxes
// placed on pages, the download searched for the covered word in every stream and string, the states every tool page has,
// and the promise that nothing about a file, its password or a place leaves the device.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Download, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { createQpdf } from '../../src/engines/qpdf';
import { findWord, secret, secretFile } from '../unit/redact-helpers';
import { pictures, texts } from '../unit/stamp-helpers';
import { expectNothingStored, headersRead, traces, violations, watch } from './no-upload';
import { toolFiles } from './tool-files';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => join(here, '../fixtures', name);
const password = 'open-sesame';

const mainButton = (page: Page) => page.getByRole('button', { name: 'Redact and download' });
const addButton = (page: Page) => page.getByRole('button', { name: 'Add a box to this page' });
const boxes = (page: Page) => page.locator('.pp-box');
const resultHeading = (page: Page) => page.getByRole('heading', { name: 'Your redacted file is ready' });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

type Given = string | { name: string; mimeType: string; buffer: Buffer };
async function open(page: Page) {
  await page.goto('/redact-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}
const pick = (page: Page, file: Given) => page.locator('input[type=file]').first().setInputFiles(typeof file === 'string' ? fixture(file) : file);
async function waitUntilRead(page: Page) {
  await expect(addButton(page)).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 60000 });
}
const secretPdf = (name = 'letter.pdf'): Given => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(secretFile()) });

async function typePlace(page: Page, values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) {
    const field = page.getByRole('textbox', { name });
    await field.fill(value);
    await field.press('Enter');
  }
}
/** A box over the covered word on page 2 of the file made for these tests. */
async function coverSecret(page: Page) {
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('img', { name: 'Page 2 of 3' })).toBeVisible({ timeout: 30000 });
  await addButton(page).click();
  await expect(boxes(page)).toHaveCount(1);
  await typePlace(page, { 'Width (mm)': '120', 'Height (mm)': '40', 'From the left edge (mm)': '20', 'From the top edge (mm)': '20' });
}
async function redactAndDownload(page: Page, atResult?: () => Promise<void>): Promise<{ download: Download; bytes: Uint8Array }> {
  await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  await mainButton(page).click();
  await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
  await atResult?.();
  const waiting = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const download = await waiting;
  return { download, bytes: new Uint8Array(readFileSync((await download.path())!)) };
}
async function qpdfOn(bytes: Uint8Array, args: string[]) {
  const tool = await createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
  tool.write('/r.pdf', bytes);
  return tool.call([...args, '/r.pdf']);
}

test.describe('Redact PDF', heldTag('redact-pdf'), () => {
  test('opened: the heading, sentence, title, picker and page text', async ({ page }) => {
    await open(page);
    await expect(page).toHaveTitle('Redact a PDF in your browser - PDFkaro');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Redact a PDF');
    await expect(page.getByText('What is under them is removed, not only covered.', { exact: false })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What is not hidden?' })).toBeVisible();
    await expect(mainButton(page)).toHaveCount(0);
    await noSidewaysScroll(page);
  });

  test('a covered word is in no stream, string or detail of the download; the box is black; other pages keep their text; the notes say what went', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    await pick(page, secretPdf());
    await waitUntilRead(page);
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#redact-pdf-why-not')).toHaveText('Add a box to a page first.');
    await coverSecret(page);
    await expect(boxes(page).first()).toHaveAccessibleName(/^Box 1 on page 2, 20(\.0)? mm from the left/);
    await noSidewaysScroll(page);
    const { download, bytes } = await redactAndDownload(page, () => expectNextSteps(page, ['Protect with a password', 'Compress PDF']));
    expect(download.suggestedFilename()).toBe('letter-redacted.pdf');
    expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
    expect((await findWord(secretFile(), secret)).length).toBeGreaterThan(30);
    expect(await findWord(bytes, secret)).toEqual([]);
    const read = (await texts(bytes)).map((items) => items.join(''));
    expect(read[0]).toContain('OPEN ONE');
    expect(read[1]).toBe('');
    expect(read[2]).toContain('OPEN THREE');
    // Black where the box was put: 20 mm in and down, 120 by 40 mm.
    const shown = (await pictures(bytes))[1]!;
    const scale = shown.width / 595;
    for (const [x, y] of [[60, 60], [390, 60], [60, 165], [390, 165], [200, 100]]) {
      const at = (Math.round(y! * scale) * shown.width + Math.round(x! * scale)) * 4;
      expect([shown.data[at]! < 12, x, y]).toEqual([true, x, y]);
    }
    await expect(page.getByText('Words you did not cover are still there.', { exact: false })).toBeVisible();
    await expect(page.getByText('Bookmarks, attached files, form fields, comments', { exact: false })).toBeVisible();
    await noSidewaysScroll(page);
  });

  test('with the keyboard alone: a box added, moved and sized, the job started @keyboard', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await pick(page, 'text.pdf');
    await waitUntilRead(page);
    await addButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(boxes(page).first()).toBeFocused();
    await page.keyboard.press('Shift+ArrowDown');
    await expect(page.locator('[role=status]').first()).toHaveText(/^Box 1 on page 1, /, { timeout: 2000 });
    await mainButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
    await page.getByRole('button', { name: 'Go back to your file', exact: true }).click();
    await expect(boxes(page)).toHaveCount(1, { timeout: 30000 });
  });

  test('a damaged file says so and links to Repair PDF; Cancel keeps the box', async ({ page, context }) => {
    test.setTimeout(120_000);
    await open(page);
    await pick(page, 'damaged-cut.pdf');
    await expect(page.getByRole('heading', { name: 'damaged-cut.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
    await expectRepairLink(page);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await pick(page, 'text.pdf');
    await waitUntilRead(page);
    await addButton(page).click();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await context.route(/fflate-[A-Za-z0-9_-]{8}\.js$/, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    await mainButton(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    release();
    await expect(boxes(page)).toHaveCount(1, { timeout: 30000 });
  });

  test('a page whose drawing passes the bounds stops with its page named', async ({ page, context }) => {
    await context.route(/\/redact-pdf-[A-Za-z0-9_-]{8}\.js$/, (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: "export const loads = { read: ['qpdf'], job: ['qpdf', 'fflate', 'pdfjs'] }; export const inspect = async () => ({ kind: 'ready', pages: 3 }); export const run = async () => { const error = new Error('x'); error.name = 'PageTooLarge'; error.page = 2; throw error; };",
      }),
    );
    await open(page);
    await pick(page, 'text.pdf');
    await waitUntilRead(page);
    await addButton(page).click();
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'The file was not redacted.' })).toBeFocused({ timeout: 30000 });
    await expect(page.getByText(/^Page 2 .*too much drawing on it to redact/)).toBeVisible();
  });

  test('nothing is uploaded: a protected file, its password and its places stay on the device @desktop', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    page.on('worker', (worker) => worker.on('console', (message) => consoleText.push(message.text())));
    await open(page);
    const seen = watch(context, page);
    await pick(page, { name: 'qz7letter.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('password.pdf')) });
    await page.getByLabel('Password for qz7letter.pdf').fill(password);
    await page.keyboard.press('Enter');
    await waitUntilRead(page);
    await addButton(page).click();
    const { download, bytes } = await redactAndDownload(page);
    expect(download.suggestedFilename()).toBe('qz7letter-redacted.pdf');
    expect((await qpdfOn(bytes, ['--show-encryption'])).out).toMatch(/File is not encrypted/);
    await headersRead(seen);
    const secrets = ['qz7letter', password];
    await expectNextStepAddresses(page, secrets, ['Protect with a password', 'Compress PDF']);
    expect(violations(seen, new URL(baseURL!).origin, secrets, toolFiles('redact-pdf').all)).toEqual([]);
    await expectNothingStored(page, context);
    const left = await traces(page, context);
    for (const each of secrets) {
      expect(left.title).not.toContain(each);
      expect(left.address).not.toContain(each);
      for (const line of consoleText) expect(line).not.toContain(each);
    }
  });
});
