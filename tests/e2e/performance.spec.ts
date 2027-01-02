// Timing checks that the page never blocks for more than 100 ms. They run in a
// project of their own, after every other test has finished (see
// playwright.config.ts): a long task is measured in wall-clock time, so other
// tests' browsers sharing the machine would make the page look slower than it is.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { heldTag, heldTagFor } from './pages';
import { damagedCopy } from '../unit/repair-helpers';
import { fieldsFile } from '../unit/flatten-files';
import { sharedXObjectPdf } from '../unit/extract-hostile-helpers';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { emojiLimitForm, madeFile, manyFields } from './fill-files';

const here = dirname(fileURLToPath(import.meta.url));
const cells = (page: Page) => page.locator('astro-island ol > li');

test('Split PDF: listing and scrolling the 500-page file blocks the page for no more than 100 ms at a time', async ({ page }) => {
  await page.goto('/split-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(cells(page)).toHaveCount(500, { timeout: 30000 });
  await cells(page).nth(250).scrollIntoViewIfNeeded();
  await cells(page).last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Rotate PDF: turning every page, with 500 and then 1,000 drawn, blocks a CPU slowed four times for no more than 100 ms', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
  test.setTimeout(240_000);
  const { execFileSync } = await import('node:child_process');
  const { existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = join(tmpdir(), 'pdfkaro-many-pages.pdf');
  if (!existsSync(path)) execFileSync(process.execPath, [join(here, '../fixtures/make-many-pages.mjs'), tmpdir()], { stdio: 'ignore' });
  await page.goto('/rotate-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.locator('input[type=file]').first().setInputFiles(path);
  await expect(cells(page)).toHaveCount(500, { timeout: 120000 });
  // Let the grid finish drawing before the CPU is slowed and the presses measured.
  await page.waitForTimeout(2000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const measure = async () => {
    await page.evaluate(() => {
      const long: number[] = [];
      (window as unknown as { longTasks: number[] }).longTasks = long;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) long.push(entry.duration);
      }).observe({ type: 'longtask', buffered: false });
    });
    await page.getByRole('button', { name: 'Turn every page right' }).click();
    await page.waitForTimeout(1500);
    return page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.filter((duration) => duration > 100));
  };
  expect(await measure()).toEqual([]);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.getByRole('button', { name: 'Show pages 501 to 1,000' }).click();
  await expect(cells(page)).toHaveCount(1000);
  await page.waitForTimeout(2000);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  expect(await measure()).toEqual([]);
});

