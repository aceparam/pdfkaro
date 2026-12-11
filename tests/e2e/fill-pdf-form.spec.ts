// Fill a form in a real browser, at a phone width and a desktop width, with the real engine: choosing a file, the field
// list and its focus, every kind and reason of fill-kinds.pdf, refused answers, the held main button, filling and the
// downloaded file read back, long forms, replacing the file, files with a password, with no fields, turned away and
// damaged, Cancel, Start again, leaving the page, the keyboard path, the words below the tool, and the promise that
// nothing about a file or an answer leaves the device or reaches storage, the title, the address or either console.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { type BrowserContext, type ConsoleMessage, type Download, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNextStepAddresses, expectNextSteps } from './next-steps';
import { expectRepairLink } from './repair-link';
import { createQpdf } from '../../src/engines/qpdf';
import { headersRead, traces, violations, watch, type Seen } from './no-upload';
import { toolFiles } from './tool-files';
import { manyFields, xfaOnly } from './fill-files';
import { drawingBombForm } from '../unit/flatten-files';
import { heldTag } from './pages';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = (name: string) => join(here, '../fixtures', name);
const open = 'open-sesame';
/** The marked password of the form protected in the no-upload test. */
const marked = 'Qz7 pw#%@ Kv4';
const resultNotes = [
  'The form still works: you can change these answers later in your PDF reader. Fields this tool did not fill are left as they were.',
  "If the form was also made with Adobe's XFA, that part was removed so every reader shows your answers. A digital signature in the file is no longer valid. The new file has no password and no restrictions, even if the file you chose had them.",
];
const reasons = {
  signature: 'A signature field. Left as it is. You can sign it in a PDF reader afterwards.',
  script: 'This field runs a script. Left as it is. You can fill it in a PDF reader afterwards.',
  readOnly: 'The form does not allow changes to this field.',
  notYet: 'This tool cannot fill this kind of field yet. Left as it is. You can fill it in a PDF reader afterwards.',
  cannot: 'This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.',
};

const picker = (page: Page) => page.locator('input[type=file]').first();
const mainButton = (page: Page) => page.getByRole('button', { name: 'Fill in and download' });
const rows = (page: Page) => page.locator('astro-island ol > li');
const status = (page: Page) => page.locator('[role=status]').first();
const passwordField = (page: Page) => page.getByLabel(/^Password for /);
const listHeading = (page: Page) => page.getByRole('heading', { name: 'Fields in this form' });
const resultHeading = (page: Page) => page.getByRole('heading', { name: 'Your filled-in form is ready' });
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' });
const startAgain = (page: Page) => page.getByRole('button', { name: 'Start again' });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function openPage(page: Page) {
  await page.goto('/fill-pdf-form');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

type Given = string | { name: string; mimeType: string; buffer: Buffer };
async function pick(page: Page, file: Given) {
  await picker(page).setInputFiles(typeof file === 'string' ? fixture(file) : file);
}
const nameOf = (file: Given) => (typeof file === 'string' ? file : file.name);
const asFile = (name: string, bytes: Uint8Array): Given => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });

/** Picks a form and waits until its list heading has focus. */
async function pickForm(page: Page, file: Given, password?: string) {
  await pick(page, file);
  if (password !== undefined) {
    await expect(passwordField(page)).toBeFocused({ timeout: 30000 });
    await passwordField(page).fill(password);
    await page.keyboard.press('Enter');
  }
  await expect(rows(page).filter({ hasText: nameOf(file) })).toHaveCount(1, { timeout: 30000 });
  await expect(listHeading(page)).toBeFocused({ timeout: 60000 });
}

/** Presses the main button and downloads the result. */
async function fillAndDownload(page: Page, atResult?: () => Promise<void>): Promise<{ download: Download; bytes: Uint8Array }> {
  await mainButton(page).click();
  await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
  await atResult?.();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await download;
  return { download: done, bytes: new Uint8Array(readFileSync((await done.path())!)) };
}

const qpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));

