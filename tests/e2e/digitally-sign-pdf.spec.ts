// Sign with a certificate in a real browser, at a phone width and a desktop width, with the real engine: choosing a PDF
// and a certificate file, its password, the notices and refusals, how long the page holds both, a signature that
// openssl accepts, and that nothing about the PDF, the certificate or its password leaves the device or reaches the
// markup, storage, the title, the address or either console. The certificates are made here and belong to no one.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, ConsoleMessage, Page } from '@playwright/test';
import { certificatePassword, opensslVerify, packed, person, signaturesIn } from '../certificates';
import { expect, test } from './fixtures';
import { expectNextStepAddresses } from './next-steps';
import { headersRead, traces, violations, watch } from './no-upload';
import { heldTag } from './pages';
import { toolFiles } from './tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '../fixtures', name);
const shots = process.env.CERTSIGN_SHOTS;
/** One screenshot of the page's whole length, only when a folder is named (never in CI). */
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: join(shots, `${name}-${page.viewportSize()!.width}.png`), fullPage: true });
};

const files: Record<string, Uint8Array<ArrayBuffer>> = {};
test.beforeAll(() => {
  person('asha');
  person('old', { until: '20250101000000Z', name: 'Asha Expired' });
  files.asha = packed('asha', '-certfile', 'ca.pem');
  files.old = packed('old');
  files.open = packed('asha', '-passout', 'pass:');
  files.keyless = packed('asha', '-nokeys');
});

const picker = (page: Page) => page.locator('input[type=file]').first();
const certificate = (page: Page) => page.getByLabel(/^Choose (a certificate file|another certificate)$/);
const password = (page: Page) => page.locator('input[type=password]');
const mainButton = (page: Page) => page.getByRole('button', { name: 'Sign and download' });
const whyNot = (page: Page) => page.locator('#certificate-sign-why-not');
const resultHeading = (page: Page) => page.getByRole('heading', { name: 'Your signed file is ready' });
const signsAs = (page: Page, text: string | RegExp) => page.locator('astro-island p:not([role=status])', { hasText: text });
const ready = /signs as Asha Example\. Issued by Made-up Test Authority, valid until 1 January 2044\./;
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

async function open(page: Page) {
  await page.goto('/digitally-sign-pdf');
  await page.waitForLoadState('networkidle');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}
async function pickPdf(page: Page, name = 'text.pdf', as = name) {
  await picker(page).setInputFiles({ name: as, mimeType: 'application/pdf', buffer: readFileSync(fixture(name)) });
}
async function pickCertificate(page: Page, bytes: Uint8Array, name = 'asha.p12') {
  await certificate(page).setInputFiles({ name, mimeType: 'application/x-pkcs12', buffer: Buffer.from(bytes) });
}
async function openCertificate(page: Page, typed = certificatePassword) {
  await password(page).fill(typed);
  await page.getByRole('button', { name: 'Open the certificate' }).click();
}
async function pickBoth(page: Page, name?: string) {
  await pickPdf(page, name);
  await pickCertificate(page, files.asha!);
  await openCertificate(page);
  await expect(signsAs(page, ready)).toBeVisible();
}
async function signAndDownload(page: Page) {
  await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  await mainButton(page).click();
  await expect(resultHeading(page)).toBeFocused({ timeout: 60_000 });
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const done = await download;
  return { name: done.suggestedFilename(), bytes: new Uint8Array(readFileSync((await done.path())!)) };
}

