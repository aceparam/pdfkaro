// Edit metadata, Header and footer, Bates numbering, Edit bookmarks and Remove metadata (add-details-tools) in a real
// browser, at a phone width and a desktop width, with the real engines: choosing a file, what holds the main button, the
// job and the downloaded file read back with PDF.js, a file with a password, a damaged file, going back, starting again,
// and the promise that nothing about a file or what was typed leaves the device or stays in the browser.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createQpdf } from '../../src/engines/qpdf';
import { tools } from '../../src/tools/registry';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { headersRead, traces, violations, watch } from './no-upload';
import { heldTag } from './pages';
import { expectRepairLink } from './repair-link';
import { toolFiles } from './tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => join(here, '../fixtures', name);
const password = 'open-sesame';

type Read = { pages: string[][]; info: Record<string, unknown>; xmp: string | undefined; outline: Entry[] };
type Entry = { title: string; items: Entry[] };

/** One tool: how to reach a job, the words a reader types, and what the new file must hold. */
type Case = {
  id: string;
  /** Types what the job needs, with the file read. */
  give: (page: Page) => Promise<void>;
  /** Every word typed, looked for in each request. */
  typed: string[];
  /** The file given back, read by PDF.js; `given` is what was read from the file chosen. */
  check: (read: Read, given: Read) => void;
  /** The control that gets focus once a file is read. */
  first: (page: Page) => ReturnType<Page['locator']>;
};

const cases: Case[] = [
  {
    id: 'edit-metadata',
    first: (page) => page.getByRole('heading', { name: 'Details of this file' }),
    give: async (page) => {
      await page.getByLabel('Title', { exact: true }).fill('Qz7 वार्षिक रिपोर्ट');
      await page.getByLabel('Author', { exact: true }).fill('Kv4wm & Sons');
    },
    typed: ['Qz7', 'वार्षिक', 'Kv4wm'],
    check: (read, given) => {
      expect(read.info).toMatchObject({ Title: 'Qz7 वार्षिक रिपोर्ट', Author: 'Kv4wm & Sons', Producer: given.info.Producer });
      expect(read.xmp).toContain('Qz7 वार्षिक रिपोर्ट');
      expect(read.xmp).toContain('Kv4wm &amp; Sons');
      expect(read.pages).toEqual(given.pages);
    },
  },
  {
    id: 'header-footer',
    first: (page) => page.getByRole('radio', { name: 'A header, at the top' }),
    give: async (page) => {
      await page.getByRole('radio', { name: 'Both' }).check();
      await page.getByRole('textbox', { name: 'Header text' }).fill('Qz7 top line');
      await page.getByRole('textbox', { name: 'Footer text' }).fill('Kv4wm foot line');
      await page.getByRole('group', { name: 'Where the footer goes' }).getByRole('radio', { name: 'Right' }).check();
    },
    typed: ['Qz7', 'Kv4wm'],
    check: (read, given) => {
      expect(read.pages).toEqual(given.pages.map((items) => [...items, 'Qz7 top line', 'Kv4wm foot line']));
      expect(read.outline).toEqual(given.outline);
    },
  },
  {
    id: 'bates-numbering',
    first: (page) => page.getByRole('textbox', { name: 'First number, with any letters before it' }),
    give: async (page) => page.getByRole('textbox', { name: 'First number, with any letters before it' }).fill('Qz7Kv000099'),
    typed: ['Qz7Kv'],
    check: (read, given) => expect(read.pages).toEqual(given.pages.map((items, at) => [...items, `Qz7Kv${String(99 + at).padStart(6, '0')}`])),
  },
  {
    id: 'edit-bookmarks',
    first: (page) => page.getByRole('heading', { name: 'Bookmarks in this file' }),
    give: async (page) => page.getByLabel('New bookmark to page 2', { exact: true }).fill('Qz7 दूसरा पृष्ठ'),
    typed: ['Qz7', 'दूसरा'],
    check: (read, given) => {
      expect(read.outline.map((each) => each.title)).toEqual([...given.outline.map((each) => each.title), 'Qz7 दूसरा पृष्ठ']);
      expect(read.pages).toEqual(given.pages);
      expect(read.info.Title).toBe(given.info.Title);
    },
  },
  {
    id: 'remove-metadata',
    first: (page) => mainButton(page, 'remove-metadata'),
    give: async () => {},
    typed: [],
    check: (read, given) => {
      for (const key of ['Title', 'Author', 'Producer', 'Creator', 'CreationDate', 'ModDate']) expect(read.info[key], key).toBeUndefined();
      expect(read.xmp).toBeUndefined();
      expect(read.pages).toEqual(given.pages);
      expect(read.outline).toEqual(given.outline);
    },
  },
];

