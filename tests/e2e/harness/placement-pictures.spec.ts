// A picture for each placed item (add-placement-pictures), on the fourth harness page, which only the harness build
// holds: a plain kind ("Box") and a kind that holds a picture ("Photo", JPG or PNG, a notice over 8 MB or 16 million
// pixels, starting 144 by 144 points). At a phone width with touch and a desktop width with a mouse and keyboard; the
// pointer and keyboard cases also in Firefox. Pictures the test makes (marked copies, padded copies, large PNGs of packed
// zeros) are written to the system's temporary folder, never committed.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, deflateRawSync } from 'node:zlib';
import type { Browser, Page } from '@playwright/test';
import { expect, test, watchPolicy } from '../fixtures';
import { startHostLog, type HostLog } from '../host-log';
import { expectNothingStored, headersRead, traces, violations, watch } from '../no-upload';
import { expectNoPictureBlob, pageRecords, watchPageScripts } from '../page-scripts';
import { built, filesOf, sharedFiles, staticClosure } from '../tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../../fixtures', name);
const picture = (name: string) => fixture(name === 'bomb.png' || name === 'narrow.png' ? `item-pictures/${name}` : `pictures/${name}`);
const root = 'dist-harness';
const slug = 'harness-placement-pictures';
const scratch = mkdtempSync(join(tmpdir(), 'placement-pictures-'));
test.afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const picker = (page: Page) => page.locator('input[type=file]').first();
const kindField = (page: Page) => page.getByRole('combobox', { name: 'What to add' });
const addButton = (page: Page) => page.getByRole('button', { name: 'Add it on this page' });
const mainButton = (page: Page) => page.getByRole('button', { name: 'List the boxes and download' });
const status = (page: Page) => page.locator('[role=status]').first();
const boxes = (page: Page) => page.locator('.pp-box');
const whyNot = (page: Page) => page.locator(`#${slug}-why-not`);
const pictureInput = (page: Page) => page.getByLabel(/^Choose (a|another) picture$/);
const line = (page: Page) => page.locator('.ips-chosen');
const problem = (page: Page) => page.locator('.ips-error');
const field = (page: Page, name: 'Width (mm)' | 'Height (mm)' | 'From the left edge (mm)' | 'From the top edge (mm)') => page.getByRole('textbox', { name });
const keepShape = (page: Page) => page.getByText("Width and height keep the picture's shape.", { exact: true });
/** Points as the fields show them: whole hundredths, then millimetres to one decimal, as the placer counts. */
const mm = (points: number) => ((points * 100) / (7200 / 25.4)).toFixed(1);

