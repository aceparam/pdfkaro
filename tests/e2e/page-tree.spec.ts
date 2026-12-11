// The page-tree check in a real browser (fix-page-tree-counts, task 9.1), at a phone width and a desktop width: a file
// whose page tree lies gets the damaged notice with the link to Repair PDF and nothing to work on; a file too large
// inside to check gets the shared too-many-parts words and no Repair link; Repair PDF repairs the lying file, which then
// reads as ready; and a linearized file whose dictionary lies is previewed as qpdf finds its pages.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { headersRead, traces, violations, watch } from './no-upload';
import { damagedStatus, expectRepairLink, repairLink, repairShown } from './repair-link';
import { heldTag, heldTagFor } from './pages';
import { toolFiles } from './tool-files';
import { craftedTrees, flatFour, pdfjsPages, treeFile } from '../unit/page-tree-helpers';
import { tools as drawingTools } from '../unit/thumbnail-helpers';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const asFile = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
const status = (page: Page) => page.locator('[role=status]').first();
const tooMany = (name: string) => `${name} has too many parts inside for this tool to check.`;
const printAdvice = 'Open it in a PDF reader, print it to a new PDF, and choose the new file.';

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}
const pick = (page: Page, file: string | ReturnType<typeof asFile> | (string | ReturnType<typeof asFile>)[]) => {
  const files = (Array.isArray(file) ? file : [file]).map((each) => (typeof each === 'string' ? fixture(each) : each));
  return page.locator('input[type=file]').first().setInputFiles(files as never);
};