const toolOf = (id: string) => tools.find((tool) => tool.id === id)!;
const widgetOf = (id: string) => toolOf(id).widget!;
const pathOf = (id: string) => `/${toolOf(id).pages[0]!.slug}`;
const mainButton = (page: Page, id: string) => page.getByRole('button', { name: widgetOf(id).actionLabel });
const resultHeading = (page: Page, id: string) => page.getByRole('heading', { name: widgetOf(id).doneHeading });
const rows = (page: Page) => page.locator('astro-island ol > li');
const passwordField = (page: Page) => page.getByLabel(/^Password for /);
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function openPage(page: Page, id: string) {
  await page.goto(pathOf(id));
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

type Given = string | { name: string; mimeType: string; buffer: Buffer };
const pick = (page: Page, file: Given) => page.locator('input[type=file]').first().setInputFiles(typeof file === 'string' ? fixture(file) : file);
const under = (name: string, bytes: Uint8Array): Given => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });

async function pickReady(page: Page, each: Case, file: Given, typedPassword?: string) {
  await pick(page, file);
  if (typedPassword !== undefined) {
    await expect(passwordField(page)).toBeFocused({ timeout: 30_000 });
    await passwordField(page).fill(typedPassword);
    await page.keyboard.press('Enter');
  }
  await expect(rows(page).first()).toContainText(typeof file === 'string' ? file : file.name);
  await expect(rows(page).filter({ hasText: /Getting ready|Trying the password/ })).toHaveCount(0, { timeout: 30_000 });
  await expect(each.first(page)).toBeVisible({ timeout: 60_000 });
}

async function runAndDownload(page: Page, id: string, atResult?: () => Promise<void>) {
  await expect(mainButton(page, id)).not.toHaveAttribute('aria-disabled', 'true');
  await mainButton(page, id).click();
  await expect(resultHeading(page, id)).toBeFocused({ timeout: 90_000 });
  await atResult?.();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await download;
  return { name: done.suggestedFilename(), bytes: new Uint8Array(readFileSync((await done.path())!)) };
}

/** What PDF.js, which wrote none of it, reads: each page's words, the details, the XMP record and the bookmarks. */
async function read(bytes: Uint8Array, typedPassword?: string): Promise<Read> {
  const doc = await getDocument({ data: new Uint8Array(bytes), password: typedPassword, verbosity: 0 }).promise;
  const pages: string[][] = [];
  for (let at = 1; at <= doc.numPages; at += 1) {
    const { items } = await (await doc.getPage(at)).getTextContent();
    pages.push(items.flatMap((item) => ('str' in item && item.str.trim() !== '' ? [item.str] : [])));
  }
  const { info, metadata } = await doc.getMetadata();
  const entries = (list: { title: string; items: unknown[] }[] | null): Entry[] => (list ?? []).map((each) => ({ title: each.title, items: entries(each.items as { title: string; items: unknown[] }[]) }));
  const outline = entries((await doc.getOutline()) as { title: string; items: unknown[] }[] | null);
  const xmp = metadata ? (metadata as unknown as { getRaw(): string }).getRaw() : undefined;
  await doc.loadingTask.destroy();
  return { pages, info: info as Record<string, unknown>, xmp, outline };
}

const qpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
async function sound(bytes: Uint8Array) {
  const tool = await qpdf();
  tool.write('/r.pdf', bytes);
  const { code, out } = tool.call(['--check', '/r.pdf']);
  expect(code, out).toBe(0);
  expect(out).toContain('File is not encrypted');
}