async function open(page: Page) {
  await page.goto(`/${slug}`);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

async function pickAndRead(page: Page, name = 'text.pdf') {
  await open(page);
  await picker(page).setInputFiles(fixture(name));
  await expect(addButton(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
}

/** Adds an item of a kind and waits until its box is drawn. */
async function add(page: Page, kind: 'box' | 'photo') {
  const before = await boxes(page).count();
  await kindField(page).selectOption(kind);
  await addButton(page).click();
  await expect(boxes(page)).toHaveCount(before + 1);
  if (kind === 'photo') await expect(pictureInput(page)).toBeAttached({ timeout: 30000 });
}

/** Chooses a picture for the chosen photo and waits until its read has answered. */
async function choose(page: Page, path: string, ready = true) {
  await pictureInput(page).setInputFiles(path);
  if (ready) await expect(page.getByLabel('Choose another picture')).toBeAttached({ timeout: 60000 });
  await expect(page.locator('.ips-chosen', { hasText: 'Getting ready' })).toHaveCount(0, { timeout: 60000 });
}

/** The downloaded test report of a finished job. */
async function report(page: Page): Promise<string> {
  await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toBeFocused({ timeout: 60000 });
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  return readFileSync((await (await download).path())!, 'utf8');
}

// Pictures written by the test.

/** A copy of a JPG with a comment segment after its start holding `text`, and `pad` more bytes of comments. */
function markedJpeg(name: string, from: string, text: string, pad = 0): string {
  const jpeg = readFileSync(picture(from));
  const comments: Buffer[] = [];
  const segment = (body: Buffer) => Buffer.concat([Buffer.from([0xff, 0xfe, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
  comments.push(segment(Buffer.from(text, 'latin1')));
  for (let left = pad; left > 0; left -= 65_000) comments.push(segment(Buffer.alloc(Math.min(65_000, left), 0x20)));
  const path = join(scratch, name);
  writeFileSync(path, Buffer.concat([jpeg.subarray(0, 2), ...comments, jpeg.subarray(2)]));
  return path;
}

/** A copy of a PNG with a tEXt chunk after its header holding `text`. */
function markedPng(name: string, from: string, text: string): string {
  const png = readFileSync(picture(from));
  const body = Buffer.concat([Buffer.from('tEXt', 'latin1'), Buffer.from(`Comment\0${text}`, 'latin1')]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length - 4);
  const path = join(scratch, name);
  writeFileSync(path, Buffer.concat([png.subarray(0, 33), length, body, Buffer.alloc(4), png.subarray(33)]));
  return path;
}

/**
 * A grey PNG of rows of zeros, 16,383 pixels wide (rows of 16,384 bytes) and 64 × `mib` rows tall, so its image data is
 * exactly `mib` MiB: one fully flushed deflate segment of 1 MiB of zeros repeated, with the zlib check. A valid picture,
 * whose work is `mib` MiB and 1,024 bytes, and whose read inflates all of it.
 */
function zeroPng(name: string, mib: number): string {
  const segment = deflateRawSync(Buffer.alloc(1024 * 1024), { level: 9, finishFlush: constants.Z_FULL_FLUSH });
  const unpacked = mib * 1024 * 1024;
  const check = Buffer.alloc(4);
  check.writeUInt32BE((((unpacked % 65521) << 16) | 1) >>> 0);
  const stream = Buffer.concat([Buffer.from([0x78, 0xda]), ...Array.from({ length: mib }, () => segment), Buffer.from([0x03, 0x00]), check]);
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(16_383, 0);
  header.writeUInt32BE(64 * mib, 4);
  header[8] = 8;
  const path = join(scratch, name);
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', stream), chunk('IEND', Buffer.alloc(0))]));
  return path;
}

function textFile(name: string): string {
  const path = join(scratch, name);
  writeFileSync(path, 'Test words. Not a picture.\n');
  return path;
}

// ---------------------------------------------------------------------------

test.describe('a picture for each placed item', () => {
  test('adding a photo: its name, label, button and hint, focus on its button, no picture line, and the main button waiting @pointer', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    await expect(boxes(page).first()).toHaveAccessibleName(/^Photo 1 on page 1, /);
    await expect(page.getByRole('group', { name: 'Photo 1 on page 1' })).toBeVisible();
    await expect(page.getByText('Picture', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Choose a picture')).toBeFocused();
    await expect(page.getByText('Test words. A JPG or PNG picture. One over 8 MB or 16 million pixels still works but makes the file large.')).toBeVisible();
    await expect(line(page)).toHaveCount(0);
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(whyNot(page)).toHaveText('Choose a picture for photo 1 on page 1 first.');
    await expect(mainButton(page)).toHaveAccessibleDescription('Choose a picture for photo 1 on page 1 first.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("choosing wide.jpg: Getting ready, then its line, the box takes its shape, said once, and no image of it on the page", async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    await pictureInput(page).setInputFiles(picture('wide.jpg'));
    await expect(line(page)).toHaveText(/^wide\.jpg, (Getting ready\.|50 KB\.)$/);
    await expect(line(page)).toHaveText('wide.jpg, 50 KB.', { timeout: 60000 });
    await expect(page.getByLabel('Choose another picture')).toBeAttached();
    await expect(status(page)).toHaveText("Photo 1 on page 1: wide.jpg, 50 KB. Its box now has the picture's shape. Width and height keep the picture's shape.");
    await expect(field(page, 'Width (mm)')).toHaveValue(mm(144));
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(108));
    await expect(keepShape(page)).toBeVisible();
    await expect(field(page, 'Width (mm)')).toHaveAccessibleDescription("Width and height keep the picture's shape.");
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    // No image or canvas in the item's group: the picture is named, never shown.
    await expect(page.locator('.ips-picture img, .ips-picture canvas, .pp-box img')).toHaveCount(0);
    await expect(page.locator('canvas')).toHaveCount(0);
  });

  test('the box takes each picture\'s shape inside what was drawn: tall.jpg, turn-6.jpg, and wide.jpg in a 72 by 144 box', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, picture('tall.jpg'));
    await expect(field(page, 'Width (mm)')).toHaveValue(mm(108));
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(144));
    await add(page, 'photo');
    await choose(page, picture('turn-6.jpg'));
    await expect(field(page, 'Width (mm)')).toHaveValue(mm(144));
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(90));
    await add(page, 'photo');
    await field(page, 'Width (mm)').fill(mm(72));
    await field(page, 'Width (mm)').press('Enter');
    await expect(field(page, 'Width (mm)')).toHaveValue(mm(72));
    await choose(page, picture('wide.jpg'));
    await expect(field(page, 'Width (mm)')).toHaveValue(mm(72));
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(54));
  });

  test('width and height keep the shape once taken; before a picture, and for narrow.png, they change one at a time @keyboard', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    // Before a picture: free.
    await field(page, 'Width (mm)').fill('40');
    await field(page, 'Width (mm)').press('Enter');
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(144));
    await expect(keepShape(page)).toHaveCount(0);
    // narrow.png: left as it was, the line only said, still free.
    await choose(page, picture('narrow.png'));
    await expect(status(page)).toHaveText(/^Photo 1 on page 1: narrow\.png, \d+ bytes\.$/);
    await expect(field(page, 'Width (mm)')).toHaveValue('40.0');
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(144));
    await expect(keepShape(page)).toHaveCount(0);
    await field(page, 'Width (mm)').fill('30');
    await field(page, 'Width (mm)').press('Enter');
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(144));
    // A shaped photo: both sides together.
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await field(page, 'Width (mm)').fill('40');
    await field(page, 'Width (mm)').press('Enter');
    await expect(field(page, 'Height (mm)')).toHaveValue('30.0');
    // A box of the same placement still changes one side at a time.
    await add(page, 'box');
    await field(page, 'Width (mm)').fill('40');
    await field(page, 'Width (mm)').press('Enter');
    await expect(field(page, 'Height (mm)')).toHaveValue(mm(48));
  });

  test('the handle keeps a shaped box\'s shape @pointer', async ({ page }) => {
    test.skip(Boolean(test.info().project.use.hasTouch), 'a mouse drag');
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    const handle = page.locator('.pp-handle');
    await handle.scrollIntoViewIfNeeded();
    const at = (await handle.boundingBox())!;
    await page.mouse.move(at.x + 22, at.y + 22);
    await page.mouse.down();
    await page.mouse.move(at.x + 22 - 40, at.y + 22 + 5, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => Number(await field(page, 'Width (mm)').inputValue())).toBeLessThan(Number(mm(144)));
    const width = Number(await field(page, 'Width (mm)').inputValue());
    const height = Number(await field(page, 'Height (mm)').inputValue());
    expect(width).toBeLessThan(Number(mm(144)));
    expect(width / height).toBeCloseTo(4 / 3, 1);
  });

  test("each problem: a wrong type, a damaged picture, one saved in a way the tool cannot read, each said once and held under the main button", async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await pictureInput(page).setInputFiles(textFile('notes.txt'));
    await expect(problem(page)).toHaveText('notes.txt is not a JPG or PNG picture, so it was not used. No picture is chosen.');
    await expect(page.getByLabel('Choose a picture')).toBeAttached();
    await expect(line(page)).toHaveCount(0);
    await expect(status(page)).toHaveText('Photo 1 on page 1: notes.txt is not a JPG or PNG picture, so it was not used. No picture is chosen.');
    await expect(whyNot(page)).toHaveText('Photo 1 on page 1: notes.txt is not a JPG or PNG picture, so it was not used. No picture is chosen.');
    await choose(page, picture('broken.png'), false);
    await expect(problem(page)).toHaveText('broken.png is damaged and cannot be read. Choose another picture.');
    await choose(page, picture('arithmetic.jpg'), false);
    await expect(problem(page)).toHaveText('arithmetic.jpg is saved in a way this tool cannot read. Open it in a photo app, save a copy, and choose the copy.');
    await expect(mainButton(page)).toHaveAccessibleDescription('Photo 1 on page 1: arithmetic.jpg is saved in a way this tool cannot read. Open it in a photo app, save a copy, and choose the copy.');
    // A ready picture lets the main button go.
    await choose(page, picture('small.png'));
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('a picture still being read holds the main button, and the hold names a photo on another page', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    // Held at the worker so the read cannot answer yet: the reading worker's engine file is held back.
    await choose(page, picture('wide.jpg'));
    await page.getByRole('button', { name: 'Next page' }).click();
    await add(page, 'photo');
    await choose(page, picture('broken.png'), false);
    await page.getByRole('button', { name: 'Previous page' }).click();
    await expect(whyNot(page)).toHaveText('Photo 2 on page 2: broken.png is damaged and cannot be read. Choose another picture.');
  });

  test('bomb.png is turned away within a second for the work budget, and photo 2\'s read and the page preview go on', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    const start = Date.now();
    await pictureInput(page).setInputFiles(picture('bomb.png'));
    await expect(problem(page)).toHaveText("bomb.png would take too much work to unpack (32.0 GB, more than this tool's 512 MB for one picture). Save a smaller copy and choose it.", { timeout: 10000 });
    expect(Date.now() - start).toBeLessThan(1000 + 400);
    await expect(whyNot(page)).toHaveText(/^Photo 1 on page 1: bomb\.png would take too much work/);
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await expect(line(page)).toHaveText('wide.jpg, 50 KB.');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.locator('img.pp-picture')).toBeVisible({ timeout: 20000 });
  });

  test('a large ordinary picture: huge.png and huge.jpg are ready with the notice in the group and above the main button', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, picture('huge.jpg'));
    await expect(page.locator('.ips-notice')).toContainText(/huge\.jpg is \d+ bytes, with 256 million pixels\./);
    await expect(page.locator('.ips-notice')).toContainText('A picture this large makes the new file larger, and a phone may run out of memory. Save a smaller copy. You can still go ahead.');
    const notice = page.locator(`#${slug}-item-pictures`);
    await expect(notice).toContainText(/huge\.jpg is \d+ bytes, with 256 million pixels\./);
    await expect(mainButton(page)).toHaveAccessibleDescription(/huge\.jpg is \d+ bytes, with 256 million pixels\./);
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await add(page, 'photo');
    await choose(page, picture('huge.png'));
    await expect(notice).toContainText('2 pictures are very large.');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test("pictures past the job's budget: the last turned away, and ready again once another photo is removed @desktop", async ({ page }) => {
    test.setTimeout(240_000);
    const big = zeroPng('big-450.png', 450);
    const last = zeroPng('last-400.png', 400);
    await pickAndRead(page);
    for (let n = 0; n < 4; n += 1) {
      await add(page, 'photo');
      await choose(page, big);
    }
    await add(page, 'photo');
    await choose(page, last, false);
    await expect(problem(page)).toHaveText("last-400.png cannot be used with the other pictures. Together they would take more than this tool's 2 GB to unpack. Choose a smaller picture, or remove another picture.", { timeout: 60000 });
    await expect(whyNot(page)).toHaveText(/^Photo 5 on page 1: last-400\.png cannot be used/);
    // The earlier pictures stay ready.
    await boxes(page).first().focus();
    await expect(line(page)).toHaveText(/^big-450\.png, /);
    await page.getByRole('button', { name: 'Remove photo 1' }).click();
    // Said by the status region once it is ready, though it is not the chosen item.
    await expect(status(page)).toHaveText(/^Photo 4 on page 1: last-400\.png, [\d.]+ KB\. Its box now has the picture's shape\./, { timeout: 30000 });
    await boxes(page).last().focus();
    await expect(problem(page)).toHaveCount(0);
    await expect(line(page)).toHaveText(/^last-400\.png, /);
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test("a read that ends while another item is chosen is still said once, with that item's name", async ({ page }) => {
    test.setTimeout(120_000);
    const slow = zeroPng('slow-300.png', 300);
    await pickAndRead(page);
    await add(page, 'photo');
    await pictureInput(page).setInputFiles(slow);
    await expect(line(page)).toHaveText(/Getting ready/);
    await add(page, 'box');
    await expect(status(page)).toHaveText(/^Photo 1 on page 1: slow-300\.png, [\d.]+ KB\. Its box now has the picture's shape\./, { timeout: 90000 });
    await expect(boxes(page).nth(1)).toBeFocused();
  });

  test('a photo added while the field\'s code is still loading takes focus on its button once it arrives', async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    await page.route(/ItemPictureSlot\.[A-Za-z0-9_-]{8}\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await open(page);
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(addButton(page)).toBeVisible({ timeout: 30000 });
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
    await kindField(page).selectOption('photo');
    await addButton(page).click();
    await expect(page.getByRole('group', { name: 'Photo 1 on page 1' }).getByText('Getting ready')).toBeVisible();
    release();
    await expect(page.getByLabel('Choose a picture')).toBeFocused({ timeout: 30000 });
  });

  test('pictures that add up past 100 MB: one notice above the main button naming the total, the job still allowed @desktop', async ({ page }) => {
    test.setTimeout(180_000);
    const a = markedJpeg('padded-a.jpg', 'tall.jpg', 'pad-a', 55 * 1024 * 1024);
    const b = markedJpeg('padded-b.jpg', 'tall.jpg', 'pad-b', 55 * 1024 * 1024);
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, a);
    await add(page, 'photo');
    await choose(page, b);
    const notice = page.locator(`#${slug}-item-pictures`);
    await expect(notice).toContainText(/The pictures add up to 110\.\d MB\./);
    await expect(notice).toContainText('a phone may run out of memory');
    await expect(notice).toContainText('You can still go ahead.');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('pictures follow their items: photo 1 removed, photo 2 is renamed photo 1 and keeps tall.jpg, and the run carries tall.jpg alone', async ({ page, context }) => {
    await watchPageScripts(context, 'qz8-tall-marker');
    const tall = markedJpeg('qz8-tall.jpg', 'tall.jpg', 'qz8-tall-marker');
    const wide = markedJpeg('qz8-wide.jpg', 'wide.jpg', 'qz8-wide-marker');
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, wide);
    await add(page, 'photo');
    await choose(page, tall);
    await boxes(page).first().focus();
    await page.getByRole('button', { name: 'Remove photo 1' }).click();
    await expect(boxes(page)).toHaveCount(1);
    await boxes(page).first().focus();
    await expect(boxes(page).first()).toHaveAccessibleName(/^Photo 1 on page 1, /);
    await expect(line(page)).toHaveText(/^qz8-tall\.jpg, /);
    await mainButton(page).click();
    const text = await report(page);
    expect(text).toMatch(/kind photo picture jpeg 1500 2000\n$/);
    await expect.poll(async () => (await pageRecords(page)).runs.at(-1)?.items?.files.every((file) => file === null || file.marked !== undefined)).toBe(true);
    const run = (await pageRecords(page)).runs.at(-1)!;
    expect(run.items?.key).toBe('pictures');
    expect(run.items?.tokens).toBe(false);
    expect(run.items?.files).toHaveLength(1);
    expect(run.items?.files[0]).toEqual({ size: readFileSync(tall).length, named: false, marked: true });
  });

  test('kept through Cancel, a failure and "Go back to your file", with no new pick', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'box');
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    // Cancel.
    await page.route(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, async (route) => {
      await new Promise((done) => setTimeout(done, 3000));
      await route.continue();
    });
    await mainButton(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.unroute(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/);
    await boxes(page).nth(1).focus();
    await expect(line(page)).toHaveText('wide.jpg, 50 KB.', { timeout: 30000 });
    // A failure.
    await page.route(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, (route) => route.abort());
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'The test list was not made.' })).toBeVisible({ timeout: 30000 });
    await page.unroute(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(boxes(page)).toHaveCount(2, { timeout: 30000 });
    await boxes(page).nth(1).focus();
    await expect(line(page)).toHaveText('wide.jpg, 50 KB.');
    // The result, then "Go back to your file".
    await mainButton(page).click();
    expect(await report(page)).toMatch(/kind photo picture jpeg 2000 1500\n$/);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(boxes(page)).toHaveCount(2, { timeout: 30000 });
    await boxes(page).nth(1).focus();
    await expect(line(page)).toHaveText('wide.jpg, 50 KB.');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('kept when a protected file asks for its password again after the result', async ({ page }) => {
    await open(page);
    await picker(page).setInputFiles(fixture('password.pdf'));
    await page.getByLabel(/^Password for /).fill('open-sesame');
    await page.keyboard.press('Enter');
    await expect(addButton(page)).toBeVisible({ timeout: 30000 });
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await mainButton(page).click();
    await report(page);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await page.getByLabel(/^Password for /).fill('open-sesame');
    await page.keyboard.press('Enter');
    await expect(boxes(page)).toHaveCount(1, { timeout: 30000 });
    await boxes(page).first().focus();
    await expect(line(page)).toHaveText('wide.jpg, 50 KB.');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('item pictures the engine refuses: the failed heading, and "Go back to your file" keeps every item and picture', async ({ page }) => {
    // Stands in for a crafted page: the run's item pictures are dropped on their way to the worker, the page's own kept.
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
        const run = message as { type?: string; itemPictures?: { files: unknown[] } };
        if (run?.type === 'run' && run.itemPictures) run.itemPictures.files = run.itemPictures.files.map(() => null);
        return (send as (...args: unknown[]) => void).call(this, message, ...rest);
      } as typeof Worker.prototype.postMessage;
    });
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'The test list was not made.' })).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('The picture could not be used. Choose another picture.')).toBeVisible();
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(boxes(page)).toHaveCount(1, { timeout: 30000 });
    await boxes(page).first().focus();
    await expect(line(page)).toHaveText('wide.jpg, 50 KB.');
  });

  test('forgotten with the items: "Choose another file", "Start again", removing the file and leaving the page', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await page.getByLabel('Choose another file').setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    await expect(line(page)).toHaveCount(0);
    await expect(whyNot(page)).toHaveText('Add an item first.');
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await mainButton(page).click();
    await report(page);
    await page.getByRole('button', { name: 'Start again' }).click();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await page.getByRole('button', { name: /^Remove text\.pdf|^Remove$/ }).first().click();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    await add(page, 'photo');
    await choose(page, picture('wide.jpg'));
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect(boxes(page)).toHaveCount(0);
    expect(await page.content()).not.toContain('wide.jpg');
  });
});

