// Scan to PDF in a real browser, at a phone width and a desktop width (add-picture-tools, design decision 4): the camera
// picker, several photos in order, black and white pages, a file it cannot use, and the promise that nothing about a
// photo leaves the device. A held tool, so it runs against the full test build only.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import type { Page } from '@playwright/test';
import { createQpdf } from '../../src/engines/qpdf';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { headersRead, traces, violations, watch } from './no-upload';
import { heldTag } from './pages';
import { toolFiles } from './tool-files';

const require = createRequire(import.meta.url);
const photo = (name: string, from: string) => ({ name, mimeType: from.endsWith('.png') ? 'image/png' : 'image/jpeg', buffer: readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../fixtures/pictures', from)) });
const cameraInput = (page: Page) => page.locator('input[type=file][capture]');
const picker = (page: Page) => page.locator('input[type=file]:not([capture])').first();
const items = (page: Page) => page.locator('astro-island ol > li');
const steps = ['Compress PDF', 'Merge PDF', 'Add page numbers'];

async function open(page: Page) {
  await page.goto('/scan-to-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

async function convertAndDownload(page: Page, atResult?: () => Promise<void>) {
  await page.getByRole('button', { name: 'Convert and download' }).click();
  await expect(page.getByRole('heading', { name: 'Your PDF is ready' })).toBeVisible();
  await atResult?.();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download' }).click()]);
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync((await download.path())!)) };
}

/** Each page's image's dictionary, once qpdf has found nothing wrong with the file. */
async function images(bytes: Uint8Array): Promise<string[]> {
  const qpdf = await createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
  qpdf.write('/r.pdf', bytes);
  expect(qpdf.call(['--check', '/r.pdf']).code).toBe(0);
  return (await PDFDocument.load(bytes)).getPages().map((page) => {
    const named = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
    return (named.lookup(named.keys()[0]!) as PDFRawStream).dict.toString();
  });
}

test.describe('Scan to PDF', heldTag('scan-to-pdf'), () => {
  test('photos from the camera picker and the ordinary one become black and white pages, in the order set, with nothing uploaded', async ({ page, context, baseURL }) => {
    const consoleText: string[] = [];
    page.on('console', (message) => consoleText.push(message.text()));
    await open(page);
    // The input that asks a phone for its back camera, one photo at a time, beside the ordinary one.
    await expect(cameraInput(page)).toHaveAttribute('capture', 'environment');
    await expect(cameraInput(page)).toHaveAttribute('accept', 'image/jpeg,image/png');
    await expect(cameraInput(page)).not.toHaveAttribute('multiple', /.*/);
    const seen = watch(context, page);
    await cameraInput(page).setInputFiles(photo('qz7letter.jpg', 'details.jpg'));
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).filter({ hasText: 'Getting ready' })).toHaveCount(0);
    // More photos: the camera again, then a picture already taken. Adding one leaves focus with the list, not the choice.
    await cameraInput(page).setInputFiles(photo('zx9page.jpg', 'turn-6.jpg'));
    await expect(items(page)).toHaveCount(2);
    await picker(page).setInputFiles([photo('kv3receipt.png', 'small.png')]);
    await expect(items(page)).toHaveCount(3);
    await expect(items(page).filter({ hasText: 'Getting ready' })).toHaveCount(0);
    expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type)).not.toBe('radio');
    await expect(page.locator('astro-island ol img')).toHaveCount(3, { timeout: 20000 });
    await page.getByRole('button', { name: 'Move kv3receipt.png up' }).click();
    await expect(page.getByLabel('As taken, in colour')).toBeChecked();
    await page.getByLabel('Black and white, for pages of text').check();
    const { name, bytes } = await convertAndDownload(page, () => expectNextSteps(page, steps));
    expect(name).toBe('qz7letter.pdf');
    const made = await images(bytes);
    expect(made).toHaveLength(3);
    for (const image of made) expect(image).toContain('/BitsPerComponent 1');
    // small.png was moved to the middle: its size is the one in the middle.
    expect(made[1]).toContain(`/Width ${readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../fixtures/pictures/small.png')).readUInt32BE(16)}\n`);

    const secrets = ['qz7letter', 'zx9page', 'kv3receipt', 'SECRET-CAMERA-MAKE', 'SECRET-CAMERA-MODEL', 'SECRET-GPS-PLACE'];
    await headersRead(seen);
    await expectNextStepAddresses(page, secrets, steps);
    expect(violations(seen, new URL(baseURL!).origin, secrets, toolFiles('scan-to-pdf').all)).toEqual([]);
    const held = await traces(page, context);
    expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
    for (const secret of secrets) {
      expect(held.title).not.toContain(secret);
      expect(Buffer.from(bytes).toString('latin1')).not.toContain(secret);
      for (const line of consoleText) expect(line).not.toContain(secret);
    }
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(page.locator('main')).not.toContainText('qz7letter');
  });

  test('puts photos in as taken when nothing is changed, and turns away files it cannot use', async ({ page }) => {
    await open(page);
    await picker(page).setInputFiles([photo('letter.jpg', 'details.jpg'), photo('torn.jpg', 'broken.jpg')]);
    await expect(page.getByRole('heading', { name: /torn\.jpg/ })).toBeVisible();
    await page.getByRole('button', { name: 'Leave this file out' }).click();
    await picker(page).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') });
    await expect(page.getByText('To add a picture of another kind, save it as a JPG or PNG first.').first()).toBeAttached();
    await expect(items(page)).toHaveCount(1);
    const { name, bytes } = await convertAndDownload(page);
    expect(name).toBe('letter.pdf');
    expect((await images(bytes))[0]).toContain('/DCTDecode');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('shows “Take a photo” on a touch screen, and leaves it out on a computer without one', async ({ browser, baseURL }) => {
    for (const hasTouch of [true, false]) {
      const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 }, hasTouch });
      const page = await context.newPage();
      await open(page);
      const label = page.locator('label', { hasText: 'Take a photo' });
      if (hasTouch) {
        await expect(label).toBeVisible();
        expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      } else await expect(label).toBeHidden();
      await expect(page.locator('label', { hasText: 'Choose pictures' })).toBeVisible();
      await context.close();
    }
  });
});