/** Each widget's normal drawing, decoded, by its field's /T, as qpdf's JSON gives them (add-form-box-drawing). */
async function drawingsOf(bytes: Uint8Array): Promise<Record<string, string>> {
  const reader = await qpdf();
  reader.write('/r.pdf', bytes);
  const { out } = reader.call(['--json=2', '--json-key=qpdf', '--decode-level=generalized', '--json-stream-data=inline', '/r.pdf']);
  const objects = (JSON.parse(out) as { qpdf: [unknown, Record<string, { value?: Record<string, unknown>; stream?: { data?: string } }>] }).qpdf[1];
  const value = (ref: unknown) => (typeof ref === 'string' ? objects[`obj:${ref}`]?.value : undefined);
  const found: Record<string, string> = {};
  for (const entry of Object.values(objects)) {
    const widget = entry.value;
    if (!widget || widget['/Subtype'] !== '/Widget') continue;
    const named = typeof widget['/T'] === 'string' ? widget : value(widget['/Parent']);
    const ap = (typeof widget['/AP'] === 'string' ? value(widget['/AP']) : widget['/AP']) as Record<string, unknown> | undefined;
    const normal = ap?.['/N'];
    if (!named || typeof normal !== 'string') continue;
    found[String(named['/T']).replace(/^u:/, '')] = Buffer.from(objects[`obj:${normal}`]?.stream?.data ?? '', 'base64').toString('latin1');
  }
  return found;
}

/** The file's form fields as qpdf's JSON lists them, its encryption, and qpdf's check. */
async function readBack(bytes: Uint8Array) {
  const tool = await qpdf();
  tool.write('/r.pdf', bytes);
  const checked = tool.call(['--check', '/r.pdf']).code;
  // A fresh qpdf for the JSON: one that has already written will not write JSON.
  const reader = await qpdf();
  reader.write('/r.pdf', bytes);
  const { out } = reader.call(['--json=2', '--json-key=encrypt', '--json-key=acroform', '/r.pdf']);
  const json = JSON.parse(out) as { encrypt: { encrypted: boolean }; acroform: { hasacroform: boolean; fields: { fullname: string; value: unknown }[] } };
  return { checked, encrypted: json.encrypt.encrypted, form: json.acroform.hasacroform, values: Object.fromEntries(json.acroform.fields.map((field) => [field.fullname, field.value])) };
}

// Every test of this held tool's page carries its tag (hold-phase-2-tools, design decision 9): @held while the tool is held
// back, so they run in the full test build's projects only, and move to the published build when it is released. Not
// re-indented, so every multi-line string keeps its bytes.
test.describe('Fill a form', heldTag('fill-pdf-form'), () => {
test.describe('the page and choosing a file', () => {
  test('the title, heading and sentence; "Getting ready"; then form.pdf listed with its fields, focus on the list heading and the main button waiting', async ({ page }) => {
    await openPage(page);
    await expect(page).toHaveTitle('Fill in a PDF form in your browser - PDFkaro');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fill in a PDF form');
    await expect(page.getByText('Type into the fields of a PDF form, tick its boxes and pick its choices. Your file stays on your device.')).toBeVisible();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await pick(page, 'form.pdf');
    await expect(rows(page).filter({ hasText: 'Getting ready' }).or(rows(page).filter({ hasText: '1 page' }))).toHaveCount(1);
    await expect(listHeading(page)).toBeFocused({ timeout: 60000 });
    await expect(rows(page).first()).toContainText('1 page');
    await expect(page.getByRole('heading', { name: 'Page 1' })).toBeVisible();
    await expect(page.getByLabel('name', { exact: true })).toHaveValue('Sample text');
    await expect(page.getByLabel('agree', { exact: true })).not.toBeChecked();
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(mainButton(page)).toHaveAccessibleDescription('Change at least one field first.');
    // No text input carries an answer in a value attribute, and no control has a name but radio groups.
    expect(await page.locator('input[type=text][value]').count()).toBe(0);
    await noSidewaysScroll(page);
  });

  test('two files dropped at once: the first is listed, and the page says the tool takes one file; a file that is not a PDF is refused', async ({ page }) => {
    await openPage(page);
    const files = ['form.pdf', 'rich.pdf'].map((name) => ({ name, data: readFileSync(fixture(name)).toString('base64') }));
    await page.evaluate((given) => {
      const transfer = new DataTransfer();
      for (const { name, data } of given) transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: 'application/pdf' }));
      for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, files);
    await expect(page.getByText('This tool takes one file, so rich.pdf was not added.')).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await openPage(page);
    await pick(page, 'not-a-pdf.pdf');
    await expect(page.getByText('not-a-pdf.pdf is not a PDF, so it was not added.')).toBeVisible();
  });
});