// ---------------------------------------------------------------------------
// The no-upload promise with picture names and bytes as secrets, judged against the harness build's own files.

const hash = '[A-Za-z0-9_-]{8}';
function harnessFiles(): string[] {
  const files = built(root);
  const out = new Set<string>();
  const ours = new RegExp(`^(PagePlacer|ItemPictureSlot)\\.${hash}\\.(js|css)$`);
  for (const name of files.filter((each) => sharedFiles.test(each) || ours.test(each))) for (const each of name.endsWith('.js') ? staticClosure(name, files, root) : [name]) out.add(each);
  const engine = files.find((each) => new RegExp(`^engine-${hash}\\.js$`).test(each));
  if (!engine) throw new Error('No harness engine file in dist-harness/.');
  for (const each of staticClosure(engine, files, root)) out.add(each);
  for (const each of filesOf(['qpdf', 'fflate', 'pdfjs'], files, root)) out.add(each);
  return [...out].map((name) => `/_astro/${name}`).sort();
}

test.describe('placed items\' pictures never leave the page', () => {
  test('two photos with marked names and bytes, the job and its report: only listed files, no secret, nothing stored, no blob: address for a picture @desktop', async ({ page, context, baseURL }) => {
    test.setTimeout(120_000);
    const marker = 'MK7-ITEM-BYTES';
    await watchPageScripts(context, marker);
    const said: string[] = [];
    page.on('console', (message) => said.push(message.text()));
    page.on('worker', (worker) => worker.on('console', (message) => said.push(message.text())));
    // Sizes no other Blob on the page has: a few odd bytes of padding.
    const jpg = markedJpeg('mk7photo-a.jpg', 'tall.jpg', `${marker}-JPG`, 1337);
    const png = markedPng('mk7photo-b.png', 'small.png', `${marker}-PNG`);
    await open(page);
    const seen = watch(context, page);
    const address = page.url();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
    await add(page, 'photo');
    await choose(page, jpg);
    await add(page, 'photo');
    await choose(page, png);
    await mainButton(page).click();
    const text = await report(page);
    await headersRead(seen);
    const secrets = ['text.pdf', 'Ordinary document', 'mk7photo', marker];
    expect(violations(seen, new URL(baseURL!).origin, secrets, harnessFiles())).toEqual([]);
    expect(page.url()).toBe(address);
    await expectNothingStored(page, context);
    const { title } = await traces(page, context);
    expect(title).not.toContain('mk7photo');
    expect(said.join('\n')).not.toMatch(/mk7photo|MK7-ITEM/);
    for (const size of [readFileSync(jpg).length, readFileSync(png).length]) await expectNoPictureBlob(page, seen, size, ['text/plain;charset=utf-8', 'text/plain']);
    expect(text).not.toMatch(/mk7photo|MK7/);
    expect(text).toMatch(/kind photo picture jpeg 1500 2000\n.*kind photo picture png 300 200\n$/);
  });

  test('after "Choose another file" and a new pick, the run carries only the new picture, and every picture read is nameless @desktop', async ({ page, context }) => {
    const marker = 'MK5-NEW-BYTES';
    await watchPageScripts(context, marker);
    const old = markedJpeg('mk5-old.jpg', 'wide.jpg', 'MK5-OLD');
    const fresh = markedJpeg('mk5-new.jpg', 'tall.jpg', `${marker}-JPG`, 555);
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, old);
    await page.getByLabel('Choose another file').setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    await add(page, 'photo');
    await choose(page, fresh);
    await mainButton(page).click();
    await report(page);
    await expect.poll(async () => (await pageRecords(page)).runs.at(-1)?.items?.files.every((file) => file === null || file.marked !== undefined)).toBe(true);
    const { runs, reads } = await pageRecords(page);
    expect(runs.at(-1)!.items).toEqual({ key: 'pictures', files: [{ size: readFileSync(fresh).length, named: false, marked: true }], tokens: false });
    expect(reads.length).toBeGreaterThanOrEqual(2);
    for (const read of reads) expect(read, JSON.stringify(read)).toMatchObject({ named: false, kind: 'photo' });
  });

  test('the run message after a removal and a new pick: exactly the remaining item\'s new picture, by size and marker, no token, no name @desktop', async ({ page, context }) => {
    const marker = 'MK9-RUN-BYTES';
    await watchPageScripts(context, marker);
    const first = markedJpeg('mk9-first.jpg', 'wide.jpg', 'MK9-OTHER');
    const second = markedJpeg('mk9-second.jpg', 'tall.jpg', 'MK9-OTHER-2');
    const fresh = markedJpeg('mk9-fresh.jpg', 'tall.jpg', `${marker}-NEW`, 777);
    await pickAndRead(page);
    await add(page, 'photo');
    await choose(page, first);
    await add(page, 'photo');
    await choose(page, second);
    await boxes(page).first().focus();
    await page.getByRole('button', { name: 'Remove photo 1' }).click();
    await boxes(page).first().focus();
    await choose(page, fresh);
    await mainButton(page).click();
    await report(page);
    await expect.poll(async () => (await pageRecords(page)).runs.at(-1)?.items?.files.every((file) => file === null || file.marked !== undefined)).toBe(true);
    const run = (await pageRecords(page)).runs.at(-1)!;
    expect(run.items).toEqual({ key: 'pictures', files: [{ size: readFileSync(fresh).length, named: false, marked: true }], tokens: false });
  });
});

