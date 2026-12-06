// Items of several kinds in the shared page placement (add-placement-contents), on the third harness page, which only
// the harness build holds: at a phone width with touch and a desktop width with a mouse and keyboard, the pointer and
// keyboard cases also in Firefox. A box (no words, with a note) and a label (up to 20 characters of words).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { expectNothingStored, headersRead, traces, violations, watch } from '../no-upload';
import { built, filesOf, sharedFiles, staticClosure } from '../tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../../fixtures', name);
const root = 'dist-harness';
const slug = 'harness-placement-kinds';

const picker = (page: Page) => page.locator('input[type=file]').first();
const kindField = (page: Page) => page.getByRole('combobox', { name: 'What to add' });
const addButton = (page: Page) => page.getByRole('button', { name: 'Add it on this page' });
const mainButton = (page: Page) => page.getByRole('button', { name: 'List the boxes and download' });
const status = (page: Page) => page.locator('[role=status]').first();
const boxes = (page: Page) => page.locator('.pp-box');
const shownNames = (page: Page) => page.locator('.pp-box .pp-name');
const words = (page: Page) => page.getByRole('textbox', { name: 'Words' });
const whyNot = (page: Page) => page.locator(`#${slug}-why-not`);
const heightField = (page: Page) => page.getByRole('textbox', { name: 'Height (mm)' });
const note = 'Test words. A box holds no words.';
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function pickAndRead(page: Page, name = 'text.pdf') {
  await page.goto(`/${slug}`);
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await picker(page).setInputFiles(fixture(name));
  await expect(addButton(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
}

/** Adds an item of a kind and waits until its box is drawn. */
async function add(page: Page, kind: 'box' | 'label') {
  const before = await boxes(page).count();
  await kindField(page).selectOption(kind);
  await addButton(page).click();
  await expect(boxes(page)).toHaveCount(before + 1);
}

/** The downloaded test report of a finished job. */
async function report(page: Page): Promise<string> {
  await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toBeFocused({ timeout: 60000 });
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  return readFileSync((await (await download).path())!, 'utf8');
}

test.describe('kinds of item on the harness page', () => {
  test('once read: the count line, then "What to add" with Box chosen, then the add button; focus on the drop-down; the main button waiting', async ({ page }) => {
    await pickAndRead(page);
    await expect(kindField(page)).toBeFocused();
    await expect(kindField(page)).toHaveValue('box');
    expect(await kindField(page).locator('option').allTextContents()).toEqual(['Box', 'Label']);
    const order = await page.evaluate(() => {
      const at = (element: Element | null) => (element ? element.getBoundingClientRect().top : -1);
      return {
        count: at([...document.querySelectorAll('.pp-note')].find((each) => each.textContent === 'No items placed yet.') ?? null),
        kind: at(document.querySelector('select')),
        add: at([...document.querySelectorAll('button')].find((each) => each.textContent === 'Add it on this page') ?? null),
      };
    });
    expect(order.count).toBeGreaterThan(0);
    expect(order.count).toBeLessThan(order.kind);
    expect(order.kind).toBeLessThan(order.add);
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(whyNot(page)).toHaveText('Add an item first.');
    // A native control at least 44 CSS pixels tall.
    expect((await kindField(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await noSidewaysScroll(page);
  });

  test('adding labels: each named within its kind, its short name inside it, focus to its words field, the drop-down kept, and the add row before its fields @pointer', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'label');
    await expect(words(page)).toBeFocused();
    await add(page, 'label');
    await expect(words(page)).toBeFocused();
    await expect(kindField(page)).toHaveValue('label');
    await expect(boxes(page).nth(0)).toHaveAccessibleName(/^Label 1 on page 1, /);
    await expect(boxes(page).nth(1)).toHaveAccessibleName(/^Label 2 on page 1, /);
    await expect(shownNames(page)).toHaveText(['Label 1', 'Label 2']);
    await expect(shownNames(page).first()).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByRole('group', { name: 'Label 2 on page 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove label 2' })).toBeVisible();
    // Under the preview: the count line, the add row, then the label's group (legend, words, place fields, remove last).
    const tops = await page.evaluate(() => {
      const top = (element: Element | null | undefined) => element?.getBoundingClientRect().top ?? -1;
      const buttons = [...document.querySelectorAll('button')];
      const fieldset = document.querySelector('.pp-fields');
      return {
        add: top(buttons.find((each) => each.textContent === 'Add it on this page')),
        legend: top(fieldset?.querySelector('legend')),
        words: top([...document.querySelectorAll('label')].find((each) => each.textContent === 'Words')),
        left: top([...document.querySelectorAll('label')].find((each) => each.textContent === 'From the left edge (mm)')),
        remove: top(buttons.find((each) => each.textContent === 'Remove label 2')),
        inFieldset: fieldset?.contains(buttons.find((each) => each.textContent === 'Remove label 2') ?? null) ?? false,
      };
    });
    expect(tops.add).toBeLessThan(tops.legend);
    expect(tops.legend).toBeLessThan(tops.words);
    expect(tops.words).toBeLessThan(tops.left);
    expect(tops.left).toBeLessThan(tops.remove);
    expect(tops.inFieldset).toBe(true);
    await noSidewaysScroll(page);
  });

  test('a box: focus on the new box; numbers within each kind after a removal; the count line in the placement\'s own words @pointer', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'box');
    await expect(boxes(page).nth(0)).toBeFocused();
    await expect(boxes(page).nth(0)).toHaveAccessibleName(/^Box 1 on page 1, /);
    await add(page, 'label');
    await add(page, 'box');
    await expect(boxes(page).nth(2)).toHaveAccessibleName(/^Box 2 on page 1, /);
    await boxes(page).nth(0).focus();
    await page.getByRole('button', { name: 'Remove box 1' }).click();
    await expect(status(page)).toHaveText('Box 1 removed.');
    await expect(boxes(page)).toHaveCount(2);
    await expect(boxes(page).nth(0)).toHaveAccessibleName(/^Label 1 on page 1, /);
    await expect(boxes(page).nth(1)).toHaveAccessibleName(/^Box 1 on page 1, /);
    await expect(page.getByText('2 items on this page, 2 items in all.')).toBeVisible();
  });

  test('the drop-down is reached by Tab before the add button and changed by the arrow keys without adding anything @keyboard', async ({ page }) => {
    await pickAndRead(page);
    await expect(kindField(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(kindField(page)).toHaveValue('label');
    await expect(boxes(page)).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(addButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(boxes(page)).toHaveCount(1);
    await expect(words(page)).toBeFocused();
    // The short name is not read again beside the box's name.
    await expect(boxes(page).first()).toHaveAccessibleName(/^Label 1 on page 1, [\d.]+ mm from the left/);
  });

  test("a box's note: under its legend, read with the box, never said by the status region; a label shows none @keyboard", async ({ page }) => {
    await pickAndRead(page, 'text.pdf');
    await add(page, 'box');
    const shown = page.getByText(note, { exact: true });
    await expect(shown).toBeVisible();
    await expect(boxes(page).first()).toHaveAccessibleDescription(new RegExp(`${note.replaceAll('.', '\\.')}$`));
    await expect(status(page)).not.toContainText(note);
    // The legend, then the note, before the place fields.
    const legendTop = (await page.locator('.pp-fields legend').boundingBox())!.y;
    const noteTop = (await shown.boundingBox())!.y;
    const leftTop = (await page.getByRole('textbox', { name: 'From the left edge (mm)' }).boundingBox())!.y;
    expect(legendTop).toBeLessThan(noteTop);
    expect(noteTop).toBeLessThan(leftTop);
    await add(page, 'label');
    await expect(shown).toHaveCount(0);
    // Chosen by focus.
    await boxes(page).first().focus();
    await expect(shown).toBeVisible();
    // After a page change and back.
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('img', { name: 'Page 2 of 3' })).toBeVisible({ timeout: 30000 });
    await expect(shown).toHaveCount(0);
    await page.getByRole('button', { name: 'Previous page' }).click();
    await expect(page.getByRole('img', { name: 'Page 1 of 3' })).toBeVisible({ timeout: 30000 });
    await expect(shown).toBeVisible();
  });

  test('a thin box shows no short name; a large one does', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'label');
    await expect(shownNames(page)).toHaveText(['Label 1']);
    await heightField(page).fill('4.3');
    await heightField(page).press('Enter');
    await expect(boxes(page).first()).toHaveAccessibleName(/4\.3 mm tall$/);
    await expect(shownNames(page)).toHaveCount(0);
  });

  test('the words field: no suggestions, "done", no name; the words kept when another item is chosen; Enter never starts the job @keyboard', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'label');
    await expect(words(page)).toHaveAttribute('autocomplete', 'off');
    await expect(words(page)).toHaveAttribute('spellcheck', 'false');
    await expect(words(page)).toHaveAttribute('enterkeyhint', 'done');
    expect(await words(page).getAttribute('name')).toBeNull();
    expect(await words(page).evaluate((input) => (input as HTMLInputElement).form)).toBeNull();
    await page.keyboard.type('Paid');
    await expect(words(page)).toHaveValue('Paid');
    await page.keyboard.press('Enter');
    await expect(words(page)).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Your test list is ready' })).toHaveCount(0);
    await add(page, 'box');
    await expect(words(page)).toHaveCount(0);
    await boxes(page).first().focus();
    await expect(words(page)).toHaveValue('Paid');
    // Focus stays on the box chosen, never moved into its field.
    await expect(boxes(page).first()).toBeFocused();
  });

  test('the main button waits for the words: none, refused, too many, on another page; fixed or removed, it works', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'box');
    await add(page, 'label');
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(whyNot(page)).toHaveText('Type the words for label 1 on page 1 first.');
    await expect(mainButton(page)).toHaveAccessibleDescription(/Type the words for label 1 on page 1 first\./);
    await words(page).fill('Пейд');
    await expect(page.locator('.pp-fields').getByText('Some characters cannot be used.', { exact: true })).toBeVisible();
    // Said once by the status region when it first appears.
    await expect(status(page)).toHaveText('Some characters cannot be used.');
    await expect(words(page)).toHaveAccessibleDescription(/^Some characters cannot be used\./);
    await expect(whyNot(page)).toHaveText('Label 1 on page 1: Some characters cannot be used.');
    await expect(mainButton(page)).toHaveAccessibleDescription(/Label 1 on page 1: Some characters cannot be used\./);
    // Said once, under the button, not again by the field's own sentence (stage 2, UX 1).
    const described = await mainButton(page).evaluate((button) => button.getAttribute('aria-describedby') ?? '');
    expect(described.split(' ').filter((id) => id.includes('-words-'))).toEqual([]);
    const read = await page.evaluate((ids) => ids.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' '), described);
    expect(read.match(/Some characters cannot be used\./g) ?? []).toHaveLength(1);
    await expect(words(page)).toHaveValue('Пейд');
    await words(page).fill('a'.repeat(25));
    await expect(whyNot(page)).toHaveText('Label 1 on page 1: This text has 25 characters. Use 20 or fewer.');
    await words(page).fill('Paid');
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    // A label with no words on page 3, page 1 shown.
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('img', { name: 'Page 3 of 3' })).toBeVisible({ timeout: 30000 });
    await add(page, 'label');
    await page.getByRole('textbox', { name: 'Page' }).fill('1');
    await page.getByRole('textbox', { name: 'Page' }).press('Enter');
    await expect(page.getByRole('img', { name: 'Page 1 of 3' })).toBeVisible({ timeout: 30000 });
    await expect(whyNot(page)).toHaveText('Type the words for label 2 on page 3 first.');
    // Removed, the main button works again.
    await page.getByRole('textbox', { name: 'Page' }).fill('3');
    await page.getByRole('textbox', { name: 'Page' }).press('Enter');
    await expect(page.getByRole('img', { name: 'Page 3 of 3' })).toBeVisible({ timeout: 30000 });
    await page.getByRole('button', { name: 'Remove label 2' }).click();
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('a refused-words sentence is said again for another item with the same problem after a removal (stage 2, code 3)', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'label');
    await words(page).fill('a'.repeat(25));
    await expect(status(page)).toHaveText('This text has 25 characters. Use 20 or fewer.');
    await add(page, 'label');
    await boxes(page).first().focus();
    await page.getByRole('button', { name: 'Remove label 1' }).click();
    await expect(status(page)).toHaveText('Label 1 removed.');
    await boxes(page).first().focus();
    await words(page).fill('b'.repeat(25));
    await expect(status(page)).toHaveText('This text has 25 characters. Use 20 or fewer.');
  });

  test('removing a label takes its words with it', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'label');
    await words(page).fill('Paid');
    await add(page, 'label');
    await boxes(page).first().focus();
    await page.getByRole('button', { name: 'Remove label 1' }).click();
    await expect(boxes(page)).toHaveCount(1);
    await expect(boxes(page).first()).toHaveAccessibleName(/^Label 1 on page 1, /);
    await boxes(page).first().focus();
    await expect(words(page)).toHaveValue('');
  });

  test('the engine is sent each kind and words, and lists the kinds and lengths only', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'box');
    await add(page, 'label');
    await words(page).fill(' Paid ');
    await mainButton(page).click();
    const text = await report(page);
    expect(text).toMatch(/^1 page 1 .* kind box\n2 page 1 .* kind label characters 4\n$/);
    expect(text).not.toContain('Paid');
  });

  test('words kept through Cancel, a failure and "Go back to your file"; cleared by "Choose another file", "Start again" and removing the file', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'box');
    await add(page, 'label');
    await words(page).fill('Paid');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    await mainButton(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    release();
    // Back on the file, the first item on the page is chosen; the label still holds its words.
    await expect(boxes(page)).toHaveCount(2, { timeout: 30000 });
    await boxes(page).nth(1).focus();
    await expect(words(page)).toHaveValue('Paid');
    await page.unroute(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/);
    await page.route(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/, (route) => route.abort());
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'The test list was not made.' })).toBeVisible({ timeout: 30000 });
    await page.unroute(/qpdf-[A-Za-z0-9_-]{8}\.wasm$/);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(boxes(page)).toHaveCount(2, { timeout: 30000 });
    await boxes(page).nth(1).focus();
    await expect(words(page)).toHaveValue('Paid');
    // The box's note is shown again when it is chosen after "Go back to your file".
    await boxes(page).first().focus();
    await expect(page.getByText(note, { exact: true })).toBeVisible();
    // "Choose another file": nothing kept.
    await page.getByLabel('Choose another file').setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    await expect(words(page)).toHaveCount(0);
    // "Start again": nothing kept.
    await add(page, 'label');
    await words(page).fill('Paid');
    await mainButton(page).click();
    await report(page);
    await page.getByRole('button', { name: 'Start again' }).click();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    // Removing the file: nothing kept.
    await add(page, 'label');
    await words(page).fill('Paid');
    await page.getByRole('button', { name: /^Remove text\.pdf|^Remove$/ }).first().click();
    await expect(picker(page)).toBeAttached();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    await expect(words(page)).toHaveCount(0);
  });

  test('leaving the page: no item and no word is shown again from the back-forward cache', async ({ page }) => {
    await pickAndRead(page);
    await add(page, 'label');
    await words(page).fill('Paid');
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await expect(boxes(page)).toHaveCount(0);
    await expect(words(page)).toHaveCount(0);
    expect(await page.content()).not.toContain('Paid');
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.getByText('No items placed yet.')).toBeVisible({ timeout: 30000 });
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(whyNot(page)).toHaveText('Add an item first.');
  });

  test('contents the engine refuses: the placement failure, and "Go back to your file" shows every item with its words', async ({ page }) => {
    // Stands in for a crafted page: the job message's words are changed on their way to the worker, the page's own kept.
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
        const run = message as { type?: string; options?: { items?: { kind: string; text?: string }[] } };
        if (run?.type === 'run' && Array.isArray(run.options?.items)) {
          run.options.items = run.options.items.map((item) => (item.kind === 'label' ? { ...item, text: 'Пейд' } : item));
        }
        return (send as (...args: unknown[]) => void).call(this, message, ...rest);
      } as typeof Worker.prototype.postMessage;
    });
    await pickAndRead(page);
    await add(page, 'box');
    await add(page, 'label');
    await words(page).fill('Paid');
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'The test list was not made.' })).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('Where the item goes could not be used. Go back to your file and place it again.')).toBeVisible();
    expect(await page.content()).not.toContain('Пейд');
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(boxes(page)).toHaveCount(2, { timeout: 30000 });
    await boxes(page).nth(1).focus();
    await expect(words(page)).toHaveValue('Paid');
  });

  test('200% text and dark mode: nothing scrolls sideways, and the short names keep the boxes\' fixed colours', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await pickAndRead(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await add(page, 'label');
    await add(page, 'box');
    await noSidewaysScroll(page);
    const colours = await shownNames(page).first().evaluate((element) => {
      const style = getComputedStyle(element);
      return { text: style.color, ground: style.backgroundColor };
    });
    expect(colours).toEqual({ text: 'rgb(22, 24, 29)', ground: 'rgb(255, 255, 255)' });
  });
});

