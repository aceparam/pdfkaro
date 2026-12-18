// The re-pack count in a real browser (bound-stream-unpacking, tasks 5.1 and 5.2), in the phone and desktop projects
// (and Firefox in CI). On Rotate PDF, a file whose drawing is a Flate array over 256 MiB of zeros, built here, is turned
// away at reading as too many parts to check, with no Repair link and no main button; an ordinary file picked in its
// place reads as ready. On Compress PDF, a small file with a costly predictor stream is compressed without unpacking it
// again, and the result says first that some parts were left as they were. Nothing of either file is sent, under
// telling names, and the page's and worker's consoles say nothing.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { findPage, pageWords } from '../../src/tools/queries';
import { tools } from '../../src/tools/registry';
import { expect, test } from './fixtures';
import { expectNothingStored, headersRead, violations, watch } from './no-upload';
import { repairLink } from './repair-link';
import { flateArrayFile, predictorFile } from './repack-files';
import { toolFiles } from './tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const tooMany = (name: string) => `${name} has too many parts inside for this tool to check.`;
const compressEntry = findPage(tools, 'compress-pdf')!;
const compressWords = pageWords(compressEntry.tool, compressEntry.page)!;
const keptNote = compressWords.keptNote!;

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

const pick = (page: Page, name: string, bytes: Uint8Array) =>
  page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });

/** The page's and every worker's console lines. */
function consoleOf(page: Page): string[] {
  const lines: string[] = [];
  page.on('console', (message) => lines.push(message.text()));
  page.on('worker', (worker) => worker.on('console', (message) => lines.push(message.text())));
  return lines;
}

test.describe('the re-pack count', () => {
  test('/rotate-pdf: a Flate array over 256 MiB is turned away with no Repair link and no main button, then an ordinary file is ready', async ({ page, context }) => {
    test.setTimeout(180_000);
    const lines = consoleOf(page);
    const mainButton = page.getByRole('button', { name: 'Turn and download' });
    await open(page, '/rotate-pdf');
    const seen = watch(context, page);
    await pick(page, 'qz7array.pdf', flateArrayFile());
    await expect(page.getByRole('heading', { name: tooMany('qz7array.pdf') })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('qz7array.pdf is damaged and cannot be read.')).toHaveCount(0);
    await expect(repairLink(page)).toHaveCount(0);
    await expect(mainButton).toHaveCount(0);

    await page.getByRole('button', { name: 'Choose another file' }).last().click();
    await pick(page, 'qz7plain.pdf', new Uint8Array(readFileSync(join(here, '../fixtures', 'text.pdf'))));
    await expect(mainButton).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('heading', { name: tooMany('qz7array.pdf') })).toHaveCount(0);

    await headersRead(seen);
    expect(violations(seen, new URL(page.url()).origin, ['qz7array', 'qz7plain'], toolFiles('rotate-pdf').all)).toEqual([]);
    expect(lines).toEqual([]);
    await expectNothingStored(page, context);
  });

  test('/compress-pdf: a costly predictor stream is kept as it is, and the result says so first', async ({ page, context }) => {
    test.setTimeout(180_000);
    const lines = consoleOf(page);
    await open(page, '/compress-pdf');
    const seen = watch(context, page);
    await pick(page, 'qz7predictor.pdf', predictorFile());
    const mainButton = page.getByRole('button', { name: 'Compress and download' });
    await expect(mainButton).toBeVisible({ timeout: 60_000 });
    await mainButton.click();
    const result = page.locator('section', { has: page.getByRole('heading', { name: compressWords.doneHeading }) });
    await expect(result).toBeVisible({ timeout: 90_000 });
    // The kept note is the first of the result's notes, after the file's line.
    const notes = result.locator('p').filter({ hasText: /\S/ });
    const texts = await notes.allTextContents();
    const keptAt = texts.indexOf(keptNote);
    expect(keptAt).toBeGreaterThanOrEqual(0);
    for (const note of compressWords.resultNotes) expect(texts.indexOf(note)).toBeGreaterThan(keptAt);

    await headersRead(seen);
    expect(violations(seen, new URL(page.url()).origin, ['qz7predictor'], toolFiles('compress-pdf').all)).toEqual([]);
    expect(lines).toEqual([]);
    await expectNothingStored(page, context);
  });
});