for (const each of cases) {
  const { id } = each;
  const words = toolOf(id).pages[0]!;
  test.describe(words.name, heldTag(id), () => {
    test('the page, a job on rich.pdf, its notes and next steps, and the new file read back', async ({ page }) => {
      test.setTimeout(120_000);
      await openPage(page, id);
      await expect(page).toHaveTitle(words.title);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(words.heading);
      await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
      await pickReady(page, each, 'rich.pdf');
      await expect(rows(page).first()).toContainText('2 pages');
      // Everything the job needs is held for, and said, until it is given.
      if (each.typed.length > 0) await expect(mainButton(page, id)).toHaveAttribute('aria-disabled', 'true');
      await each.give(page);
      await noSidewaysScroll(page);
      const names = toolOf(id).nextSteps.map((slug) => tools.flatMap((tool) => tool.pages).find((at) => at.slug === slug)!.name);
      const { name, bytes } = await runAndDownload(page, id, async () => {
        for (const note of widgetOf(id).resultNotes ?? []) await expect(page.locator('astro-island').getByText(note)).toBeVisible();
        await expectNextSteps(page, names);
      });
      expect(name).toBe(`rich-${widgetOf(id).outputSuffix}.pdf`);
      await sound(bytes);
      each.check(await read(bytes), await read(readFileSync(fixture('rich.pdf'))));
      await noSidewaysScroll(page);

      await page.getByRole('button', { name: 'Start again' }).click();
      await expect(rows(page)).toHaveCount(0);
      // What was typed is forgotten: the next file starts afresh.
      if (each.typed.length > 0) {
        await pickReady(page, each, 'text.pdf');
        await expect(mainButton(page, id)).toHaveAttribute('aria-disabled', 'true');
        for (const box of await page.locator('astro-island input[type=text]').all()) for (const word of each.typed) expect(await box.inputValue()).not.toContain(word);
      }
    });

    test('a file with a password under a telling name: a wrong one, the right one, then a job with nothing sent and nothing kept', async ({ page, context, baseURL }) => {
      test.setTimeout(120_000);
      const consoleText: string[] = [];
      page.on('console', (message) => consoleText.push(message.text()));
      await openPage(page, id);
      const seen = watch(context, page);
      const file = under('zq8report.pdf', readFileSync(fixture('password.pdf')));
      await pick(page, file);
      await expect(passwordField(page)).toBeFocused({ timeout: 30_000 });
      await passwordField(page).fill('wrong-guess');
      await page.keyboard.press('Enter');
      await expect(page.getByText('That password did not open the file. Check it and try again.')).toBeVisible({ timeout: 30_000 });
      await passwordField(page).fill(password);
      await page.keyboard.press('Enter');
      await expect(each.first(page)).toBeVisible({ timeout: 60_000 });
      await each.give(page);
      const secrets = ['zq8report', password, 'wrong-guess', 'An ordinary text document', ...each.typed];
      const names = toolOf(id).nextSteps.map((slug) => tools.flatMap((tool) => tool.pages).find((at) => at.slug === slug)!.name);
      const { name, bytes } = await runAndDownload(page, id, () => expectNextStepAddresses(page, secrets, names));
      expect(name).toBe(`zq8report-${widgetOf(id).outputSuffix}.pdf`);
      await sound(bytes);
      each.check(await read(bytes), await read(readFileSync(fixture('password.pdf')), password));

      await headersRead(seen);
      expect(violations(seen, new URL(baseURL!).origin, secrets, [...toolFiles(id).all])).toEqual([]);
      const held = await traces(page, context);
      expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [], title: words.title });
      expect(new URL(held.address).search + new URL(held.address).hash).toBe('');
      for (const secret of secrets) for (const line of consoleText) expect(line).not.toContain(secret);
    });

    test('a damaged file is not used, and Repair PDF is offered; a good file then takes its place', async ({ page }) => {
      await openPage(page, id);
      await pick(page, 'damaged-xref.pdf');
      await expect(page.getByRole('link', { name: 'Go to Repair PDF' })).toBeVisible({ timeout: 30_000 });
      await expect(each.first(page)).toHaveCount(0);
      // The button leaves the damaged file out, and the picker is back.
      await page.getByRole('button', { name: 'Choose another file' }).click();
      await pickReady(page, each, 'text.pdf');
      await expect(page.getByRole('link', { name: 'Go to Repair PDF' })).toHaveCount(0);
      // Last, as it follows the link.
      await pick(page, 'damaged-xref.pdf');
      await expect(page.getByRole('link', { name: 'Go to Repair PDF' })).toBeVisible({ timeout: 30_000 });
      await expectRepairLink(page);
    });

    test('Cancel stops a job on a long file and keeps what was typed', async ({ page }) => {
      test.setTimeout(120_000);
      await openPage(page, id);
      await pickReady(page, each, 'pages-500.pdf');
      await each.give(page);
      // The job's engine is held back, so Cancel always finds it running.
      let held: (() => void) | undefined;
      await page.route(new RegExp(`/_astro/${id}-`), async (route) => {
        await new Promise<void>((resolve) => (held = resolve));
        await route.continue().catch(() => {});
      });
      await mainButton(page, id).click();
      const cancel = page.getByRole('button', { name: 'Cancel' });
      await cancel.click({ timeout: 30_000 });
      held?.();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await expect(cancel).toHaveCount(0);
      await expect(mainButton(page, id)).toBeVisible();
      if (each.typed.length > 0) {
        const values = await page.locator('astro-island input[type=text]').evaluateAll((boxes) => boxes.map((box) => (box as HTMLInputElement).value));
        for (const word of each.typed) expect(values.some((value) => value.includes(word)), word).toBe(true);
      }
      await runAndDownload(page, id);
    });
  });
}