test('Compress PDF: compressing the three scans blocks the page for no more than 100 ms at a time', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/compress-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/compress-scans.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.getByRole('button', { name: 'Compress and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your compressed file is ready' })).toBeFocused({ timeout: 90000 });
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('PDF to PNG: listing and converting the 500-page file blocks the page for no more than 100 ms at a time', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/pdf-to-png');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole('button', { name: 'Convert to PNG and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your download is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('500 files');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('PDF to JPG: listing and converting the 500-page file blocks the page for no more than 100 ms at a time', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/pdf-to-jpg');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole('button', { name: 'Convert to JPG and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your download is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('500 files');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Extract pages: listing, scrolling, taking pages and extracting from the 500-page file block the page for no more than 100 ms at a time', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/extract-pdf-pages');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(cells(page)).toHaveCount(500, { timeout: 30000 });
  for (const n of [1, 250, 500]) {
    const take = page.getByRole('button', { name: `Take page ${n}`, exact: true });
    await take.scrollIntoViewIfNeeded();
    await take.click();
    await expect(take).toHaveAttribute('aria-pressed', 'true');
  }
  await page.getByRole('button', { name: 'Extract and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your new file is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('3 pages');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Extract images: 1,000 pictures on 10,000 pages, extracted and zipped, block the page for no more than 100 ms at a time', heldTag('extract-images'), async ({ page }) => {
  test.setTimeout(240_000);
  const path = join(tmpdir(), 'pdfkaro-extract-1000-pictures.pdf');
  if (!existsSync(path)) writeFileSync(path, sharedXObjectPdf(10_000, 1000, 1000, { listed: false }));
  await page.goto('/extract-images-from-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(path);
  await expect(page.getByRole('button', { name: 'Extract images and download' })).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60000 });
  await page.getByRole('button', { name: 'Extract images and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your download is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('1000 files');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('PDF to text: listing and converting the 500-page file blocks the page for no more than 100 ms at a time', heldTag('pdf-to-text'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/pdf-to-text');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole('button', { name: 'Convert to text and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your text file is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('pages-500.txt');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

/** Runs one converter of Office files on a long file and returns the page's tasks over 100 ms (add-office-to-pdf, add-pdf-to-office). */
async function convertLong(page: Page, path: string, button: string, done: string, file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<number[]> {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(file);
  const main = page.getByRole('button', { name: button });
  await expect(main).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
  await main.click();
  await expect(page.getByRole('heading', { name: done })).toBeFocused({ timeout: 200_000 });
  await page.waitForTimeout(500);
  return (await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks)).filter((duration) => duration > 100);
}

test('Word to PDF: converting a document of 60,000 paragraphs blocks the page for no more than 100 ms at a time', heldTag('word-to-pdf'), async ({ page }) => {
  test.setTimeout(240_000);
  const all = unzipSync(new Uint8Array(readFileSync(join(here, '../fixtures/office/document.docx'))));
  all['word/document.xml'] = strToU8(strFromU8(all['word/document.xml']!).replace('<w:body>', `<w:body>${'<w:p><w:r><w:t>Words on a line of their own, हिन्दी too</w:t></w:r></w:p>'.repeat(60_000)}`));
  const file = { name: 'long.docx', mimeType: '', buffer: Buffer.from(zipSync(all, { level: 1 })) };
  expect(await convertLong(page, '/word-to-pdf', 'Convert to PDF and download', 'Your PDF is ready', file)).toEqual([]);
});

test('PDF to Word: converting the 500-page file blocks the page for no more than 100 ms at a time', heldTag('pdf-to-word'), async ({ page }) => {
  test.setTimeout(240_000);
  expect(await convertLong(page, '/pdf-to-word', 'Convert to Word and download', 'Your Word document is ready', join(here, '../fixtures/pages-500.pdf'))).toEqual([]);
});

test('OCR: listing a 3-page scan and reading it blocks the page for no more than 100 ms at a time', heldTag('ocr-pdf'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/ocr-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/ocr/scan.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole('button', { name: 'Read the pages and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your searchable file is ready' })).toBeFocused({ timeout: 200000 });
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Sign PDF: drawing a signature with the mouse blocks a CPU slowed four times for no more than 100 ms', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
  await page.goto('/sign-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/text.pdf'));
  await expect(page.getByRole('radio', { name: 'Draw it', exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByRole('radio', { name: 'Draw it', exact: true }).check();
  const pad = page.getByRole('img', { name: 'Draw your signature' });
  await pad.scrollIntoViewIfNeeded();
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.waitForTimeout(1000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  const box = (await pad.boundingBox())!;
  // Ten strokes, each a loop of many small moves, as a signature is written.
  for (let stroke = 0; stroke < 10; stroke++) {
    await page.mouse.move(box.x + box.width * (0.05 + stroke * 0.09), box.y + box.height * 0.5);
    await page.mouse.down();
    for (let n = 1; n <= 40; n++) {
      const angle = (n / 40) * Math.PI * 2;
      await page.mouse.move(box.x + box.width * (0.05 + stroke * 0.09 + 0.04 * Math.sin(angle)), box.y + box.height * (0.5 - 0.35 * Math.sin(angle * 0.5) * Math.cos(angle)));
    }
    await page.mouse.up();
  }
  await page.getByRole('button', { name: 'Clear the drawing' }).click();
  await page.waitForTimeout(1000);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Crop PDF: listing and cropping the 500-page file blocks the page for no more than 100 ms at a time', heldTag('crop-pdf'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/crop-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole('button', { name: 'Crop and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your cropped file is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('500 pages');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Resize pages: listing and resizing the 500-page file blocks the page for no more than 100 ms at a time', heldTag('resize-pdf'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/resize-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  // pages-500.pdf is A4, so Letter is chosen for every page to be resized.
  await page.getByRole('radio', { name: 'Letter, 8.5 by 11 inches', exact: true }).check();
  await page.getByRole('button', { name: 'Resize and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your resized file is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('500 pages');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Grayscale PDF: listing and converting the 500-page file blocks the page for no more than 100 ms at a time', heldTag('grayscale-pdf'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/grayscale-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/pages-500.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  await page.getByRole('button', { name: 'Convert to grayscale and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your grayscale file is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('500 pages');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Compress to a target size: listing and compressing a scans file on the 200 KB page blocks the page for no more than 100 ms at a time', heldTag('compress-to-target'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/compress-pdf-to-200kb');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/compress-scans.pdf'));
  await expect(page.locator('astro-island ol > li img')).toHaveCount(1, { timeout: 30000 });
  const main = page.getByRole('button', { name: 'Compress to 200 KB and download' });
  await expect(main).not.toHaveAttribute('aria-disabled', 'true');
  await main.click();
  await expect(page.getByRole('heading', { name: 'Your file is now 200 KB or smaller' })).toBeFocused({ timeout: 200000 });
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Repair PDF: reading and repairing a damaged 500-page file blocks the page for no more than 100 ms at a time', heldTag('repair-pdf'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/repair-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  // pages-500.pdf with its startxref pointing into its first object: qpdf cannot read it, so the pre-pass and pdf-lib do.
  const damaged = damagedCopy(new Uint8Array(readFileSync(join(here, '../fixtures/pages-500.pdf'))));
  await page.locator('input[type=file]').first().setInputFiles({ name: 'pages-500-damaged.pdf', mimeType: 'application/pdf', buffer: Buffer.from(damaged) });
  await expect(page.locator('astro-island ol > li')).toContainText('500 pages', { timeout: 60000 });
  await page.getByRole('button', { name: 'Repair and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your repaired file is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('500 pages');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

test('Flatten PDF: flattening a 500-page file of 50 fields a page blocks the page for no more than 100 ms at a time', heldTag('flatten-pdf'), async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/flatten-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  // Written to disk first: handing Playwright a 4.9 MB buffer decodes it inside the page in one long task of its own.
  const path = join(tmpdir(), 'pdfkaro-flatten-fields-500.pdf');
  if (!existsSync(path)) writeFileSync(path, fieldsFile(500, 50));
  await page.locator('input[type=file]').first().setInputFiles(path);
  await expect(page.locator('astro-island ol > li')).toContainText('500 pages', { timeout: 60000 });
  await page.getByRole('button', { name: 'Flatten and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your flattened file is ready' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('astro-island section')).toContainText('500 pages');
  await page.waitForTimeout(500);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  expect(long.filter((duration) => duration > 100)).toEqual([]);
});

/** Starts recording the page's long tasks from now on. */
async function recordLongTasks(page: Page): Promise<void> {
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
}
const longOnes = async (page: Page) => {
  const all = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
  // The longest task, recorded on the test so a run's report says how close it came (Fill a form, task 6.3).
  test.info().annotations.push({ type: 'longest task (ms)', description: String(Math.round(Math.max(0, ...all))) });
  return all.filter((duration) => duration > 100);
};

test('Fill a form: a 2,000-field form blocks a CPU slowed four times for no more than 100 ms at a time', heldTag('fill-pdf-form'), async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
  test.setTimeout(400_000);
  // Written to disk first, so Playwright does not decode a buffer inside the page.
  const path = await madeFile('pdfkaro-fill-2000-fields-v1.pdf', () => manyFields(2000));
  await page.goto('/fill-pdf-form');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await recordLongTasks(page);
  await page.locator('input[type=file]').first().setInputFiles(path);
  await expect(page.getByRole('heading', { name: 'Fields in this form' })).toBeFocused({ timeout: 200000 });
  await expect(page.locator('input[type=text]')).toHaveCount(200);
  await page.getByRole('button', { name: 'Show the next 200 fields' }).click();
  await expect(page.locator('input[type=text]')).toHaveCount(400);
  const field = page.getByLabel('f1', { exact: true });
  // Typing: a few letters, then answers at the field's limit, one past it and twice past it, then a pasted megabyte.
  await field.pressSequentially('Typed');
  for (const length of [1000, 1001, 2000]) {
    await field.fill('a'.repeat(length));
    await page.waitForTimeout(200);
  }
  await expect(page.getByText('This answer has 2,000 characters. Use 1,000 or fewer.')).toBeVisible();
  // The pasted megabyte is set by the field's own setter with one input event, so only our code is timed; Playwright's
  // fill would time the browser's own text insertion too (1,070 to 1,202 ms and 394 to 428 ms measured, which the
  // owner's "Our code only" of 30 Nov 2026 leaves out).
  await field.evaluate((input: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'b'.repeat(1_000_000));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.getByText('This answer has 1,000,000 characters. Use 1,000 or fewer.')).toBeVisible({ timeout: 60000 });
  // Back to a short answer the same way: Playwright's fill would also time the browser deleting the megabyte.
  await field.evaluate((input: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Answer');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Fill in and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your filled-in form is ready' })).toBeFocused({ timeout: 300000 });
  await page.waitForTimeout(500);
  expect(await longOnes(page)).toEqual([]);
});

test('Fill a form: a form at the page check’s limits, every word emoji, blocks a CPU slowed four times for no more than 100 ms at a time', heldTag('fill-pdf-form'), async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
  test.setTimeout(400_000);
  const path = await madeFile('pdfkaro-fill-emoji-limits-v1.pdf', emojiLimitForm);
  await page.goto('/fill-pdf-form');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await recordLongTasks(page);
  await page.locator('input[type=file]').first().setInputFiles(path);
  await expect(page.getByRole('heading', { name: 'Fields in this form' })).toBeFocused({ timeout: 300000 });
  await page.waitForTimeout(500);
  expect(await longOnes(page)).toEqual([]);
});

/** A folder in the system's temporary folder, made once. Files are written to disk so Playwright does not decode buffers inside the page. */
async function webpTiffFolder(): Promise<string> {
  const { mkdirSync } = await import('node:fs');
  const folder = join(tmpdir(), 'pdfkaro-webp-tiff-many');
  mkdirSync(folder, { recursive: true });
  return folder;
}

/** Long tasks with their start, recorded from now on; a capture-phase `change` listener sets a performance mark at each pick's handler. */
async function watchLongTasks(page: Page): Promise<void> {
  await page.evaluate(() => {
    const long: { start: number; duration: number }[] = [];
    (window as unknown as { longTasks: typeof long }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push({ start: entry.startTime, duration: entry.duration });
    }).observe({ type: 'longtask', buffered: false });
    window.addEventListener('change', () => performance.mark('pick-change'), true);
  });
}

/** Opens a picture page with the CPU slowed four times and long tasks watched. */
async function openSlowed(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await watchLongTasks(page);
  return cdp;
}

/** Converts what is listed and waits for the result. */
async function convert(page: Page) {
  await expect(cells(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 300000 });
  await page.getByRole('button', { name: 'Convert and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your PDF is ready' })).toBeFocused({ timeout: 500000 });
  await page.waitForTimeout(500);
}

type Task = { start: number; duration: number };
/** Records the worst long task a test saw, for the report (no assertion of its own). */
const noteWorst = (durations: number[]) => test.info().annotations.push({ type: 'worst long task (ms)', description: String(Math.max(0, ...durations.map(Math.round))) });
/** Records every long task with its start, and the picks' change marks, so a failure can be placed against them. */
const noteTasks = (tasks: Task[], marks: number[] = []) =>
  test.info().annotations.push({ type: 'long tasks (start+duration ms) and change marks', description: JSON.stringify({ tasks: tasks.map((task) => [Math.round(task.start), Math.round(task.duration)]), marks: marks.map(Math.round) }) });
const marksOf = (page: Page) => page.evaluate(() => performance.getEntriesByName('pick-change').map((entry) => entry.startTime));

/**
 * The page's own long tasks under the owner's rule (30 Nov 2026, "Our code only"): each task counts from the later of
 * its start and the latest pick's change mark before its end; tasks ending before the first mark are not counted. The
 * part of a task before a mark is the browser's own handling of that pick, recorded apart and not counted.
 */
function ownTasks(tasks: Task[], marks: number[]): number[] {
  const sorted = [...marks].sort((a, b) => a - b);
  return tasks.flatMap((task) => {
    const end = task.start + task.duration;
    const mark = sorted.filter((each) => each <= end).pop();
    return mark === undefined ? [] : [Math.round(end - Math.max(task.start, mark))];
  });
}

/** The browser's task holding each change mark, whole: recorded, not asserted. */
const pickTasks = (tasks: Task[], marks: number[]) => marks.map((mark) => Math.round(tasks.find((task) => task.start <= mark && task.start + task.duration >= mark)?.duration ?? 0));
const tasksOf = (page: Page) => page.evaluate(() => (window as unknown as { longTasks: Task[] }).longTasks);

/** 200 pictures for a page: the four WebP and TIFF kinds in turn, or one JPG. */
async function twoHundred(kind: 'webp-tiff' | 'jpg'): Promise<string[]> {
  const folder = await webpTiffFolder();
  const kinds = kind === 'jpg' ? ['../pictures/tall.jpg'] : ['lossy.webp', 'lossless.webp', 'g4.tif', 'lzw.tif'];
  return Array.from({ length: 200 }, (_, index) => {
    const source = kinds[index % kinds.length]!;
    const path = join(folder, `${kind}-${String(index).padStart(3, '0')}.${source.split('.').pop()}`);
    if (!existsSync(path)) writeFileSync(path, readFileSync(join(here, '../fixtures/webp-tiff', source)));
    return path;
  });
}

test('WebP and TIFF to PDF: listing and converting a 20,001-page TIFF blocks a CPU slowed four times for no more than 100 ms', heldTag('webp-tiff-to-pdf'), async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
  test.setTimeout(600_000);
  const { buildTiff, plainEntries } = await import('../unit/tiff-helpers');
  const long = join(await webpTiffFolder(), 'pages-20001.tif');
  if (!existsSync(long)) writeFileSync(long, buildTiff(Array.from({ length: 20_001 }, () => ({ entries: plainEntries(2, 2), strips: [new Uint8Array(4)] }))));
  const cdp = await openSlowed(page, '/tiff-to-pdf');
  await page.locator('input[type=file]').first().setInputFiles([long]);
  await expect(cells(page)).toHaveCount(1, { timeout: 300000 });
  await expect(page.getByRole('heading', { name: 'pages-20001.tif has more than 20,000 pages' })).toBeVisible({ timeout: 300000 });
  await convert(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const tasks = await tasksOf(page);
  const durations = tasks.map((task) => task.duration);
  noteWorst(durations);
  noteTasks(tasks, await marksOf(page));
  expect(durations.filter((duration) => duration > 100)).toEqual([]);
});

// The shared listing step (design decision 17), on this tool's page and on Image to PDF's, which shares it.
//
// Measured in Chromium at CPU ×4, a bare <input type=file multiple> on a page with no code of ours makes a long task
// of 141 to 158 ms for 200 files given at once (59 to 80 ms for 100, none for 50), starting about 143 ms before
// `change` fires. That task is the browser's own handling of the pick, not the tool's: by the owner's decision of
// 30 Nov 2026 ("Our code only") it is recorded and not counted, so both checks count from each pick's `change`
// handler onward (`ownTasks`).
for (const [path, kind] of [
  ['/tiff-to-pdf', 'webp-tiff'],
  ['/jpg-to-pdf', 'jpg'],
] as const) {
  test(`${path}: 200 pictures as two picks of 100 block a CPU slowed four times for no more than 100 ms from each change handler on`, heldTagFor(path), async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
    test.setTimeout(600_000);
    const files = await twoHundred(kind);
    const cdp = await openSlowed(page, path);
    await page.locator('input[type=file]').first().setInputFiles(files.slice(0, 100));
    await expect(cells(page)).toHaveCount(100, { timeout: 300000 });
    await expect(cells(page).filter({ hasText: 'Getting ready' })).toHaveCount(0, { timeout: 300000 });
    await page.locator('input[type=file]').last().setInputFiles(files.slice(100));
    await expect(cells(page)).toHaveCount(200, { timeout: 300000 });
    await convert(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const tasks = await tasksOf(page);
    const marks = await marksOf(page);
    expect(marks).toHaveLength(2);
    const own = ownTasks(tasks, marks);
    noteWorst(own);
    noteTasks(tasks, marks);
    test.info().annotations.push({ type: "browser's pick tasks (ms, not asserted)", description: pickTasks(tasks, marks).join(', ') });
    expect(own.filter((duration) => duration > 100)).toEqual([]);
  });

  test(`${path}: 200 pictures in one pick block a CPU slowed four times for no more than 100 ms from the change handler on`, heldTagFor(path), async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
    test.setTimeout(600_000);
    const files = await twoHundred(kind);
    const cdp = await openSlowed(page, path);
    await page.locator('input[type=file]').first().setInputFiles(files);
    await expect(cells(page)).toHaveCount(200, { timeout: 300000 });
    await convert(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const tasks = await tasksOf(page);
    const marks = await marksOf(page);
    expect(marks).toHaveLength(1);
    const own = ownTasks(tasks, marks);
    noteWorst(own);
    noteTasks(tasks, marks);
    test.info().annotations.push({ type: "browser's pick tasks (ms, not asserted)", description: pickTasks(tasks, marks).join(', ') });
    expect(own.filter((duration) => duration > 100)).toEqual([]);
  });
}

test('Edit PDF: with 100 items on a page, dragging a box for two seconds and typing 200 characters block a CPU slowed four times for no more than 100 ms (add-edit-pdf)', heldTag('edit-pdf'), async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU slowing is a Chromium feature');
  test.setTimeout(240_000);
  await page.goto('/edit-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../fixtures/text.pdf'));
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 60000 });
  const kind = page.getByRole('combobox', { name: 'What to add' });
  const add = page.getByRole('button', { name: 'Add to this page' });
  // 99 items of the four kinds that hold no words, then one text: 100 in all, the most.
  const kinds = ['whiteout', 'highlight', 'rectangle', 'line'] as const;
  for (let n = 1; n <= 99; n += 1) {
    await kind.selectOption(kinds[n % kinds.length]!);
    await add.click();
    await expect(page.locator('.pp-box')).toHaveCount(n);
  }
  await kind.selectOption('text');
  await add.click();
  await expect(page.getByText('100 items on this page, 100 items in all.')).toBeVisible();
  const words = page.getByRole('textbox', { name: 'Words' });
  await expect(words).toBeFocused();
  const box = page.locator('.pp-box').last();
  await box.scrollIntoViewIfNeeded();
  const area = (await box.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // About two seconds of pointer moves on the chosen text's box, back and forth, as a hand would make them.
  const start = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 0; i < 120; i += 1) {
    const phase = (i / 120) * Math.PI * 4;
    await page.mouse.move(start.x + Math.sin(phase) * 60, start.y + Math.cos(phase) * 40);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await words.focus();
  const typed = 'Paid in full, thanks. '.repeat(10).slice(0, 200);
  await page.keyboard.type(typed);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(words).toHaveValue(typed);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.filter((duration) => duration > 100));
  expect(long).toEqual([]);
});
