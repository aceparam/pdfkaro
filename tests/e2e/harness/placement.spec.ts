// The shared page placement in a real browser (add-page-placement), on the harness page that only the harness build
// holds: at a phone width with touch and a desktop width with a mouse and keyboard, the pointer and keyboard cases also
// in Firefox. Pick a PDF, place boxes four ways, change pages, run the test engine, and check every request.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, CDPSession, Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { expectNothingStored, headersRead, violations, watch } from '../no-upload';
import { acrossInputs, recordProblems, type InputRecord } from '../request-record';
import { built, filesOf, libraryFiles, sharedFiles, staticClosure } from '../tool-files';
import { hundredthsOf } from '../../../src/widget/placement';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../../fixtures', name);
const root = 'dist-harness';

const picker = (page: Page) => page.locator('input[type=file]').first();
const addButton = (page: Page) => page.getByRole('button', { name: 'Add a box on this page' });
const mainButton = (page: Page) => page.getByRole('button', { name: 'List the boxes and download' });
const status = (page: Page) => page.locator('[role=status]').first();
const stage = (page: Page) => page.locator('.pp-stage');
const paper = (page: Page) => page.locator('.pp-paper');
const boxes = (page: Page) => page.locator('.pp-box');
const handle = (page: Page) => page.locator('.pp-handle');
const field = (page: Page, label: string) => page.getByRole('textbox', { name: label });
const leftField = (page: Page) => field(page, 'From the left edge (mm)');
const topField = (page: Page) => field(page, 'From the top edge (mm)');
const widthField = (page: Page) => field(page, 'Width (mm)');
const heightField = (page: Page) => field(page, 'Height (mm)');
const pageField = (page: Page) => page.getByRole('textbox', { name: 'Page' });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
const mm = (locator: Locator) => locator.inputValue().then(Number);

/** The words when the placer's code fails to load (stage 2 round 2, U5). */
const placerLoadWords = 'The tool could not be loaded. Check your connection, then reload this page and choose your file again.';

async function open(page: Page, slug = 'harness-placement') {
  await page.goto(`/${slug}`);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

/** Picks a file and waits until it is read and its preview drawn. */
async function pickAndRead(page: Page, name = 'text.pdf', slug?: string) {
  await open(page, slug);
  await picker(page).setInputFiles(fixture(name));
  await expect(addButton(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
}

/** Adds a box and waits until it is drawn. */
async function addBox(page: Page) {
  const before = await boxes(page).count();
  await addButton(page).click();
  await expect(boxes(page)).toHaveCount(before + 1);
}

/** A box's bounding box. */
const boxAt = async (locator: Locator) => (await locator.boundingBox())!;

/** Whether a picture address still loads, through an image, which the page's policy allows for blob: addresses. */
const loads = (page: Page, url: string | null) =>
  page.evaluate(
    (address) =>
      new Promise<string>((resolve) => {
        const image = new Image();
        image.onload = () => resolve('loaded');
        image.onerror = () => resolve('refused');
        image.src = address ?? '';
      }),
    url,
  );

// ---------------------------------------------------------------------------
// Touch through Chromium's own input, so the browser decides on scrolling as it would for a finger.

async function touch(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}
type Point = { x: number; y: number };
async function touchDrag(session: CDPSession, from: Point, to: Point, steps = 8) {
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...from, id: 1 }] });
  for (let i = 1; i <= steps; i += 1) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

// ---------------------------------------------------------------------------