// ---------------------------------------------------------------------------
// Requests do not depend on the pictures (design decision 11), each case in a fresh context against a stand-in host.

type Case = { label: string; pictures: (string | null)[]; job: boolean; replace?: 'after' | 'during'; remove?: 'after' | 'during' };

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function settle(log: HostLog): Promise<void> {
  for (let seen = -1; seen !== log.requests.length || log.open() > 0; ) {
    seen = log.requests.length;
    await sleep(800);
  }
}
const counted = (entries: { method: string; path: string }[]) => {
  const counts = new Map<string, number>();
  for (const entry of entries.filter((each) => each.path.startsWith('/_astro/'))) counts.set(entry.path.replace(/[.-][A-Za-z0-9_-]{8}\./, '.'), (counts.get(entry.path.replace(/[.-][A-Za-z0-9_-]{8}\./, '.')) ?? 0) + 1);
  return Object.fromEntries([...counts].sort());
};

async function runCase(browser: Browser, log: HostLog, each: Case) {
  const context = await browser.newContext({ baseURL: log.origin, viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  await watchPolicy(context);
  const page = await context.newPage();
  try {
    await page.goto(`/${slug}`);
    await page.waitForLoadState('networkidle');
    await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
    let from = log.mark();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(addButton(page)).toBeVisible({ timeout: 30000 });
    await add(page, 'photo');
    await settle(log);
    const pick = counted(log.since(from));
    from = log.mark();
    for (const path of each.pictures) {
      if (path === null) continue;
      if (each.replace === 'during' || each.remove === 'during') {
        await pictureInput(page).setInputFiles(path);
        await expect(line(page)).toHaveText(/Getting ready/);
      } else await choose(page, path, false);
    }
    if (each.replace) await choose(page, picture('small.png'));
    if (each.remove) await page.getByRole('button', { name: 'Remove photo 1' }).click();
    await settle(log);
    const pictures = counted(log.since(from));
    let job: Record<string, number> | null = null;
    if (each.job) {
      if (each.remove) await add(page, 'box');
      from = log.mark();
      await mainButton(page).click();
      await report(page);
      await settle(log);
      job = counted(log.since(from));
    }
    return { label: each.label, pick, pictures, job };
  } finally {
    await context.close();
  }
}

test.describe('which files are fetched never depends on the pictures', () => {
  test('no picture, a JPG, a PNG, damaged, the wrong type, over the budget; replaced or removed after a read; and the named exception during a read @desktop', async ({ browser }) => {
    test.setTimeout(600_000);
    const log = await startHostLog(join(here, '../../../dist-harness'));
    try {
      const slow = zeroPng('slow-400.png', 400);
      const cases: Case[] = [
        { label: 'no picture', pictures: [null], job: false },
        { label: 'a JPG', pictures: [picture('wide.jpg')], job: true },
        { label: 'a PNG', pictures: [picture('small.png')], job: true },
        { label: 'damaged', pictures: [picture('broken.png')], job: false },
        { label: 'the wrong type', pictures: [textFile('wrong.txt')], job: false },
        { label: 'over the budget', pictures: [picture('bomb.png')], job: false },
        { label: 'replaced after its read', pictures: [picture('wide.jpg')], replace: 'after', job: true },
        { label: 'removed after its read', pictures: [picture('wide.jpg')], remove: 'after', job: true },
      ];
      const runs = [];
      for (const each of cases) runs.push(await runCase(browser, log, each));
      const base = runs[0]!;
      for (const run of runs) {
        expect(run.pick, run.label).toEqual(base.pick);
        // Reading a picture fetches nothing.
        expect(run.pictures, run.label).toEqual({});
      }
      const jobs = runs.filter((run) => run.job !== null);
      for (const run of jobs) expect(run.job, run.label).toEqual(jobs[0]!.job);
      // The named exception: a fresh reading worker fetches the read set again, once.
      for (const during of [{ label: 'replaced during a slow read', pictures: [slow], replace: 'during', job: false }, { label: 'removed during a slow read', pictures: [slow], remove: 'during', job: false }] as Case[]) {
        const run = await runCase(browser, log, during);
        expect(run.pick, run.label).toEqual(base.pick);
        const readSet = Object.keys(base.pick).filter((path) => /\/(engine|qpdf|fflate|tool\.worker|places|inspect|plain|pages|option-values|picture|zlib)[.-]/.test(path));
        for (const [path, count] of Object.entries(run.pictures)) {
          expect(readSet, `${run.label}: ${path}`).toContain(path);
          expect(count, `${run.label}: ${path}`).toBe(1);
        }
        test.info().annotations.push({ type: 'exception', description: `${run.label}: ${JSON.stringify(run.pictures)}` });
      }
    } finally {
      await log.close();
    }
  });
});