// ---------------------------------------------------------------------------
// The no-upload promise with typed words as secrets, judged by the shared rules against the harness build's own files.

const hash = '[A-Za-z0-9_-]{8}';
function harnessFiles(): string[] {
  const files = built(root);
  const out = new Set<string>();
  for (const name of files.filter((each) => sharedFiles.test(each) || new RegExp(`^PagePlacer\\.${hash}\\.(js|css)$`).test(each))) for (const each of name.endsWith('.js') ? staticClosure(name, files, root) : [name]) out.add(each);
  const engine = files.find((each) => new RegExp(`^engine-${hash}\\.js$`).test(each));
  if (!engine) throw new Error('No harness engine file in dist-harness/.');
  for (const each of staticClosure(engine, files, root)) out.add(each);
  for (const each of filesOf(['qpdf', 'pdfjs'], files, root)) out.add(each);
  return [...out].map((name) => `/_astro/${name}`).sort();
}

test.describe('item words never leave the page', () => {
  test('a box and a label with typed words, the job and its report: only listed files, nothing holding a secret, nothing stored, the console clean, the report holding lengths only @desktop', async ({ page, context, baseURL }) => {
    const said: string[] = [];
    page.on('console', (message) => said.push(message.text()));
    // The workers' own consoles too: the page's console event may not carry them.
    page.on('worker', (worker) => worker.on('console', (message) => said.push(message.text())));
    await page.goto(`/${slug}`);
    await page.waitForLoadState('networkidle');
    await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
    const seen = watch(context, page);
    const address = page.url();
    await picker(page).setInputFiles(fixture('text.pdf'));
    await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 30000 });
    await add(page, 'box');
    await add(page, 'label');
    await words(page).fill('Jq5label Vx2word');
    await mainButton(page).click();
    const text = await report(page);
    await headersRead(seen);
    const secrets = ['text.pdf', 'Ordinary document', 'Jq5label', 'Vx2word'];
    expect(violations(seen, new URL(baseURL!).origin, secrets, harnessFiles())).toEqual([]);
    expect(page.url()).toBe(address);
    await expectNothingStored(page, context);
    const { title } = await traces(page, context);
    for (const word of ['Jq5label', 'Vx2word']) {
      expect(title).not.toContain(word);
      expect(said.join('\n')).not.toContain(word);
      expect(text).not.toContain(word);
    }
    expect(text).toMatch(/kind label characters 16\n$/);
  });
});