test.describe('a placement on the harness page', () => {
  test('once the file is read: the group, the page row, the preview, focus on the add button, and the main button waiting with its sentence', async ({ page }) => {
    await pickAndRead(page);
    await expect(page.getByRole('group', { name: 'Where to put the test box' })).toBeVisible();
    await expect(addButton(page)).toBeFocused();
    await expect(pageField(page)).toHaveValue('1');
    await expect(page.getByText('of 3', { exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Page 1 of 3' })).toBeVisible();
    await expect(page.getByText('No boxes placed yet.')).toBeVisible();
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#harness-placement-why-not')).toHaveText('Add a box first.');
    await expect(page.getByRole('button', { name: 'Previous page' })).toHaveAttribute('aria-disabled', 'true');
    await noSidewaysScroll(page);
  });

  test('adding: a box in the middle, focused and named, its fields, and the main button ready; a second 10 mm down and right @pointer', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    const first = boxes(page).first();
    await expect(first).toBeFocused();
    await expect(first).toHaveAccessibleName(/^Box 1 on page 1, [\d.]+ mm from the left, [\d.]+ mm from the top, 50\.8 mm wide, 16\.9 mm tall$/);
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('1 box on this page, 1 box in all.')).toBeVisible();
    const left = await mm(leftField(page));
    const top = await mm(topField(page));
    await addBox(page);
    await expect(boxes(page).nth(1)).toBeFocused();
    expect((await mm(leftField(page))) - left).toBeCloseTo(10, 0);
    expect((await mm(topField(page))) - top).toBeCloseTo(10, 0);
    await expect(page.getByRole('group', { name: 'Box 2 on page 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove box 2' })).toBeVisible();
  });

  test('dragging with a mouse moves the box inside the page, says the place once, and never scrolls @desktop @pointer', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    const box = await boxAt(boxes(page).first());
    const scroll = await page.evaluate(() => window.scrollY);
    const left = await mm(leftField(page));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 + 40, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => mm(leftField(page))).toBeLessThan(left - 5);
    await expect(status(page)).toHaveText(/^Box 1 on page 1, /);
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
    // Past the page's top-left corner, inside the window, it stops at the edges.
    await page.evaluate(() => document.querySelector('.pp-stage')!.scrollIntoView({ block: 'start' }));
    const now = await boxAt(boxes(page).first());
    await page.mouse.move(now.x + 5, now.y + 5);
    await page.mouse.down();
    await page.mouse.move(1, 1, { steps: 5 });
    await page.mouse.up();
    await expect(leftField(page)).toHaveValue('0.0');
    await expect(topField(page)).toHaveValue('0.0');
  });

  test('the handle changes the size from the top-left corner, never below the smallest side @desktop @pointer', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    const width = await mm(widthField(page));
    const target = await boxAt(handle(page));
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2 + 40, target.y + target.height / 2 + 30, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => mm(widthField(page))).toBeGreaterThan(width + 5);
    // Back to just inside the box's own top-left corner: it stops at the smallest side.
    await boxes(page).first().scrollIntoViewIfNeeded();
    const grown = await boxAt(handle(page));
    const corner = await boxAt(boxes(page).first());
    await page.mouse.move(grown.x + 22, grown.y + 22);
    await page.mouse.down();
    await page.mouse.move(corner.x + 2, corner.y + 2, { steps: 5 });
    await page.mouse.up();
    // 12 points is 4.2 mm.
    await expect(widthField(page)).toHaveValue('4.2');
    await expect(heightField(page)).toHaveValue('4.2');
  });

  test('on the keep-shape test page, the handle keeps the box’s shape @desktop @pointer', async ({ page }) => {
    await pickAndRead(page, 'text.pdf', 'harness-placement-shape');
    await addBox(page);
    const ratio = (await mm(widthField(page))) / (await mm(heightField(page)));
    const target = await boxAt(handle(page));
    await page.mouse.move(target.x + 22, target.y + 22);
    await page.mouse.down();
    await page.mouse.move(target.x + 22 + 50, target.y + 22 + 5, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => mm(heightField(page))).toBeGreaterThan(17);
    expect((await mm(widthField(page))) / (await mm(heightField(page)))).toBeCloseTo(ratio, 1);
  });

  test('a click on the page moves the chosen box there; with no box chosen nothing happens @pointer', async ({ page }) => {
    await pickAndRead(page);
    const sheet = await boxAt(paper(page));
    // No box yet: a click adds nothing.
    await page.mouse.click(sheet.x + 30, sheet.y + 30);
    await expect(boxes(page)).toHaveCount(0);
    await addBox(page);
    // Measured again: focus on the new box may have scrolled the page.
    const now = await boxAt(paper(page));
    await page.mouse.click(now.x + now.width - 3, now.y + now.height - 3);
    await expect.poll(async () => {
      const box = await boxAt(boxes(page).first());
      const sheetNow = await boxAt(paper(page));
      return Math.round(sheetNow.x + sheetNow.width - (box.x + box.width));
    }).toBeLessThanOrEqual(1);
    await expect(status(page)).toHaveText(/^Box 1 on page 1, /);
  });

  test('the arrow keys move a focused box 1 mm, Shift 10 mm, stop at the edge, never scroll, and say the place once @keyboard', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    const box = boxes(page).first();
    await expect(box).toBeFocused();
    const name = await box.getAttribute('aria-label');
    const left = await mm(leftField(page));
    const scroll = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('ArrowDown');
    // The name does not change while the box holds focus, so the place is read once, by the status region.
    expect(await box.getAttribute('aria-label')).toBe(name);
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
    await expect(status(page)).toHaveText(/^Box 1 on page 1, /, { timeout: 2000 });
    expect((await mm(leftField(page))) - left).toBeCloseTo(11, 0);
    for (let i = 0; i < 30; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect(status(page)).toHaveText(/At the left edge\.$/, { timeout: 2000 });
    await expect(leftField(page)).toHaveValue('0.0');
    await page.keyboard.press('Tab');
    await expect(box).toHaveAccessibleName(/0 mm from the left/);
  });

  test('typed values: a point or a comma, one decimal shown; a value that does not fit holds the main button with its sentence; Enter never runs the job @keyboard', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    await leftField(page).fill('12,5');
    await leftField(page).press('Enter');
    await expect(leftField(page)).toHaveValue('12.5');
    await widthField(page).fill('30');
    await widthField(page).press('Tab');
    await expect(widthField(page)).toHaveValue('30.0');
    await expect(boxes(page).first()).toHaveAccessibleName(/12\.5 mm from the left, [\d.]+ mm from the top, 30 mm wide/);
    await leftField(page).fill('900');
    await leftField(page).press('Enter');
    const sentence = page.locator('.pp-fields .pp-error');
    await expect(sentence).toHaveText(/^Use a number from 0 to [\d.]+\.$/);
    await expect(leftField(page)).toHaveValue('900');
    await expect(leftField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    const errorId = await sentence.getAttribute('id');
    await expect(leftField(page)).toHaveAttribute('aria-describedby', errorId!);
    expect((await mainButton(page).getAttribute('aria-describedby'))!.split(' ')).toContain(errorId);
    await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toHaveCount(0);
    await leftField(page).fill('abc');
    await leftField(page).press('Enter');
    await expect(sentence).toHaveText('Use a number, such as 25 or 25.5.');
    await leftField(page).fill('20');
    await leftField(page).press('Enter');
    await expect(sentence).toHaveCount(0);
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('a refused typed value is let go when the box is moved by an arrow key, a click on the page or a drag, and the main button works again (stage 2, C2) @keyboard', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    const refuse = async () => {
      await leftField(page).fill('900');
      await leftField(page).press('Enter');
      await expect(page.locator('.pp-fields .pp-error')).toBeVisible();
      await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    };
    const released = async () => {
      await expect(page.locator('.pp-fields .pp-error')).toHaveCount(0, { timeout: 2000 });
      await expect(leftField(page)).not.toHaveValue('900');
      await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    };
    // An arrow key on the box.
    await refuse();
    await boxes(page).first().focus();
    await page.keyboard.press('ArrowRight');
    await released();
    // A click on the page (scrolled into view first: the fields sit below it).
    await refuse();
    await paper(page).evaluate((element) => element.scrollIntoView({ block: 'start' }));
    const sheet = await boxAt(paper(page));
    await page.mouse.click(sheet.x + 20, sheet.y + 20);
    await released();
    // A drag of the box.
    await refuse();
    await boxes(page).first().scrollIntoViewIfNeeded();
    const box = await boxAt(boxes(page).first());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    await released();
  });

  test('a box flush with the bottom-right corner keeps its handle target and focus ring inside the frame, with nothing scrolling sideways', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    await leftField(page).fill('1000');
    await leftField(page).press('Enter');
    const most = (await page.locator('.pp-fields .pp-error').innerText()).match(/to ([\d.]+)\./)![1]!;
    await leftField(page).fill(most);
    await leftField(page).press('Enter');
    await topField(page).fill('5000');
    await topField(page).press('Enter');
    const bottom = (await page.locator('.pp-fields .pp-error').innerText()).match(/to ([\d.]+)\./)![1]!;
    await topField(page).fill(bottom);
    await topField(page).press('Enter');
    const frame = await boxAt(stage(page));
    const target = await boxAt(handle(page));
    expect(target.width).toBeCloseTo(44, 0);
    expect(target.x + target.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(target.y + target.height).toBeLessThanOrEqual(frame.y + frame.height);
    await boxes(page).first().focus();
    const ring = await boxes(page).first().evaluate((element) => {
      const box = element.getBoundingClientRect();
      const frame = element.closest('.pp-stage')!.getBoundingClientRect();
      return { right: frame.right - box.right, bottom: frame.bottom - box.bottom };
    });
    // The ring reaches 7 px past the box; the gutter is 8 px.
    expect(ring.right).toBeGreaterThanOrEqual(7);
    expect(ring.bottom).toBeGreaterThanOrEqual(7);
    await noSidewaysScroll(page);
  });

  test('choosing another page: Previous, Next and a typed page on a 500-page file, said once, and quick presses drawing only the last @keyboard', async ({ page }) => {
    await pickAndRead(page, 'pages-500.pdf');
    await expect(page.getByText('of 500', { exact: true })).toBeVisible();
    await addBox(page);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(pageField(page)).toHaveValue('2');
    await expect(status(page)).toHaveText('Page 2 of 500.');
    // No box on this page: no fields and no remove button.
    await expect(page.getByText('No boxes on this page, 1 box in all.')).toBeVisible();
    await expect(leftField(page)).toHaveCount(0);
    for (let i = 0; i < 5; i += 1) await page.getByRole('button', { name: 'Next page' }).click();
    await expect(pageField(page)).toHaveValue('7');
    await expect(page.getByRole('img', { name: 'Page 7 of 500' })).toBeVisible({ timeout: 30000 });
    await pageField(page).fill('500');
    await pageField(page).press('Enter');
    await expect(page.getByRole('img', { name: 'Page 500 of 500' })).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
    await pageField(page).fill('501');
    await pageField(page).press('Enter');
    await expect(page.getByText('Use a page number from 1 to 500.')).toBeVisible();
    await pageField(page).fill('1');
    await pageField(page).press('Enter');
    // Back on page 1, its box is chosen again.
    await expect(page.getByRole('button', { name: 'Remove box 1' })).toBeVisible();
  });

  test('several boxes up to the most, the add button then unavailable with its sentence, remove by its own name, focus after, and the last removed @pointer', async ({ page }) => {
    await pickAndRead(page);
    for (let i = 0; i < 5; i += 1) await addBox(page);
    await expect(addButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('You can place up to 5 boxes.')).toBeVisible();
    // Marked unavailable, it still takes a press, and adds nothing.
    await addButton(page).dispatchEvent('click');
    await expect(boxes(page)).toHaveCount(5);
    await page.getByRole('button', { name: 'Remove box 5' }).click();
    await expect(boxes(page)).toHaveCount(4);
    await expect(status(page)).toHaveText('Box 5 removed.');
    await expect(boxes(page).nth(3)).toBeFocused();
    for (let n = 4; n >= 1; n -= 1) {
      await boxes(page).nth(n - 1).click({ position: { x: 3, y: 3 } });
      await page.getByRole('button', { name: `Remove box ${n}` }).click();
    }
    await expect(boxes(page)).toHaveCount(0);
    await expect(addButton(page)).toBeFocused();
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
  });

  test("mixed.pdf's turned and mixed-size pages: a box 10 mm in on each, and the test engine reads exactly what was placed", async ({ page }) => {
    await pickAndRead(page, 'mixed.pdf');
    const expected = hundredthsOf(10);
    for (let n = 1; n <= 4; n += 1) {
      if (n > 1) await page.getByRole('button', { name: 'Next page' }).click();
      await expect(page.getByRole('img', { name: `Page ${n} of 4` })).toBeVisible({ timeout: 30000 });
      await addBox(page);
      await leftField(page).fill('10');
      await leftField(page).press('Enter');
      await topField(page).fill('10');
      await topField(page).press('Enter');
    }
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toBeFocused({ timeout: 60000 });
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download' }).click();
    const text = readFileSync((await (await download).path())!, 'utf8').trim().split('\n');
    expect(text).toHaveLength(4);
    const turns = ['0', '0', '90', '180'];
    text.forEach((line, index) => {
      expect(line).toContain(`page ${index + 1} `);
      expect(line).toContain(`turn ${turns[index]} `);
      expect(line).toMatch(new RegExp(` hundredths ${expected} ${expected} \\d+ \\d+$`));
    });
  });

  test('Cancel and "Go back to your file" after a failure keep the boxes; "Start again" clears them', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    await leftField(page).fill('20');
    await leftField(page).press('Enter');
    // The job's fresh worker asks for qpdf's WebAssembly again: held, so the job is still running when Cancel is pressed.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    await mainButton(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    release();
    await expect(leftField(page)).toHaveValue('20.0', { timeout: 30000 });
    await expect(page.getByText('1 box on this page, 1 box in all.')).toBeVisible();
    // A failed job (qpdf's WebAssembly refused): "Go back to your file" keeps the box.
    await page.unroute(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/);
    await page.route(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, (route) => route.abort());
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'The test list was not made.' })).toBeVisible({ timeout: 30000 });
    await page.unroute(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(leftField(page)).toHaveValue('20.0', { timeout: 30000 });
    // The job, then "Start again": the next file has no box.
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toBeFocused({ timeout: 60000 });
    await page.getByRole('button', { name: 'Start again' }).click();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(addButton(page)).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('No boxes placed yet.')).toBeVisible();
  });

  test('while the page is drawn, a blank paper box says so in visible text, with no picture element', async ({ page }) => {
    await open(page);
    // Hold the PDF.js worker's own file back, so the preview cannot be drawn yet.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/pdf\.worker\.min-[A-Za-z0-9_-]{8}\.mjs$/, async (route) => {
      await held;
      await route.continue();
    });
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.getByText(/^Getting page 1 ready$/)).toBeVisible({ timeout: 30000 });
    await expect(page.locator('.pp-picture')).toHaveCount(0);
    release();
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
  });

  test('200% text and dark mode: nothing scrolls sideways, and the box lines keep their fixed colours', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await pickAndRead(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await addBox(page);
    await noSidewaysScroll(page);
    const colours = await boxes(page).first().evaluate((element) => {
      const style = getComputedStyle(element);
      const before = getComputedStyle(element, '::before');
      return { inner: style.borderTopColor, outer: before.borderTopColor };
    });
    expect(colours).toEqual({ inner: 'rgb(22, 24, 29)', outer: 'rgb(255, 255, 255)' });
  });
});