test.describe('Edit metadata, its boxes', heldTag('edit-metadata'), () => {
  test('shows what the file has, takes the keyboard alone, refuses a hidden character, and an emptied box takes the detail out', async ({ page }) => {
    const each = cases[0]!;
    await openPage(page, each.id);
    await pickReady(page, each, 'rich.pdf');
    await expect(each.first(page)).toBeFocused();
    await expect(page.getByText('Any letters can be used.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Page 1' })).toHaveCount(0);
    const title = page.getByLabel('Title', { exact: true });
    await expect(title).toHaveValue('Bookmarks, a link and an attachment');
    // Tab reaches the boxes in order; Enter moves on and never starts the job.
    await title.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Author', { exact: true })).toBeFocused();
    await page.keyboard.type('a\u202eb');
    await expect(page.getByRole('paragraph').filter({ hasText: 'Hidden characters, such as ones that turn text round, cannot be used.' })).toBeVisible();
    await expect(mainButton(page, each.id)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('“Author” needs a change.')).toBeVisible();
    await page.getByLabel('Author', { exact: true }).fill('');
    await title.fill('');
    const { bytes } = await runAndDownload(page, each.id);
    const found = await read(bytes);
    expect(found.info.Title).toBeUndefined();
    expect(found.xmp ?? '').not.toContain('attachment');
  });
});

test.describe('Edit bookmarks, its boxes', heldTag('edit-bookmarks'), () => {
  test('renames, removes and adds in one job, then goes back with the titles kept', async ({ page }) => {
    const each = cases[3]!;
    await openPage(page, each.id);
    await pickReady(page, each, 'rich.pdf');
    await expect(page.getByLabel('Bookmark 1', { exact: true })).toHaveValue('Chapter one');
    await expect(page.getByLabel('Bookmark 2', { exact: true })).toHaveValue('Chapter two');
    await page.getByLabel('Bookmark 1', { exact: true }).fill('');
    await page.getByLabel('Bookmark 2', { exact: true }).fill('第二章');
    await page.getByLabel('New bookmark to page 1', { exact: true }).fill('Start');
    const { bytes } = await runAndDownload(page, each.id);
    expect((await read(bytes)).outline.map((entry) => entry.title)).toEqual(['Start', '第二章']);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(page.getByLabel('Bookmark 2', { exact: true })).toHaveValue('第二章');
    await expect(page.getByLabel('New bookmark to page 1', { exact: true })).toHaveValue('Start');
  });
});

test.describe('Header and footer, its choices', heldTag('header-footer'), () => {
  test('a hidden line is neither asked for nor drawn, and letters it cannot draw are refused', async ({ page }) => {
    const each = cases[1]!;
    await openPage(page, each.id);
    await pickReady(page, each, 'text.pdf');
    await expect(page.getByText('Type the header text first.')).toBeVisible();
    await page.getByRole('textbox', { name: 'Header text' }).fill('शीर्षक');
    await expect(page.getByRole('paragraph').filter({ hasText: 'Some characters cannot be used.' })).toBeVisible();
    await expect(mainButton(page, each.id)).toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('radio', { name: 'A footer, at the bottom' }).check();
    await expect(page.getByRole('textbox', { name: 'Header text' })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Footer text' }).fill('Only the foot');
    const { bytes } = await runAndDownload(page, each.id);
    for (const items of (await read(bytes)).pages) expect(items.at(-1)).toBe('Only the foot');
  });
});

test.describe('Bates numbering, its first number', heldTag('bates-numbering'), () => {
  test('letters alone are held with a sentence', async ({ page }) => {
    const each = cases[2]!;
    await openPage(page, each.id);
    await pickReady(page, each, 'text.pdf');
    await expect(each.first(page)).toBeFocused();
    await each.first(page).fill('ABC');
    await expect(page.getByText('End this text with a number, such as ABC000123.')).toBeVisible();
    await expect(mainButton(page, each.id)).toHaveAttribute('aria-disabled', 'true');
    await each.first(page).press('Enter');
    await expect(resultHeading(page, each.id)).toHaveCount(0);
    await each.first(page).fill('ABC9');
    // Enter does what the main button does.
    await each.first(page).press('Enter');
    await expect(resultHeading(page, each.id)).toBeFocused({ timeout: 60_000 });
  });
});
