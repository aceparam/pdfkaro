// View PDF in a real browser, at a phone width and a desktop width (add-picture-tools, design decision 5): pages shown
// on the page, by button, number and keyboard, bigger and smaller, their words as text, the states every tool page has,
// and the promise that nothing about a file or its password leaves the device.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNothingStored, headersRead, traces, violations, watch } from './no-upload';
import { heldTag } from './pages';
import { expectRepairLink } from './repair-link';
import { toolFiles } from './tool-files';
import { pageDrawing, threePages } from '../unit/pdfjs-bombs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const password = 'open-sesame';

type Given = string | { name: string; mimeType: string; buffer: Buffer };
async function open(page: Page) {
  await page.goto('/pdf-viewer');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}
const pick = (page: Page, file: Given) => page.locator('input[type=file]').first().setInputFiles(typeof file === 'string' ? fixture(file) : file);
const picture = (page: Page) => page.locator('.pv-picture');
const stage = (page: Page, at: string) => page.getByRole('group', { name: new RegExp(`^${at}, `) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const words = (page: Page) => page.locator('.pv-text');
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
/** Which quarter-page of the shown picture holds ink: the drawn page, not blank paper. */
const inked = (page: Page) =>
  picture(page).evaluate((image: HTMLImageElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let dark = 0;
    for (let at = 0; at < data.length; at += 4) if (data[at]! < 128) dark += 1;
    return dark;
  });

test.describe('View PDF', heldTag('pdf-viewer'), () => {
  test('shows a page at a time by button and by number, with its words, and no main button, download or next step', async ({ page }) => {
    await open(page);
    await expect(page).toHaveTitle('View a PDF in your browser - PDFkaro');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('View a PDF');
    await pick(page, 'multilingual.pdf');
    await expect(picture(page)).toBeVisible({ timeout: 60000 });
    await expect(stage(page, 'Page 1 of 5')).toBeFocused();
    expect(await inked(page)).toBeGreaterThan(200);
    await expect(button(page, 'Previous')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'View PDF' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0);

    await button(page, 'Next').click();
    await expect(page.getByRole('status').filter({ hasText: 'Page 2 of 5' })).toHaveCount(1);
    await expect(page.getByRole('img', { name: /^Picture of page 2\./ })).toBeVisible({ timeout: 30000 });

    const field = page.getByRole('textbox', { name: 'Page', exact: true });
    await expect(field).toHaveValue('2');
    await field.fill('4');
    await field.press('Enter');
    await expect(page.getByRole('img', { name: /^Picture of page 4\./ })).toBeVisible({ timeout: 30000 });
    await page.getByText('Words on this page', { exact: true }).click();
    await expect(words(page)).toContainText('其中有用简体中文写的文字');
    await field.fill('5');
    await field.press('Enter');
    await expect(words(page)).toContainText('Four languages');
    await expect(words(page)).not.toContainText('标点符号');
    await expect(button(page, 'Next')).toHaveAttribute('aria-disabled', 'true');

    // A page the file does not have: a sentence tied to the field, and the page shown stays.
    await field.fill('6');
    await field.press('Enter');
    await expect(field).toHaveAccessibleDescription(/Type a page from 1 to 5\./);
    await expect(stage(page, 'Page 5 of 5')).toBeVisible();
    await noSidewaysScroll(page);
  });

  test('gets bigger and smaller, drawn sharp again, scrolling inside its own frame', async ({ page }) => {
    await open(page);
    await pick(page, 'text.pdf');
    await expect(picture(page)).toBeVisible({ timeout: 60000 });
    const before = await picture(page).evaluate((image: HTMLImageElement) => image.naturalWidth);
    for (const size of ['125%', '150%', '200%']) {
      await button(page, 'Bigger').click();
      await expect(page.getByText(size, { exact: true }).last()).toBeVisible();
    }
    await expect.poll(() => picture(page).evaluate((image: HTMLImageElement) => image.naturalWidth), { timeout: 30000 }).toBeGreaterThan(before * 1.5);
    expect(await page.locator('.pv-stage').evaluate((node) => node.scrollWidth > node.clientWidth * 1.8)).toBe(true);
    await noSidewaysScroll(page);
    for (let press = 0; press < 5; press += 1) await button(page, 'Smaller').click();
    await expect(button(page, 'Smaller')).toHaveAttribute('aria-disabled', 'true');
    await expect.poll(() => page.locator('.pv-paper').evaluate((node) => Math.round((node.clientWidth / node.parentElement!.clientWidth) * 100))).toBe(50);
  });

  test('works with the keyboard alone @keyboard', async ({ page }) => {
    await open(page);
    await pick(page, 'text.pdf');
    await expect(picture(page)).toBeVisible({ timeout: 60000 });
    await expect(stage(page, 'Page 1 of 3')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('img', { name: /^Picture of page 3\./ })).toBeVisible({ timeout: 30000 });
    await page.keyboard.press('ArrowLeft');
    await expect(stage(page, 'Page 2 of 3')).toBeFocused();
    await page.keyboard.press('+');
    await expect(page.locator('.pv-size')).toHaveText('125%');
    // Wider than its frame now: Right scrolls the page and does not change it.
    await page.keyboard.press('ArrowRight');
    await expect(stage(page, 'Page 2 of 3')).toBeVisible();
    await expect.poll(() => page.locator('.pv-stage').evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    await page.keyboard.press('-');
    await expect(page.locator('.pv-size')).toHaveText('100%');
    // The words open from the keyboard; the arrows inside the page number stay the field's own.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(words(page)).toBeVisible();
    await page.getByRole('textbox', { name: 'Page', exact: true }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(stage(page, 'Page 2 of 3')).toBeVisible();
  });

  test('says so for a damaged file, and shows the next one from its first page', async ({ page }) => {
    await open(page);
    await pick(page, 'damaged-xref.pdf');
    await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 60000 });
    await expectRepairLink(page, 'Choose another file');
    await expect(page.locator('.pv')).toHaveCount(0);
    await page.getByRole('button', { name: 'Choose another file' }).click();
    await pick(page, 'text.pdf');
    await expect(picture(page)).toBeVisible({ timeout: 60000 });
    await button(page, 'Next').click();
    await expect(page.getByRole('img', { name: /^Picture of page 2\./ })).toBeVisible({ timeout: 30000 });
    const address = await picture(page).getAttribute('src');
    await pick(page, 'scanned.pdf');
    await expect(stage(page, 'Page 1 of 2')).toHaveAccessibleName('Page 1 of 2, scanned.pdf', { timeout: 60000 });
    await expect(picture(page)).toBeVisible({ timeout: 60000 });
    expect(await picture(page).getAttribute('src')).not.toBe(address);
    await page.getByText('Words on this page', { exact: true }).click();
    await expect(page.getByText('No words were found on this page. It may be a picture, such as a scan.')).toBeVisible();
  });

  test('a page past the drawing bounds says it cannot be shown, and the others still show', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await pick(page, { name: 'heavy.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await threePages(pageDrawing(2 ** 30))) });
    await expect(picture(page)).toBeVisible({ timeout: 60000 });
    await button(page, 'Next').click();
    await expect(page.getByText('This page could not be shown.')).toBeVisible({ timeout: 60000 });
    await button(page, 'Next').click();
    await expect(page.getByRole('img', { name: /^Picture of page 3\./ })).toBeVisible({ timeout: 60000 });
  });

  test('nothing is uploaded: a protected file, its name, password and words stay on the device @desktop', async ({ page, context, baseURL }) => {
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    page.on('worker', (worker) => worker.on('console', (message) => consoleText.push(message.text())));
    await open(page);
    const seen = watch(context, page);
    await pick(page, { name: 'qz7letter.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('password.pdf')) });
    await page.getByLabel('Password for qz7letter.pdf').fill(password);
    await page.keyboard.press('Enter');
    await expect(picture(page)).toBeVisible({ timeout: 60000 });
    await button(page, 'Next').click();
    await expect(page.getByRole('img', { name: /^Picture of page 2\./ })).toBeVisible({ timeout: 30000 });
    await button(page, 'Bigger').click();
    await page.getByText('Words on this page', { exact: true }).click();
    const said = (await words(page).innerText()).trim();
    expect(said.length).toBeGreaterThan(20);
    await headersRead(seen);
    const secrets = ['qz7letter', password, said.slice(0, 20)];
    expect(violations(seen, new URL(baseURL!).origin, secrets, toolFiles('pdf-viewer').all)).toEqual([]);
    await expectNothingStored(page, context);
    const left = await traces(page, context);
    for (const each of secrets) {
      expect(left.title).not.toContain(each);
      expect(left.address).not.toContain(each);
      for (const line of consoleText) expect(line).not.toContain(each);
    }
  });
});