test.describe('touch on a phone', () => {
  test.skip(({ browserName, hasTouch }) => browserName !== 'chromium' || !hasTouch, 'Chromium touch input, phone project only');

  test('one finger drags a box without scrolling or selecting; a swipe off the boxes scrolls; a second finger puts the box back; a touch that stops a scroll moves nothing', async ({ page }) => {
    await pickAndRead(page);
    await addBox(page);
    const session = await touch(page);
    await boxes(page).first().scrollIntoViewIfNeeded();
    const box = await boxAt(boxes(page).first());
    const scroll = await page.evaluate(() => window.scrollY);
    const left = await mm(leftField(page));
    // Drag by one finger.
    await touchDrag(session, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: box.x + box.width / 2 - 40, y: box.y + box.height / 2 + 20 });
    await expect.poll(() => mm(leftField(page))).toBeLessThan(left - 3);
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
    expect(await page.evaluate(() => String(window.getSelection()))).toBe('');
    // A swipe on the page outside every box scrolls it.
    const sheet = await boxAt(paper(page));
    await touchDrag(session, { x: sheet.x + 10, y: sheet.y + sheet.height - 10 }, { x: sheet.x + 10, y: sheet.y + 20 }, 10);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scroll);
    // A touch straight after a scroll only stops it: the box does not move.
    // Let the swipe's own fling end first.
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector('.pp-stage')!.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollBy(0, 10));
    const still = await mm(leftField(page));
    const sheetNow = await boxAt(paper(page));
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sheetNow.x + 15, y: sheetNow.y + 15, id: 1 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(200);
    expect(await mm(leftField(page))).toBe(still);
    // A real tap, later, moves the chosen box.
    await page.waitForTimeout(300);
    await page.touchscreen.tap(sheetNow.x + 15, sheetNow.y + 15);
    await page.waitForTimeout(300);
    await expect(leftField(page)).toHaveValue('0.0');
    // A second finger during a drag: the box goes back to where the drag began.
    const now = await boxAt(boxes(page).first());
    const before = await mm(leftField(page));
    const start = { x: now.x + now.width / 2, y: now.y + now.height / 2 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + 30, y: start.y, id: 1 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x + 30, y: start.y, id: 1 }, { x: sheet.x + 20, y: start.y + 60, id: 2 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => Math.round((await boxAt(boxes(page).first())).x)).toBe(Math.round(now.x));
    expect(await mm(leftField(page))).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// The no-upload promise and uniform requests, judged by the shared rules against the harness build's own files.

const hash = '[A-Za-z0-9_-]{8}';
/** The harness build's files that may load after a pick: the shared files, the placer and its styles, the engine, qpdf, PDF.js. */
function harnessFiles(): string[] {
  const files = built(root);
  const out = new Set<string>();
  for (const name of files.filter((each) => sharedFiles.test(each) || new RegExp(`^PagePlacer\\.${hash}\\.(js|css)$`).test(each))) for (const each of name.endsWith('.js') ? staticClosure(name, files, root) : [name]) out.add(each);
  const engine = files.find((each) => new RegExp(`^engine-${hash}\\.js$`).test(each));
  if (!engine) throw new Error('No harness engine file in dist-harness/.');
  for (const each of staticClosure(engine, files, root)) out.add(each);
  for (const each of filesOf(['qpdf', 'pdfjs'], files, root)) out.add(each);
  void libraryFiles;
  return [...out].map((name) => `/_astro/${name}`).sort();
}

test.describe('nothing leaves the page', () => {
  test('placing, typing, paging and the job: only listed files, by GET, nothing named, nothing stored, and the old preview address let go @desktop', async ({ page, context, baseURL }) => {
    await open(page);
    const seen = watch(context, page);
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
    const firstPreview = await page.locator('.pp-picture').getAttribute('src');
    await addBox(page);
    await leftField(page).fill('20');
    await leftField(page).press('Enter');
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('img', { name: 'Page 2 of 3' })).toBeVisible({ timeout: 30000 });
    // The old page's address no longer loads.
    expect(await loads(page, firstPreview)).toBe('refused');
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toBeFocused({ timeout: 60000 });
    await headersRead(seen);
    const address = page.url();
    // The secrets: the file's name and a word from its page text.
    expect(violations(seen, new URL(baseURL!).origin, ['text.pdf', 'Ordinary document'], harnessFiles())).toEqual([]);
    expect(page.url()).toBe(address);
    await expectNothingStored(page, context);
    // Replacing the file lets its preview's address go.
    await page.getByRole('button', { name: 'Start again' }).click();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
    const shown = await page.locator('.pp-picture').getAttribute('src');
    await page.getByLabel('Choose another file').setInputFiles(fixture('pages-500.pdf'));
    await expect(page.getByText('of 500', { exact: true })).toBeVisible({ timeout: 30000 });
    expect(await loads(page, shown)).toBe('refused');
    // Removing the file lets its preview's address go (stage 2, P2).
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
    const removed = await page.locator('.pp-picture').getAttribute('src');
    await page.getByRole('button', { name: /^Remove / }).first().click();
    await expect(picker(page)).toBeAttached();
    expect(await loads(page, removed)).toBe('refused');
    await picker(page).setInputFiles(fixture('text.pdf'));
    // Leaving the page lets the address go too.
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
    const last = await page.locator('.pp-picture').getAttribute('src');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    expect(await loads(page, last)).toBe('refused');
  });

  test('the placer’s code and styles are fetched at every pick, before the read starts, and the same files for an ordinary, damaged, protected (its password typed) and wrong-kind file @desktop', async ({ browser, baseURL }) => {
    const records: InputRecord[] = [];
    const problems: string[] = [];
    for (const name of ['text.pdf', 'damaged-xref.pdf', 'password.pdf', 'not-a-pdf.pdf']) {
      const context: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL });
      const page = await context.newPage();
      // Watched from the page's load, so what the page itself loads is known and left out of the pick's list.
      const seen = watch(context, page);
      await open(page);
      await page.waitForLoadState('networkidle');
      const beforePick = new Set(seen.filter((request) => !request.url.startsWith('blob:')).map((request) => new URL(request.url).pathname));
      const atPick = seen.length;
      await picker(page).setInputFiles(fixture(name));
      if (name === 'password.pdf') {
        const field = page.locator('input[type="password"]').first();
        await field.waitFor({ timeout: 30000 });
        await field.fill('open-sesame');
        await field.press('Enter');
        await expect(addButton(page)).toBeVisible({ timeout: 30000 });
      }
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(1500);
      await headersRead(seen);
      const paths = seen
        .slice(atPick)
        .filter((request) => !request.url.startsWith('blob:'))
        .map((request) => new URL(request.url).pathname);
      // The placer is asked for before the reading starts: before the first request for qpdf's WebAssembly, which the read needs.
      const placer = paths.findIndex((path) => /\/PagePlacer\.[A-Za-z0-9_-]{8}\.js$/.test(path));
      const styles = paths.findIndex((path) => /\/PagePlacer\.[A-Za-z0-9_-]{8}\.css$/.test(path));
      const wasm = paths.findIndex((path) => /\/qpdf-[A-Za-z0-9_-]{8}\.wasm$/.test(path));
      expect(placer, name).toBeGreaterThanOrEqual(0);
      expect(styles, name).toBeGreaterThanOrEqual(0);
      expect(wasm, name).toBeGreaterThanOrEqual(0);
      expect(placer, `${name}: the placer before the read`).toBeLessThan(wasm);
      expect(violations(seen.slice(atPick), new URL(baseURL!).origin, [name, 'open-sesame'], harnessFiles()), name).toEqual([]);
      // Judged by the uniform-requests rules: each file once against the harness build's list. qpdf's WebAssembly is asked
      // for once per qpdf instance, which follows the file (a named exception of add-uniform-requests), so lines count once.
      const got = [...new Set(paths.map((path) => `GET ${path}`))];
      const expected = harnessFiles()
        .filter((path) => !beforePick.has(path))
        .map((path) => `GET ${path}`);
      const record: InputRecord = { label: name, phases: [{ what: 'the pick', expected, got }], gaps: [] };
      problems.push(...recordProblems('/harness-placement', record));
      records.push(record);
      await context.close();
    }
    problems.push(...acrossInputs('/harness-placement', records, 'the pick'));
    expect(problems).toEqual([]);
  });

  test('a placer chunk refused at the first pick: the failure heading takes focus, says to reload, offers no button, and the chunk is asked for once @desktop', async ({ page }) => {
    await open(page);
    let asked = 0;
    await page.route(/PagePlacer\.[A-Za-z0-9_-]{8}\.js$/, (route) => {
      asked += 1;
      return route.abort();
    });
    const failed = page.getByRole('heading', { name: 'The test list was not made.' });
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(failed).toBeVisible({ timeout: 30000 });
    await expect(failed).toBeFocused();
    await expect(page.getByText(placerLoadWords)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go back to your file' })).toHaveCount(0);
    await expect(page.locator('.pp-placement')).toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(asked).toBe(1);
  });

  test('a placer chunk refused at a first pick of a damaged file shows the same failure, with no button, asked for once @desktop', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL });
    const page = await context.newPage();
    try {
      await open(page);
      let asked = 0;
      await page.route(/PagePlacer\.[A-Za-z0-9_-]{8}\.js$/, (route) => {
        asked += 1;
        return route.abort();
      });
      await picker(page).setInputFiles(fixture('damaged-xref.pdf'));
      const failed = page.getByRole('heading', { name: 'The test list was not made.' });
      await expect(failed).toBeVisible({ timeout: 30000 });
      await expect(failed).toBeFocused();
      await expect(page.getByText(placerLoadWords)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Go back to your file' })).toHaveCount(0);
      await page.waitForTimeout(1000);
      expect(asked).toBe(1);
    } finally {
      await context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Large files, generated as the other tools' large-file tests are.

test.describe('large files', () => {
  test('a file of 120,000 pages: pages 120,000 and 60,000 typed and drawn, Previous and Next, a box on the last page sent to the engine @desktop', async ({ page }) => {
    test.setTimeout(600_000);
    const path = join(tmpdir(), 'pdfkaro-many-pages.pdf');
    if (!existsSync(path)) execFileSync(process.execPath, [join(here, '../../fixtures/make-many-pages.mjs'), tmpdir()], { stdio: 'ignore' });
    const started = Date.now();
    await open(page);
    await picker(page).setInputFiles(path);
    await expect(addButton(page)).toBeVisible({ timeout: 240000 });
    await expect(page.getByText('of 120,000', { exact: true })).toBeVisible();
    await pageField(page).fill('120000');
    await pageField(page).press('Enter');
    await expect(page.getByRole('img', { name: 'Page 120,000 of 120,000' })).toBeVisible({ timeout: 60000 });
    await pageField(page).fill('60000');
    await pageField(page).press('Enter');
    await expect(page.getByRole('img', { name: 'Page 60,000 of 120,000' })).toBeVisible({ timeout: 60000 });
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(pageField(page)).toHaveValue('60001');
    await page.getByRole('button', { name: 'Previous page' }).click();
    await pageField(page).fill('120000');
    await pageField(page).press('Enter');
    await expect(page.getByRole('img', { name: 'Page 120,000 of 120,000' })).toBeVisible({ timeout: 60000 });
    await addBox(page);
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toBeFocused({ timeout: 480000 });
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download' }).click();
    expect(readFileSync((await (await download).path())!, 'utf8')).toMatch(/^1 page 120000 /);
    test.info().annotations.push({ type: 'time', description: `120,000 pages: ${Math.round((Date.now() - started) / 1000)} s` });
  });

  test('a file over 100 MB: page 1 drawn, a box placed and sent @desktop', async ({ page }) => {
    test.setTimeout(600_000);
    const path = join(tmpdir(), 'pdfkaro-e2e-large.pdf');
    if (!existsSync(path)) execFileSync(process.execPath, [join(here, '../../fixtures/make-large.mjs'), path], { stdio: 'ignore' });
    const started = Date.now();
    await open(page);
    await picker(page).setInputFiles(path);
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 240000 });
    await addBox(page);
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toBeFocused({ timeout: 480000 });
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download' }).click();
    expect(readFileSync((await (await download).path())!, 'utf8')).toMatch(/^1 page 1 /);
    test.info().annotations.push({ type: 'time', description: `over 100 MB: ${Math.round((Date.now() - started) / 1000)} s` });
  });
});