/** Tab from `from` reaches `to` next, each with a visible focus outline. */
async function tabsTo(page: Page, from: ReturnType<Page['getByRole']>, to: ReturnType<Page['getByRole']>) {
  await from.focus();
  await expect(from).toBeFocused();
  expect(await from.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Tab');
  await expect(to).toBeFocused();
  expect(await to.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
}

test.describe('a page tree that lies is a damaged file', () => {
  test('on Delete pages: the damaged notice, its Repair link, read aloud, and nothing to work on', async ({ page }) => {
    await open(page, '/delete-pdf-pages');
    await pick(page, 'page-tree-lies.pdf');
    await expect(page.getByRole('heading', { name: 'page-tree-lies.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 60000 });
    await expectRepairLink(page);
    await expect(status(page)).toContainText(damagedStatus('page-tree-lies.pdf'));
    await expect(page.locator('astro-island ol > li')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete and download' })).toHaveCount(0);
    if (repairShown()) await tabsTo(page, page.getByRole('button', { name: 'Choose another file' }).last(), repairLink(page));
  });

  test('on Edit PDF: no preview, so no item can be placed', heldTag('edit-pdf'), async ({ page }) => {
    await open(page, '/edit-pdf');
    await pick(page, 'page-tree-lies.pdf');
    await expect(page.getByRole('heading', { name: 'page-tree-lies.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 60000 });
    await expectRepairLink(page);
    await expect(page.locator('.pp-picture')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit and download' })).toHaveCount(0);
  });

  test('on Merge PDF beside text.pdf: text.pdf is ready, and leaving the lying file out lets the merge run', async ({ page }) => {
    await open(page, '/merge-pdf');
    await pick(page, ['text.pdf', 'page-tree-lies.pdf']);
    await expect(page.getByRole('heading', { name: 'page-tree-lies.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('3 pages', { exact: false }).first()).toBeVisible();
    await expectRepairLink(page, 'Leave this file out');
    await page.getByRole('button', { name: 'Leave this file out' }).last().click();
    await expect(page.getByRole('button', { name: 'Merge and download' })).toBeVisible();
  });
});

test.describe('a file too large inside to check', () => {
  test('1,002 listings of one page on Delete pages: the shared words, read aloud, and no damaged notice or Repair link', async ({ page }) => {
    await open(page, '/delete-pdf-pages');
    await pick(page, asFile('repeated.pdf', craftedTrees.tooManyParts['1,002 listings']()));
    await expect(page.getByRole('heading', { name: tooMany('repeated.pdf') })).toBeVisible({ timeout: 60000 });
    await expect(page.getByText(printAdvice, { exact: true })).toBeVisible();
    await expect(status(page)).toContainText(`${tooMany('repeated.pdf')} ${printAdvice}`);
    await expect(page.getByText('repeated.pdf is damaged and cannot be read.')).toHaveCount(0);
    await expect(repairLink(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete and download' })).toHaveCount(0);
    const carryOn = page.getByRole('button', { name: 'Choose another file' }).last();
    await carryOn.focus();
    await expect(carryOn).toBeFocused();
    expect(await carryOn.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
  });

  for (const [path, button] of [
    ['/compress-pdf', 'Compress and download'],
    ['/unlock-pdf', 'Remove protection and download'],
    ['/flatten-pdf', 'Flatten and download'],
  ] as const) {
    test(`compress-json-bomb.pdf on ${path}: the shared words, never the tool's own, no Repair link and no main button`, heldTagFor(path), async ({ page }) => {
      test.setTimeout(120_000);
      await open(page, path);
      await pick(page, 'compress-json-bomb.pdf');
      await expect(page.getByRole('heading', { name: tooMany('compress-json-bomb.pdf') })).toBeVisible({ timeout: 90000 });
      await expect(page.getByText(printAdvice, { exact: true })).toBeVisible();
      await expect(repairLink(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: button })).toHaveCount(0);
      // Within the tool: the text below it may name both.
      const tool = page.locator('astro-island:not([ssr])').first();
      await expect(tool.getByText('certificate')).toHaveCount(0);
      await expect(tool.getByText('cannot be flattened by this tool')).toHaveCount(0);
    });
  }

  test("compress-json-bomb.pdf on Fill a form: its own advice, never the advice to print, and no field list", heldTag('fill-pdf-form'), async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, '/fill-pdf-form');
    await pick(page, 'compress-json-bomb.pdf');
    await expect(page.getByRole('heading', { name: tooMany('compress-json-bomb.pdf') })).toBeVisible({ timeout: 90000 });
    await expect(page.getByText('Open it in a PDF reader to fill it in.', { exact: true })).toBeVisible();
    await expect(page.getByText(printAdvice, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Fields in this form' })).toHaveCount(0);
    await expect(repairLink(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fill in and download' })).toHaveCount(0);
  });

  test('compress-json-bomb.pdf on Merge PDF beside text.pdf: its row says so, and leaving it out lets the merge run', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, '/merge-pdf');
    await pick(page, ['text.pdf', 'compress-json-bomb.pdf']);
    await expect(page.getByRole('heading', { name: tooMany('compress-json-bomb.pdf') })).toBeVisible({ timeout: 90000 });
    await expect(page.getByText('Too many parts to check')).toBeVisible();
    await page.getByRole('button', { name: 'Leave this file out' }).last().click();
    await expect(page.getByRole('button', { name: 'Merge and download' })).toBeVisible();
  });

  test('compress-json-bomb.pdf on Repair PDF: turned away, never "no damage" @desktop', heldTag('repair-pdf'), async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, '/repair-pdf');
    await pick(page, 'compress-json-bomb.pdf');
    await expect(page.getByRole('heading', { name: tooMany('compress-json-bomb.pdf') })).toBeVisible({ timeout: 90000 });
    await expect(page.getByRole('button', { name: 'Repair and download' })).toHaveCount(0);
    await expect(page.getByText('This file has no damage this tool can find.')).toHaveCount(0);
    await expect(repairLink(page)).toHaveCount(0);
  });
});

test.describe('repaired, then used', () => {
  test('Repair PDF repairs page-tree-lies.pdf, and the download reads as ready with its four pages on Delete pages', heldTag('repair-pdf'), async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, '/repair-pdf');
    await pick(page, 'page-tree-lies.pdf');
    await expect(page.getByText('4 pages', { exact: false }).first()).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('page-tree-lies.pdf is damaged and cannot be read.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Repair and download' }).click();
    await expect(page.getByRole('heading', { name: 'Your repaired file is ready' })).toBeFocused({ timeout: 60000 });
    const downloading = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download' }).click();
    const repaired = new Uint8Array(readFileSync((await (await downloading).path())!));
    const shown = await pdfjsPages(repaired, drawingTools);
    expect('pages' in shown && shown.pages.map((each) => each.word)).toEqual(['one', 'two', 'three', 'four']);
    await open(page, '/delete-pdf-pages');
    await pick(page, asFile('page-tree-lies-repaired.pdf', repaired));
    await expect(page.locator('astro-island ol > li')).toHaveCount(4, { timeout: 60000 });
    await expect(page.getByText('4 pages', { exact: false }).first()).toBeVisible();
  });
});

test.describe('a linearization dictionary that lies', () => {
  /** The preview of page 2 of `file` on Edit PDF, as a data address drawn from its picture. */
  async function secondPreview(page: Page, file: ReturnType<typeof asFile>): Promise<string> {
    await open(page, '/edit-pdf');
    await pick(page, file);
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 60000 });
    await page.getByRole('textbox', { name: 'Page' }).fill('2');
    await page.getByRole('textbox', { name: 'Page' }).press('Enter');
    const picture = page.getByRole('img', { name: 'Page 2 of 4' });
    await expect(picture).toBeVisible({ timeout: 30000 });
    return picture.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d')!.drawImage(image, 0, 0);
      return canvas.toDataURL();
    });
  }

  test("Edit PDF previews qpdf's page 2, never the decoy page", heldTag('edit-pdf'), async ({ page }) => {
    test.setTimeout(120_000);
    const decoy = await secondPreview(page, asFile('linearized.pdf', craftedTrees.ready['linearized decoy']()));
    // The same pages without a linearization dictionary: page 2 draws "two".
    const plain = await secondPreview(page, asFile('plain.pdf', treeFile(flatFour())));
    expect(decoy).toBe(plain);
  });
});

test.describe('nothing is uploaded while a tree is checked', () => {
  for (const [path, toolId] of [['/delete-pdf-pages', 'delete-pdf-pages'], ['/edit-pdf', 'edit-pdf']] as const) {
    test(`${path}: the lying file and a ready file, under telling names, fetch only the listed files and send nothing of either`, heldTagFor(path), async ({ page, context, baseURL }) => {
      const consoleText: string[] = [];
      page.on('console', (message) => consoleText.push(message.text()));
      await open(page, path);
      const seen = watch(context, page);
      await pick(page, asFile('qz7lies.pdf', new Uint8Array(readFileSync(fixture('page-tree-lies.pdf')))));
      await expect(page.getByRole('heading', { name: 'qz7lies.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 60000 });
      await page.getByRole('button', { name: 'Choose another file' }).last().click();
      await pick(page, asFile('qz7ready.pdf', new Uint8Array(readFileSync(fixture('text.pdf')))));
      await expect(page.getByText('3 pages', { exact: false }).first()).toBeVisible({ timeout: 60000 });
      const secrets = ['qz7lies', 'qz7ready'];
      await headersRead(seen);
      expect(violations(seen, new URL(baseURL!).origin, secrets, toolFiles(toolId).all)).toEqual([]);
      const held = await traces(page, context);
      expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
      for (const secret of secrets) {
        expect(held.title).not.toContain(secret);
        expect(decodeURIComponent(held.address)).not.toContain(secret);
        for (const line of consoleText) expect(line).not.toContain(secret);
      }
    });
  }

  // PDF to JPG and PNG and PDF to text jobs now walk the page tree with qpdf first (owner, 7 Dec, "Accept").
  for (const [path, toolId] of [['/pdf-to-jpg', 'pdf-to-images'], ['/pdf-to-text', 'pdf-to-text']] as const) {
    test(`${path}: a job, which now walks the page tree with qpdf first, sends, keeps and logs nothing of the file`, heldTagFor(path), async ({ page, context, baseURL }) => {
      const consoleText: string[] = [];
      page.on('console', (message) => consoleText.push(message.text()));
      await open(page, path);
      const seen = watch(context, page);
      await pick(page, asFile('qz7job.pdf', new Uint8Array(readFileSync(fixture('text.pdf')))));
      const press = page.getByRole('button', { name: /and download$/ });
      await expect(press).toBeVisible({ timeout: 60000 });
      await press.click();
      await expect(page.getByRole('link', { name: 'Download' })).toBeVisible({ timeout: 60000 });
      await headersRead(seen);
      const secrets = ['qz7job'];
      expect(violations(seen, new URL(baseURL!).origin, secrets, toolFiles(toolId).all)).toEqual([]);
      const held = await traces(page, context);
      expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
      for (const secret of secrets) {
        expect(held.title).not.toContain(secret);
        expect(decodeURIComponent(held.address)).not.toContain(secret);
        for (const line of consoleText) expect(line).not.toContain(secret);
      }
    });
  }
});
