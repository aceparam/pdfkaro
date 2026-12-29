// PDF.js in an older browser (add-picture-tools, design decision 1). Safari before 17, 17.4, 18, 18.2, 18.4 and 26.2 has
// none, or only some, of the built-ins PDF.js calls. Each test takes them all away at the first line of every worker the
// page starts, the tool worker and PDF.js's own, and the built site must still draw, convert and read as usual.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BrowserContext, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { expect, test } from './fixtures';

const fixture = (name: string) => join(import.meta.dirname, '../fixtures', name);

/** Takes the built-ins away, and leaves a mark saying that it ran and what was still there. */
const older = `{
  const steps = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
  const gone = [
    [Promise, 'withResolvers'], [Promise, 'try'],
    [Map.prototype, 'getOrInsert'], [Map.prototype, 'getOrInsertComputed'],
    [WeakMap.prototype, 'getOrInsert'], [WeakMap.prototype, 'getOrInsertComputed'],
    ...['intersection', 'union', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom'].map((name) => [Set.prototype, name]),
    [Math, 'sumPrecise'], [Math, 'f16round'], [URL, 'parse'], [URL, 'canParse'],
    ...['transfer', 'transferToFixedLength', 'resize'].map((name) => [ArrayBuffer.prototype, name]),
    ...['toHex', 'toBase64', 'setFromHex', 'setFromBase64'].map((name) => [Uint8Array.prototype, name]),
    [Uint8Array, 'fromHex'], [Uint8Array, 'fromBase64'],
    ...['toArray', 'forEach', 'some', 'every', 'find', 'map', 'filter', 'take', 'drop', 'flatMap', 'reduce'].map((name) => [steps, name]),
    [Object, 'groupBy'], [Map, 'groupBy'], [AbortSignal, 'any'], [ReadableStream.prototype, Symbol.asyncIterator], [ReadableStream.prototype, 'values'],
    [globalThis, 'Iterator'], [globalThis, 'ImageDecoder'],
  ];
  for (const [from, name] of gone) delete from[name];
  console.log('older browser: ' + gone.filter(([from, name]) => name in from).length + ' left');
}
`;

/** Serves both worker files with the lines above first, and counts the workers that ran them. */
async function useOlderBrowser(context: BrowserContext, page: Page, more = '') {
  await context.route(/\/_astro\/(tool\.worker|pdf\.worker)[^/]*\.m?js$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: more + older + (await response.text()) });
  });
  const said: string[] = [];
  const failed: string[] = [];
  page.on('worker', (worker) =>
    worker.on('console', (message) => {
      if (message.text().startsWith('older browser: ')) said.push(message.text());
      else if (/not a function|is not defined|undefined/.test(message.text())) failed.push(message.text());
    }),
  );
  return { said, failed };
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

test('page previews are drawn in an older browser', async ({ page, context }) => {
  // Without Float16Array (Safari 18.2) PDF.js asks first and keeps its lines in a longer kind of number, so a pixel at an
  // edge can differ: it is taken away here, and left in below, where pictures are compared byte for byte.
  const seen = await useOlderBrowser(context, page, 'delete globalThis.Float16Array;\n');
  await open(page, '/rotate-pdf');
  await page.locator('input[type=file]').first().setInputFiles(fixture('text.pdf'));
  const previews = page.locator('astro-island ol img');
  await expect(previews.first()).toBeVisible({ timeout: 30_000 });
  // A page with a picture that is mostly ink would be a drawing gone wrong; a blank one, a page not drawn.
  const dark = await previews.first().evaluate((image: HTMLImageElement) => {
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let at = 0; at < data.length; at += 4) if (data[at]! < 200) count++;
    return count / (data.length / 4);
  });
  expect(dark).toBeGreaterThan(0.001);
  expect(dark).toBeLessThan(0.5);
  // Both workers ran without the built-ins, and none was left in either.
  expect(seen.said.length).toBeGreaterThanOrEqual(2);
  expect(new Set(seen.said)).toEqual(new Set(['older browser: 0 left']));
  expect(seen.failed).toEqual([]);
});

for (const file of ['multilingual.pdf', 'rich.pdf', 'form.pdf', 'scanned.pdf']) {
  test(`PDF to JPG converts ${file} in an older browser as in a new one`, async ({ page, context }) => {
    const convert = async (on: Page) => {
      await open(on, '/pdf-to-jpg');
      await on.locator('input[type=file]').first().setInputFiles(fixture(file));
      const button = on.getByRole('button', { name: 'Convert to JPG and download' });
      await expect(button).toBeEnabled({ timeout: 30_000 });
      await button.click();
      const link = on.getByRole('link', { name: 'Download' });
      await expect(link).toBeVisible({ timeout: 60_000 });
      const [download] = await Promise.all([on.waitForEvent('download'), link.click()]);
      const bytes = new Uint8Array(readFileSync((await download.path())!));
      return download.suggestedFilename().endsWith('.zip') ? Object.values(unzipSync(bytes)) : [bytes];
    };
    const usual = await convert(page);
    const later = await context.newPage();
    const seen = await useOlderBrowser(context, later);
    const old = await convert(later);
    expect(old.length).toBe(usual.length);
    old.forEach((picture, index) => expect(Buffer.compare(Buffer.from(picture), Buffer.from(usual[index]!)), `picture ${index + 1}`).toBe(0));
    expect(seen.said.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen.said)).toEqual(new Set(['older browser: 0 left']));
    expect(seen.failed).toEqual([]);
  });
}