test.describe('filling', () => {
  test('form.pdf: a tick and a typed answer, the job, the notes, and form-filled.pdf read back with the form still there', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pickForm(page, 'form.pdf');
    await page.getByLabel('agree', { exact: true }).check();
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByLabel('name', { exact: true }).fill('Zoë Smith €5');
    const { download, bytes } = await fillAndDownload(page, () => expectNextSteps(page, ['Sign PDF', 'Flatten PDF', 'Compress PDF']));
    expect(download.suggestedFilename()).toBe('form-filled.pdf');
    for (const note of resultNotes) await expect(page.getByText(note)).toBeVisible();
    const back = await readBack(bytes);
    expect(back.checked).toBe(0);
    expect(back.encrypted).toBe(false);
    expect(back.form).toBe(true);
    expect(back.values.name).toBe('u:Zoë Smith €5');
    expect(back.values.agree).toBe('/Yes');
  });

  test('fill-kinds.pdf: every kind and reason, the plain-letters notes, refused answers beside their fields and the held sentence naming the first', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pickForm(page, 'fill-kinds.pdf');
    await expect(page.getByText('Typed answers can use letters from English and other Western European languages, numbers and common marks.')).toBeVisible();
    await expect(page.getByLabel('Your full name')).toHaveValue('SECRET-VALUE-old name');
    await expect(page.getByLabel('address.line1')).toHaveValue('1 Old Road');
    await expect(page.getByLabel('postcode')).toHaveAccessibleDescription('Up to 9 characters.');
    await expect(page.getByLabel('Field 4')).toBeVisible();
    await expect(page.getByLabel('hindi')).toHaveValue('नमस्ते');
    await expect(page.getByLabel('both')).toHaveAccessibleDescription('Up to 1,000 characters. Also on page 2');
    await expect(page.getByLabel('plain', { exact: true })).toHaveAccessibleDescription('Up to 1,000 characters. This field takes English letters, numbers and common marks only.');
    await expect(page.getByLabel('noquotes')).toHaveAccessibleDescription('Up to 1,000 characters. This field takes English letters, numbers and common marks only, but not apostrophes or the backtick (`).');
    await expect(page.getByRole('group', { name: 'size' }).getByRole('radio', { name: 'Small' })).toBeChecked();
    await expect(page.getByRole('group', { name: 'colour' }).getByRole('radio', { name: 'Dark blue' })).not.toBeChecked();
    await expect(page.getByLabel('country')).toHaveValue('0');
    await expect(page.getByLabel('long', { exact: true }).locator('option').first()).toHaveText('No choice');
    await expect(page.getByLabel('Email address (required)')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Page 2' })).toBeVisible();
    for (const [label, words] of [
      ['signature', reasons.signature],
      ['script', reasons.script],
      ['readonly', reasons.readOnly],
      ['list', reasons.notYet],
      ['password', reasons.cannot],
      ['rich', reasons.cannot],
      ['subset', reasons.cannot],
      ['codes', reasons.cannot],
      ['oldtext', reasons.cannot],
      ['picture', reasons.cannot],
      ['inline', reasons.cannot],
      ['ownvalue', reasons.cannot],
    ] as const) {
      const row = page.locator('p', { hasText: new RegExp(`^${label}$`) }).locator('..');
      await expect(row, label).toContainText(words);
    }
    expect(await page.getByText('send', { exact: true }).count()).toBe(0);
    expect(await page.getByText('hidden', { exact: true }).count()).toBe(0);
    // A choice 200 characters long causes no sideways scroll.
    await noSidewaysScroll(page);

    await page.getByLabel('Email address (required)').fill('नमस्ते');
    await expect(page.locator('p:not([role=status])', { hasText: 'Some characters cannot be used. Other letters cannot be typed here yet.' })).toBeVisible();
    await expect(mainButton(page)).toHaveAccessibleDescription('“Email address” on page 2 needs a change.');
    await page.getByLabel('postcode').fill('1234567890');
    await expect(page.locator('p:not([role=status])', { hasText: 'This answer has 10 characters. Use 9 or fewer.' })).toBeVisible();
    await expect(mainButton(page)).toHaveAccessibleDescription('“postcode” on page 1 needs a change.');
    await page.getByLabel('plain', { exact: true }).fill('café');
    await expect(page.getByLabel('plain', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('noquotes').fill("O'Brien");
    await expect(page.locator('p:not([role=status])', { hasText: 'Apostrophes cannot be used in this field.' })).toBeVisible();
    await page.getByLabel('postcode').fill('AB1');
    await page.getByLabel('plain', { exact: true }).fill('Cafe');
    await page.getByLabel('noquotes').fill('OBrien');
    await page.getByLabel('Email address (required)').fill('ann@example.org');
    await page.getByLabel('country').selectOption({ label: 'Peru' });
    await page.getByRole('group', { name: 'size' }).getByRole('radio', { name: 'Large' }).check();
    const { bytes } = await fillAndDownload(page);
    const back = await readBack(bytes);
    expect(back.checked).toBe(0);
    expect(back.values.postcode).toBe('u:AB1');
    expect(back.values.plain).toBe('u:Cafe');
    expect(back.values.email).toBe('u:ann@example.org');
    expect(back.values.country).toBe('u:Peru');
    expect(back.values.size).toBe('/1');
    expect(back.values.hindi).toBe('u:नमस्ते');
  });

  test('after the result, "Go back to your file" shows the answers still in their fields; one changed, the form is filled again', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pickForm(page, 'form.pdf');
    await page.getByLabel('name', { exact: true }).fill('First answer');
    await page.getByLabel('agree', { exact: true }).check();
    await fillAndDownload(page);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    // Focus lands on the main button, never the page body (stage 2, round 2).
    await expect(page.getByRole('button', { name: 'Fill in and download' })).toBeFocused();
    await expect(page.getByLabel('name', { exact: true })).toHaveValue('First answer');
    await expect(page.getByLabel('agree', { exact: true })).toBeChecked();
    await page.getByLabel('name', { exact: true }).fill('Second answer');
    const { bytes } = await fillAndDownload(page);
    const back = await readBack(bytes);
    expect(back.values.name).toBe('u:Second answer');
    expect(back.values.agree).toBe('/Yes');
  });

  test('a protected form: after the result, "Go back to your file" asks for its password again and keeps the answers', async ({ page }) => {
    test.setTimeout(120_000);
    const tool = await qpdf();
    tool.write('/in.pdf', new Uint8Array(readFileSync(fixture('form.pdf'))));
    expect(tool.call(['/in.pdf', '--encrypt', `--user-password=${open}`, `--owner-password=${open}`, '--bits=256', '--', '/out.pdf']).code).toBe(0);
    await openPage(page);
    await pickForm(page, asFile('locked-form.pdf', tool.read('/out.pdf')), open);
    await page.getByLabel('name', { exact: true }).fill('Kept answer');
    await fillAndDownload(page);
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(passwordField(page)).toBeVisible({ timeout: 30000 });
    // Focus lands on the password field asked for again, then on the main button once it opens (stage 2, round 2).
    await expect(passwordField(page)).toBeFocused();
    await page.keyboard.type(open);
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('name', { exact: true })).toHaveValue('Kept answer', { timeout: 30000 });
    await expect(page.getByRole('button', { name: 'Fill in and download' })).toBeFocused();
    const { bytes } = await fillAndDownload(page);
    expect((await readBack(bytes)).values.name).toBe('u:Kept answer');
  });

  test('another file in place of the form forgets the answers', async ({ page }) => {
    await openPage(page);
    await pickForm(page, 'form.pdf');
    await page.getByLabel('name', { exact: true }).fill('SECRET-typed');
    await pickForm(page, 'fill-kinds.pdf');
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByLabel('Your full name')).toHaveValue('SECRET-VALUE-old name');
    expect(await page.evaluate(() => document.documentElement.outerHTML.includes('SECRET-typed'))).toBe(false);
    await pickForm(page, 'form.pdf');
    await expect(page.getByLabel('name', { exact: true })).toHaveValue('Sample text');
  });

  test('a form of 2,000 fields shows 200, and "Show the next 200 fields" adds 200 more with focus on the first of them', async ({ page }) => {
    test.setTimeout(180_000);
    await openPage(page);
    await pickForm(page, asFile('many.pdf', await manyFields(2000)));
    await expect(page.locator('input[type=text]')).toHaveCount(200);
    const more = page.getByRole('button', { name: 'Show the next 200 fields' });
    await more.click();
    await expect(page.locator('input[type=text]')).toHaveCount(400);
    await expect(page.getByLabel('f201', { exact: true })).toBeFocused();
    await expect(status(page)).toContainText('Showing 400 of 2,000 fields');
    await noSidewaysScroll(page);
  });
});

