// The filter check at reading in a real browser (fix-filter-chains, tasks 4.1 and 4.2), in the phone and desktop
// projects (and Firefox in CI): on Compress PDF, a crafted file with two Flate layers in one stream (about 500 bytes
// holding 256 MiB of zeros), built here, is turned away as too many parts to check, with no Repair link and no main
// button; an ordinary file picked in its place reads as ready and the main button becomes available. Nothing of either
// file is sent, under telling names, and the page's and worker's consoles say nothing.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNothingStored, headersRead, violations, watch } from './no-upload';
import { repairLink } from './repair-link';
import { toolFiles } from './tool-files';
import { layeredZeros, streamFile } from '../unit/stream-filters-helpers';

const here = dirname(fileURLToPath(import.meta.url));
const tooMany = (name: string) => `${name} has too many parts inside for this tool to check.`;
const mainButton = (page: Page) => page.getByRole('button', { name: 'Compress and download' });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

const pick = (page: Page, name: string, bytes: Uint8Array) =>
  page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });

test.describe('the filter check at reading', () => {
  test('/compress-pdf: a two-layer stream is turned away with no Repair link and no main button, then an ordinary file is ready', async ({ page, context }) => {
    test.setTimeout(180_000);
    const consoleLines: string[] = [];
    page.on('console', (message) => consoleLines.push(message.text()));
    page.on('worker', (worker) => worker.on('console', (message) => consoleLines.push(message.text())));
    const crafted = streamFile('/Filter [/FlateDecode /FlateDecode]', layeredZeros().two);
    const ordinary = new Uint8Array(readFileSync(join(here, '../fixtures', 'text.pdf')));

    await open(page, '/compress-pdf');
    // Watched from the pick on, as every no-upload test is: the page's own loading is not the file's.
    const seen = watch(context, page);
    await pick(page, 'qz9layers.pdf', crafted);
    await expect(page.getByRole('heading', { name: tooMany('qz9layers.pdf') })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('qz9layers.pdf is damaged and cannot be read.')).toHaveCount(0);
    await expect(repairLink(page)).toHaveCount(0);
    await expect(mainButton(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Choose another file' }).last().click();
    await pick(page, 'qz9plain.pdf', ordinary);
    await expect(mainButton(page)).toBeVisible({ timeout: 60_000 });
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('heading', { name: tooMany('qz9layers.pdf') })).toHaveCount(0);

    await headersRead(seen);
    expect(violations(seen, new URL(page.url()).origin, ['qz9layers', 'qz9plain'], toolFiles('compress-pdf').all)).toEqual([]);
    expect(consoleLines).toEqual([]);
    await expectNothingStored(page, context);
  });
});