test.describe('Sign with a certificate', heldTag('certificate-sign'), () => {
  test('a PDF, then a certificate and its password: signed, and openssl accepts the signature over the whole file', async ({ page }) => {
    await open(page);
    await pickPdf(page);
    await expect(certificate(page)).toBeFocused({ timeout: 30_000 });
    await expect(whyNot(page)).toHaveText('Choose your certificate file first.');
    await expect(mainButton(page)).toHaveAccessibleDescription('Choose your certificate file first.');
    await pickCertificate(page, files.asha!);
    await expect(password(page)).toBeFocused();
    await expect(whyNot(page)).toHaveText('Open your certificate with its password first.');
    await noSidewaysScroll(page);
    await shot(page, '1-password');

    await openCertificate(page, 'wrong');
    await expect(page.getByText('That password did not open the certificate. Check it and try again.').first()).toBeVisible();
    await expect(password(page)).toBeFocused();
    await expect(mainButton(page)).toHaveAttribute('aria-disabled', 'true');
    await openCertificate(page);
    await expect(signsAs(page, ready)).toBeVisible();
    await expect(password(page)).toHaveCount(0);
    await expect(certificate(page)).toBeFocused();
    await expect(page.locator('[role=status]').first()).toHaveText(ready);
    await noSidewaysScroll(page);
    await shot(page, '2-ready');

    const { name, bytes } = await signAndDownload(page);
    expect(name).toBe('text-signed.pdf');
    await expectNextStepAddresses(page, ['asha', 'text-signed'], ['PDF to JPG']);
    await noSidewaysScroll(page);
    await shot(page, '3-result');
    const found = signaturesIn(bytes);
    expect(found).toHaveLength(1);
    expect(found[0]!.whole).toBe(true);
    expect(opensslVerify(found[0]!)).toBe(true);
    const changed = Buffer.from(found[0]!.signed);
    changed[100]! ^= 1;
    expect(opensslVerify({ ...found[0]!, signed: changed })).not.toBe(true);
    // The visitor's own bytes come first, untouched.
    expect(Buffer.compare(Buffer.from(bytes.subarray(0, readFileSync(fixture('text.pdf')).length)), readFileSync(fixture('text.pdf')))).toBe(0);
  });

  test('Tab goes from the certificate to another file, then the main button; Enter in the password field opens the certificate and starts no job', async ({ page }) => {
    await open(page);
    await pickPdf(page);
    await pickCertificate(page, files.asha!);
    await password(page).fill(certificatePassword);
    await password(page).press('Enter');
    await expect(signsAs(page, ready)).toBeVisible();
    await expect(page.locator('[role=progressbar]')).toHaveCount(0);
    await expect(certificate(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Choose another file')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(mainButton(page)).toBeFocused();
  });

  test('a certificate with an empty password asks for none; an expired one says so and still signs', async ({ page }) => {
    await open(page);
    await pickPdf(page, 'multilingual.pdf');
    await pickCertificate(page, files.open!);
    await expect(signsAs(page, ready)).toBeVisible();
    await expect(password(page)).toHaveCount(0);
    await pickCertificate(page, files.old!, 'old.pfx');
    await openCertificate(page);
    await expect(signsAs(page, /old\.pfx signs as Asha Expired\./)).toBeVisible();
    const heading = page.getByRole('heading', { name: 'This certificate has expired.' });
    await expect(heading).toBeVisible();
    await expect(page.getByText('It was valid until 1 January 2025.')).toBeVisible();
    await expect(mainButton(page)).toHaveAccessibleDescription(/This certificate has expired\./);
    await noSidewaysScroll(page);
    await shot(page, '4-expired');
    const { bytes } = await signAndDownload(page);
    expect(opensslVerify(signaturesIn(bytes)[0]!, '-no_check_time')).toBe(true);
  });

  test('files that are not a usable certificate are turned away with a sentence tied to the main button, and another can be chosen', async ({ page }) => {
    await open(page);
    await pickPdf(page);
    for (const [bytes, name, sentence] of [
      [new Uint8Array(readFileSync(fixture('text.pdf'))), 'text.pdf', 'text.pdf could not be read. Choose a .p12 or .pfx certificate file.'],
      [new Uint8Array(1024 * 1024 + 1).fill(0x30), 'huge.p12', 'huge.p12 could not be read. Choose a .p12 or .pfx certificate file.'],
    ] as const) {
      await pickCertificate(page, bytes, name);
      await expect(page.locator('p:not([role=status])', { hasText: sentence })).toBeVisible();
      await expect(mainButton(page)).toHaveAccessibleDescription(sentence);
    }
    await pickCertificate(page, files.keyless!, 'keyless.p12');
    await openCertificate(page);
    await expect(mainButton(page)).toHaveAccessibleDescription(/^keyless\.p12 holds no private key/);
    await shot(page, '5-no-key');
    await mainButton(page).click({ force: true });
    await expect(page.locator('[role=progressbar]')).toHaveCount(0);
    await pickCertificate(page, files.open!);
    await expect(signsAs(page, ready)).toBeVisible();
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('the password field can be left without a certificate', async ({ page }) => {
    await open(page);
    await pickPdf(page);
    await pickCertificate(page, files.asha!);
    await page.getByRole('button', { name: 'Leave this certificate out' }).click();
    await expect(password(page)).toHaveCount(0);
    await expect(certificate(page)).toBeFocused();
    await expect(whyNot(page)).toHaveText('Choose your certificate file first.');
  });

  test('a protected PDF, and one already signed: the first signature still holds beside the second', async ({ page }) => {
    await open(page);
    await pickPdf(page, 'password.pdf');
    await page.getByLabel(/^Password for password\.pdf/).fill('open-sesame');
    await page.keyboard.press('Enter');
    await expect(certificate(page)).toBeFocused({ timeout: 30_000 });
    await pickCertificate(page, files.open!);
    const first = await signAndDownload(page);
    expect(opensslVerify(signaturesIn(first.bytes)[0]!)).toBe(true);

    await page.getByRole('button', { name: 'Start again' }).click();
    await picker(page).setInputFiles({ name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from(first.bytes) });
    await expect(certificate(page)).toBeVisible({ timeout: 30_000 });
    // Forgotten with the job that gave a file.
    await expect(whyNot(page)).toHaveText('Choose your certificate file first.');
    await pickCertificate(page, files.open!);
    const second = signaturesIn((await signAndDownload(page)).bytes);
    expect(second.map((each) => each.whole)).toEqual([false, true]);
    for (const each of second) expect(opensslVerify(each)).toBe(true);
  });

  test('the certificate is kept through a failed job, Cancel and another PDF, and gone once a job has given a file', async ({ page, context }) => {
    // The real certificate reading, with a job that fails, then one that never ends.
    let body = 'throw new Error("stopped")';
    await context.route(/\/_astro\/certificate-sign-[A-Za-z0-9_-]{8}\.js$/, async (route) => {
      if (!body) return route.continue();
      const real = await route.fetch();
      const source = await real.text();
      const exported = /export\{([^}]*)\}/.exec(source)![1]!.split(',').filter((each) => !/\brun$/.test(each));
      await route.fulfill({ response: real, body: source.replace(/export\{[^}]*\}/, `const stopped=async()=>{${body}};export{${[...exported, 'stopped as run'].join(',')}}`) });
    });
    await open(page);
    await pickBoth(page);
    await mainButton(page).click();
    await expect(page.getByRole('heading', { name: 'The file was not signed.' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Go back to your file' }).click();
    await expect(signsAs(page, ready)).toBeVisible();
    await expect(mainButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    body = 'await new Promise(()=>{})';
    await page.waitForTimeout(100);
    await mainButton(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(signsAs(page, ready)).toBeVisible();
    await page.getByLabel('Choose another file').setInputFiles(fixture('rich.pdf'));
    await expect(page.locator('astro-island ol > li', { hasText: /rich\.pdf.*\d pages?/ })).toBeVisible({ timeout: 30_000 });
    await expect(signsAs(page, ready)).toBeVisible();
    body = '';
    const { bytes } = await signAndDownload(page);
    expect(opensslVerify(signaturesIn(bytes)[0]!)).toBe(true);
    await page.getByRole('button', { name: 'Start again' }).click();
    await pickPdf(page);
    await expect(whyNot(page)).toHaveText('Choose your certificate file first.', { timeout: 30_000 });
  });

  test('nothing is uploaded: only the listed files are fetched, and the PDF, the certificate, its password and its name are in no request, storage, markup or console', async ({ page, context, baseURL }) => {
    const said: string[] = [];
    const take = (message: ConsoleMessage) => said.push(message.text());
    page.on('console', take);
    page.on('worker', (worker) => worker.on('console', take));
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await open(page);
    const seen = watch(context, page);
    await pickPdf(page, 'text.pdf', 'qz7report.pdf');
    await pickCertificate(page, files.asha!, 'qz7identity.p12');
    await openCertificate(page, 'qz7wrong');
    await expect(page.getByText('That password did not open the certificate. Check it and try again.').first()).toBeVisible();
    await openCertificate(page);
    await expect(signsAs(page, ready)).toBeVisible();
    // The password never reaches the page's HTML.
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    for (const secret of [certificatePassword, certificatePassword.replaceAll('&', '&amp;'), 'qz7wrong']) expect(html).not.toContain(secret);
    const { name } = await signAndDownload(page);
    expect(name).toBe('qz7report-signed.pdf');
    const plain = ['qz7report', 'qz7identity', certificatePassword, 'qz7wrong', 'Asha Example', 'Made-up Test Authority'];
    const secrets = [...new Set(plain.flatMap((each) => [each, encodeURIComponent(each)]))];
    await headersRead(seen);
    await expectNextStepAddresses(page, secrets, ['PDF to JPG']);
    const allowed = toolFiles('certificate-sign').all;
    expect(violations(seen, new URL(baseURL!).origin, secrets, allowed)).toEqual([]);
    const fetched = seen.map((request) => request.url);
    expect(fetched.some((url) => /\/certificates-[A-Za-z0-9_-]{8}\.js$/.test(url))).toBe(true);
    await expectNothingHeld(page, context, secrets, said);
    expect(errors).toEqual([]);
  });
});

async function expectNothingHeld(page: Page, context: BrowserContext, secrets: string[], said: string[]) {
  const held = await traces(page, context);
  expect(held).toMatchObject({ local: 0, session: 0, databases: 0, caches: 0, opfs: [], cookies: [] });
  expect(new URL(held.address).search + new URL(held.address).hash).toBe('');
  for (const secret of secrets) for (const place of [held.title, held.address, ...said]) expect(place).not.toContain(secret);
}