test.describe('Cancel, Start again and leaving the page', () => {
  test('Cancel keeps the answers as typed and the main button ready; Start again forgets them', async ({ page, context }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pickForm(page, 'fill-kinds.pdf');
    await page.getByLabel('Your full name').fill('Kept through Cancel');
    // Hold the job's engine so Cancel can be pressed while it runs.
    await context.route(/\/fill-pdf-form-[A-Za-z0-9_-]{8}\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue().catch(() => undefined);
    });
    await mainButton(page).click();
    await cancel(page).click();
    await expect(page.getByLabel('Your full name')).toHaveValue('Kept through Cancel', { timeout: 30000 });
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    await fillAndDownload(page);
    await startAgain(page).click();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.outerHTML.includes('Kept through Cancel'))).toBe(false);
    await expect(page.locator('input[type=text]')).toHaveCount(0);
  });

  test('leaving the page: straight after pagehide no field holds an answer, and Back shows no file', async ({ page }) => {
    await openPage(page);
    await pickForm(page, 'form.pdf');
    await page.getByLabel('name', { exact: true }).fill('SECRET-left-behind');
    const left = await page.evaluate(async (answer) => {
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      await new Promise((resolve) => setTimeout(resolve, 100));
      const fields = [...document.querySelectorAll('input[type=text]')] as HTMLInputElement[];
      return { values: fields.map((field) => field.value), html: document.documentElement.outerHTML.includes(answer) };
    }, 'SECRET-left-behind');
    for (const value of left.values) expect(value).not.toBe('SECRET-left-behind');
    expect(left.html).toBe(false);
    await page.goto('/');
    await page.goBack();
    await expect(page.locator('label', { hasText: 'Choose a PDF file' })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('form.pdf');
    await expect(page.locator('input[type=text]')).toHaveCount(0);
  });

  test('fill-kinds.pdf’s several-line, letter-box, centred and right-aligned boxes: listed as text fields, filled by keyboard, drawn and read back', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pickForm(page, 'fill-kinds.pdf');
    const lines = page.getByLabel('lines', { exact: true });
    const comb = page.getByLabel('comb', { exact: true });
    const centred = page.getByLabel('centred', { exact: true });
    const right = page.getByLabel('right', { exact: true });
    for (const field of [lines, centred, right]) await expect(field).toHaveAccessibleDescription('Up to 1,000 characters.');
    await expect(comb).toHaveAccessibleDescription('Up to 5 characters.');
    for (const field of [lines, comb, centred, right]) await expect(field).toHaveAttribute('type', 'text');
    const address = 'Flat 4, Riverside House, 12 Long Street, Townsville, North County, AB1 2CD, Englan';
    await lines.focus();
    await page.keyboard.type(address);
    // Enter in the several-line box moves on, as in every field; no line break is typed.
    await page.keyboard.press('Enter');
    await expect(comb).toBeFocused();
    await expect(lines).toHaveValue(address);
    await page.keyboard.type('AB1');
    await page.keyboard.press('Enter');
    await expect(centred).toBeFocused();
    await page.keyboard.type('Zoë 42');
    await page.keyboard.press('Enter');
    await expect(right).toBeFocused();
    await page.keyboard.type('12,345.67');
    const { bytes } = await fillAndDownload(page);
    const back = await readBack(bytes);
    expect(back.checked).toBe(0);
    expect(back.values.lines).toBe(`u:${address}`);
    expect(back.values.comb).toBe('u:AB1');
    expect(back.values.centred).toBe('u:Zoë 42');
    expect(back.values.right).toBe('u:12,345.67');
    const drawn = await drawingsOf(bytes);
    // Worked by hand from Helvetica's widths (unit tests hold the same numbers): centred at 81.322, right-aligned at
    // 144.624 (2 pt in), the letter box's three cells at 15.998, 55.998 and 96.664, the address from 2 points in.
    expect(drawn.centred).toContain('1 0 0 1 81.322 6.2 Tm (Zo\\353 42) Tj');
    expect(drawn.right).toContain('1 0 0 1 144.624 6.2 Tm (12,345.67) Tj');
    expect(drawn.comb).toContain('1 0 0 1 15.998 6.2 Tm (A) Tj 1 0 0 1 55.998 6.2 Tm (B) Tj 1 0 0 1 96.664 6.2 Tm (1) Tj');
    expect(drawn.lines).toContain('1 0 0 1 2 10.4 Tm (Flat 4,');
    for (const name of ['lines', 'comb', 'centred', 'right']) {
      expect(drawn[name], name).toMatch(/^0 0 0 RG 0\.5 0\.5 199 21 re S \/Tx BMC q BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts 0 g \/Helv 12 Tf/);
      expect(drawn[name], name).not.toContain('Old');
    }
  });

  test('keyboard only: Enter moves to the next field, Space ticks, arrows move through a radio group, and Enter on the main button runs the job', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await pickForm(page, 'fill-kinds.pdf');
    await page.getByLabel('Your full name').focus();
    await page.keyboard.type('Typed only');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('address.line1')).toBeFocused();
    await expect(mainButton(page)).not.toBeFocused();
    await page.getByLabel('agree', { exact: true }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByLabel('agree', { exact: true })).toBeChecked();
    await page.getByRole('group', { name: 'size' }).getByRole('radio', { name: 'Small' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('group', { name: 'size' }).getByRole('radio', { name: 'Large' })).toBeChecked();
    await page.getByLabel('Email address (required)').focus();
    await page.keyboard.press('Enter');
    await expect(mainButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(resultHeading(page)).toBeFocused({ timeout: 120000 });
  });
});

