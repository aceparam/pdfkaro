// The shared PNG step in a real browser (bound-png-embedding, task 6.1), in Chromium and Firefox, on the published pages:
// a plain PNG whose unpacked data passes 128 KiB is passed through with its own data, through the browser's decompressor,
// and its PDF's Flate streams read strictly; the same PNG with a byte after its zlib stream falls back to decoding and
// also gives a PDF that reads strictly; and on a PDF tool page, a PDF whose object stream unpacks past 128 KiB still reads
// as it did, so the step's copy of `unpack` and the listing estimate's agree past the decompressor's first output.

import { readFileSync } from 'node:fs';
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { variedRgbPng } from './png-files';
import { buildPdf } from '../unit/listing-estimate-helpers';
import { strictPdf } from '../unit/strict-flate';

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

const items = (page: Page) => page.locator('astro-island ol > li');

async function convert(page: Page, name: string, buffer: Buffer): Promise<Uint8Array> {
  await open(page, '/png-to-pdf');
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'image/png', buffer });
  await expect(items(page).first()).toBeVisible();
  await expect(items(page).filter({ hasText: 'Getting ready' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Convert and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your PDF is ready' })).toBeVisible({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download' }).click()]);
  return new Uint8Array(readFileSync((await download.path())!));
}

/** The one image stream's predictor, or undefined when it has none (decoded by pdf-lib). */
async function predictor(pdf: Uint8Array): Promise<number | undefined> {
  const doc = await PDFDocument.load(pdf);
  const found: PDFRawStream[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) found.push(object);
  }
  expect(found).toHaveLength(1);
  const parms = found[0]!.dict.lookupMaybe(PDFName.of('DecodeParms'), PDFDict);
  return parms?.lookupMaybe(PDFName.of('Predictor'), PDFNumber)?.asNumber();
}

test.describe('the shared PNG step in the browser @desktop', () => {
  // 200 × 300 RGB: 180,300 bytes unpacked, past the decompressor's first 128 KiB of output.
  const width = 200;
  const height = 300;

  test('a plain PNG past 128 KiB unpacked is passed through, and its PDF reads strictly', async ({ page }) => {
    const pdf = await convert(page, 'plain.png', variedRgbPng(width, height));
    expect(await predictor(pdf)).toBe(15);
    const strict = await strictPdf(pdf);
    expect(strict.refused).toBe(0);
    expect(strict.streams).toBeGreaterThan(0);
  });

  test('the same PNG with a byte after its zlib stream falls back to decoding, and its PDF reads strictly', async ({ page }) => {
    const pdf = await convert(page, 'junk.png', variedRgbPng(width, height, true));
    expect(await predictor(pdf)).toBeUndefined();
    expect((await strictPdf(pdf)).refused).toBe(0);
  });

  test('on a PDF tool page, a PDF whose object stream unpacks past 128 KiB reads as before', async ({ page }) => {
    // One object stream holding a 300,000-byte string.
    const pdf = Buffer.from(buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `(${'x'.repeat(300_000)})` }] }] }] }));
    await open(page, '/merge-pdf');
    await page.locator('input[type=file]').first().setInputFiles({ name: 'packed.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(items(page).first()).toContainText('1 page', { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: /packed\.pdf/ })).toHaveCount(0);
  });
});