test.describe('files that are not filled', () => {
  test('password.pdf asks for its password; open-sesame opens it, and it has no fields', async ({ page }) => {
    await openPage(page);
    await pick(page, 'password.pdf');
    await expect(passwordField(page)).toBeFocused({ timeout: 30000 });
    await passwordField(page).fill(open);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'password.pdf has no form fields to fill.' })).toBeFocused({ timeout: 60000 });
  });

  test('text.pdf has no fields: its notice, "Choose another file", and the main button waiting, described by it', async ({ page }) => {
    await openPage(page);
    await pick(page, 'text.pdf');
    await expect(page.getByRole('heading', { name: 'text.pdf has no form fields to fill.' })).toBeFocused({ timeout: 60000 });
    await expect(page.locator('p:not([role=status])', { hasText: 'This tool fills in the fields a form already has. It cannot add new ones.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose another file' }).first()).toBeVisible();
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
  });

  test('a form made with XFA alone, one of 2,001 fields and one too large to check are turned away, each with its own advice', async ({ page }) => {
    test.setTimeout(180_000);
    const cases: [Given, string][] = [
      [asFile('xfa-only.pdf', await xfaOnly()), "It is a form made with Adobe's XFA alone, which this tool cannot read. Open it in Adobe Acrobat Reader to fill it in."],
      [asFile('many.pdf', await manyFields(2001)), 'It has more than 2,000 fields, more than this tool can list. Open it in a PDF reader to fill it in.'],
    ];
    for (const [file, advice] of cases) {
      await openPage(page);
      await pick(page, file);
      await expect(page.getByRole('heading', { name: `${nameOf(file)} cannot be filled in by this tool.` })).toBeVisible({ timeout: 60000 });
      await expect(page.locator('p:not([role=status])', { hasText: advice }).first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Choose another file' }).first()).toBeVisible();
    }
    // A file whose listing passes the cap is turned away by the shared reading first (fix-page-tree-counts): the shared
    // heading, with this tool's own advice.
    await openPage(page);
    await pick(page, 'compress-json-bomb.pdf');
    await expect(page.getByRole('heading', { name: 'compress-json-bomb.pdf has too many parts inside for this tool to check.' })).toBeVisible({ timeout: 60000 });
    await expect(page.locator('p:not([role=status])', { hasText: 'Open it in a PDF reader to fill it in.' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose another file' }).first()).toBeVisible();
  });

  test('a field drawing that unpacks to 1 GiB: that field is left as it is, and the other is filled (fix-field-drawing-reads)', async ({ page }) => {
    test.setTimeout(180_000);
    const file = asFile('drawing-bomb.pdf', drawingBombForm());
    await openPage(page);
    await pickForm(page, file);
    await expect(rows(page).filter({ hasText: 'drawing-bomb.pdf' })).toHaveCount(1);
    await expect(page.getByText(reasons.cannot)).toHaveCount(1);
    await expect(page.getByLabel('bomb', { exact: true })).toHaveCount(0);
    await page.getByLabel('plain', { exact: true }).fill('Filled beside the bomb');
    const { download, bytes } = await fillAndDownload(page);
    expect(download.suggestedFilename()).toBe('drawing-bomb-filled.pdf');
    expect((await readBack(bytes)).values.plain).toBe('u:Filled beside the bomb');
    await noSidewaysScroll(page);
  });

  test('damaged-xref.pdf says it is damaged and links to Repair PDF', async ({ page }) => {
    await openPage(page);
    await pick(page, 'damaged-xref.pdf');
    await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
    await expectRepairLink(page);
  });
});

test.describe('the words below the tool', () => {
  test('the questions are in the served page with the draft mark and no banned word', async ({ request }) => {
    const html = await (await request.get('/fill-pdf-form')).text();
    expect(html).toContain('Why can some fields not be filled?');
    expect(html).toContain('What if my answer is longer than its box?');
    expect(html).toContain('type your answer on one line; it is split into lines to fit the box');
    for (const gone of ['boxes with one letter in each square', 'centred or right-aligned text', 'cannot yet draw these']) expect(html).not.toContain(gone);
    expect(html).toContain('Are my answers sent anywhere?');
    for (const banned of ['seamless', 'effortless', 'powerful', 'unlock', '100%']) expect(html.toLowerCase()).not.toContain(banned);
  });
});

/** This tool's own files that may load after a pick, by exact name, built from its engine's declared libraries (tool-files.ts). */
const filesAfterPick = () => toolFiles('fill-pdf-form').all;
const fetchedPaths = (seen: Seen[]) => [...new Set(seen.filter((request) => !request.url.startsWith('blob:')).map((request) => new URL(request.url).pathname))];

/** Every console message of the page and of each of its workers, and every page error. */
function listen(page: Page) {
  const said: string[] = [];
  const errors: string[] = [];
  const take = (message: ConsoleMessage) => {
    said.push(message.text());
    for (const arg of message.args()) {
      void arg
        .jsonValue()
        .then((value) => said.push(JSON.stringify(value) ?? String(value)))
        .catch(() => said.push(String(arg)));
    }
  };
  page.on('console', take);
  page.on('worker', (worker) => worker.on('console', take));
  page.on('pageerror', (error) => errors.push(`${error.name}: ${error.message}`));
  return { said, errors };
}

async function expectNothingHeld(page: Page, context: BrowserContext, secrets: string[], said: string[]) {
  const held = await traces(page, context);
  expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
  const address = new URL(held.address);
  expect(address.search).toBe('');
  expect(address.hash).toBe('');
  for (const secret of secrets) {
    expect(held.title).not.toContain(secret);
    expect(decodeURIComponent(held.address)).not.toContain(secret);
    for (const line of said) expect(line).not.toContain(secret);
  }
}

const withEncoded = (secrets: string[]) => [...new Set(secrets.flatMap((secret) => [secret, encodeURIComponent(secret)]))];

/** A form protected with the marked password, with SECRET- names, tooltip, value and choice words. */
async function markedForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const form = doc.getForm();
  const text = form.createTextField('SECRET-q-name');
  text.setText('SECRET-q-value');
  text.addToPage(page, { x: 40, y: 330, width: 200, height: 20 });
  text.acroField.dict.set(PDFName.of('TU'), PDFString.of('SECRET-q-tooltip'));
  form.createCheckBox('SECRET-q-box').addToPage(page, { x: 40, y: 290, width: 16, height: 16 });
  const radio = form.createRadioGroup('SECRET-q-radio');
  radio.addOptionToPage('SECRET-choice-a', page, { x: 40, y: 250, width: 16, height: 16 });
  radio.addOptionToPage('SECRET-choice-b', page, { x: 80, y: 250, width: 16, height: 16 });
  const drop = form.createDropdown('SECRET-q-drop');
  drop.setOptions(['SECRET-option-a', 'SECRET-option-b']);
  drop.addToPage(page, { x: 40, y: 200, width: 200, height: 20 });
  const plain = await doc.save({ useObjectStreams: false });
  const tool = await qpdf();
  tool.write('/in.pdf', plain);
  expect(tool.call(['/in.pdf', '--encrypt', `--user-password=${marked}`, `--owner-password=${marked}`, '--bits=256', '--', '/out.pdf']).code).toBe(0);
  return tool.read('/out.pdf');
}

test.describe('nothing is uploaded', () => {
  test('qz7form.pdf filled with its password, qz7none.pdf with no fields and qz7xfa.pdf turned away: only the listed files fetched, nothing named, answers to no other worker', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const file = await markedForm();
    const heard = listen(page);
    // Every message the page sends to a worker, so an answer can be looked for in those to PDF.js's worker.
    await page.addInitScript(() => {
      const sent: string[] = [];
      (window as unknown as { sentToWorkers: string[] }).sentToWorkers = sent;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
        try {
          sent.push(JSON.stringify(message, (_, value: unknown) => (value instanceof Uint8Array || value instanceof ArrayBuffer ? '[bytes]' : value)));
        } catch {
          sent.push('[unreadable]');
        }
        return (post as (...args: unknown[]) => void).call(this, message, ...rest);
      };
    });
    const secrets = withEncoded([
      'qz7form.pdf', 'qz7form', 'qz7none.pdf', 'qz7none', 'qz7xfa.pdf', 'qz7xfa', marked, 'Qz7', 'pw#%@', 'Kv4',
      'SECRET-q-name', 'SECRET-q-tooltip', 'SECRET-q-value', 'SECRET-q-box', 'SECRET-q-radio', 'SECRET-choice-a', 'SECRET-choice-b', 'SECRET-q-drop', 'SECRET-option-a', 'SECRET-option-b', 'SECRET-ANSWER', 'SECRET-xfa-only',
    ]);
    await openPage(page);
    const seen = watch(context, page);
    await pickForm(page, asFile('qz7form.pdf', file), marked);
    await page.getByLabel('SECRET-q-tooltip').fill('SECRET-ANSWER');
    await page.getByLabel('SECRET-q-box').check();
    await page.getByRole('radio', { name: 'SECRET-choice-b' }).check();
    await page.getByLabel('SECRET-q-drop').selectOption({ label: 'SECRET-option-b' });
    const { download, bytes } = await fillAndDownload(page);
    expect(download.suggestedFilename()).toBe('qz7form-filled.pdf');
    // At the result, the next steps, named, are plain addresses holding nothing of the file (add-next-steps).
    await expectNextStepAddresses(page, secrets, ['Sign PDF', 'Flatten PDF', 'Compress PDF']);
    expect((await readBack(bytes)).encrypted).toBe(false);
    const sent = await page.evaluate(() => (window as unknown as { sentToWorkers: string[] }).sentToWorkers);
    // The answer goes once, in the run message, and in no message to PDF.js's worker or any other.
    expect(sent.filter((message) => message.includes('SECRET-ANSWER')).length).toBe(1);
    expect(sent.find((message) => message.includes('SECRET-ANSWER'))).toContain('"type":"run"');
    await startAgain(page).click();

    await pick(page, asFile('qz7none.pdf', new Uint8Array(readFileSync(fixture('text.pdf')))));
    await expect(page.getByRole('heading', { name: 'qz7none.pdf has no form fields to fill.' })).toBeVisible({ timeout: 60000 });
    await page.getByRole('button', { name: 'Choose another file' }).first().click();
    await pick(page, asFile('qz7xfa.pdf', await xfaOnly()));
    await expect(page.getByRole('heading', { name: 'qz7xfa.pdf cannot be filled in by this tool.' })).toBeVisible({ timeout: 60000 });

    await headersRead(seen);
    // A file turned away shows no next steps (add-next-steps).
    await expectNextStepAddresses(page, secrets, []);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    const fetched = fetchedPaths(seen);
    for (const name of [/\/fill-pdf-form-/, /\/qpdf-/, /\/inspect-/, /\/plain-/, /\/pages-[A-Za-z0-9_-]{8}\.js$/, /\/content-/, /\/fflate-/, /\/zlib-/, /\/decode-/]) expect(fetched.some((path) => name.test(path)), String(name)).toBe(true);
    for (const other of [/\/flatten-pdf-/, /\/repair-pdf-/, /\/grayscale-pdf-/, /\/stamp-/, /\/pdflib-/, /\/picture-/, /\/shrink-/, /\/crop-pdf-/, /\/resize-pdf-/, /\/protect-pdf-/, /\/sign-pdf-/]) {
      expect(fetched.some((path) => other.test(path)), String(other)).toBe(false);
    }
    await expectNothingHeld(page, context, secrets, heard.said);
    expect(heard.errors).toEqual([]);
  });

  test('fill-kinds.pdf and fill-xfa.pdf: no field name, value, signature data or XFA data leaves', async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const secrets = withEncoded(['SECRET-NAME-full', 'SECRET-VALUE-old name', 'SECRET-OLD', 'SECRET-WIDGET', 'SECRET-SIGNER', 'SECRET-CERTIFICATE', 'SECRET-HIDDEN', 'SECRET-XFA', 'Typed answer', 'A form to fill in', 'SECRET-ANSWER', 'SECRET-LINES', 'Q7W']);
    const heard = listen(page);
    await openPage(page);
    const seen = watch(context, page);
    await pickForm(page, 'fill-kinds.pdf');
    await page.getByLabel('Your full name').fill('Typed answer');
    // Boxes this tool draws itself (add-form-box-drawing): a centred, a letter and a several-line box.
    await page.getByLabel('centred', { exact: true }).fill('SECRET-ANSWER');
    await page.getByLabel('comb', { exact: true }).fill('Q7W');
    await page.getByLabel('lines', { exact: true }).fill('SECRET-LINES SECRET-ANSWER across several lines of the box');
    await fillAndDownload(page);
    await startAgain(page).click();
    await pickForm(page, 'fill-xfa.pdf');
    await page.getByLabel('answer', { exact: true }).fill('Typed answer');
    await fillAndDownload(page);
    await headersRead(seen);
    expect(violations(seen, new URL(baseURL!).origin, secrets, filesAfterPick())).toEqual([]);
    await expectNothingHeld(page, context, secrets, heard.said);
    expect(heard.errors).toEqual([]);
  });
});
});
