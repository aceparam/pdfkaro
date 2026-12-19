// The opening count in a real browser (bound-object-streams, tasks 6.1 and 7.1), in the phone and desktop projects (and
// Firefox in CI). On Rotate PDF and Compress PDF, A5 (object streams of zeros far past the count's budget) and a dense
// dictionary of repeated keys are turned away at reading as too many parts to check, with no Repair link and no main
// button, and an ordinary file picked in their place reads as ready; so does a file whose object stream has a stray
// line end after its data (the junk proof in each browser's decompressor). On Remove a password, an encrypted A5 asks
// for its password and is then turned away, and Protect's output of the 120,000-page file, which must be decrypted to
// be counted, reads as ready. Nothing of any file, its name or its password is sent, nothing is stored, and the page's
// and worker's consoles say nothing.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { createQpdf } from '../../src/engines/qpdf';
import { a5, buildPdf, dictShape, MiB, objstm } from '../unit/opening-helpers';
import { expect, test } from './fixtures';
import { expectNothingStored, headersRead, violations, watch } from './no-upload';
import { repairLink } from './repair-link';
import { toolFiles } from './tool-files';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const tooMany = (name: string) => `${name} has too many parts inside for this tool to check.`;
const ordinary = () => new Uint8Array(readFileSync(join(here, '../fixtures', 'text.pdf')));
const secret = 'qz8secret';

const qpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
/** `bytes` packed into object streams and protected with AES-256, the same password for opening and permissions. */
async function protect(bytes: Uint8Array): Promise<Uint8Array> {
  const tool = await qpdf();
  tool.write('/in.pdf', bytes);
  const { code } = tool.call(['--object-streams=generate', '--encrypt', `--user-password=${secret}`, `--owner-password=${secret}`, '--bits=256', '--', '/in.pdf', '/out.pdf']);
  expect(code).toBe(0);
  return tool.read('/out.pdf');
}

/** An ordinary-sized object stream (4 MiB unpacked, counted by unpacking) with a line end after its data. */
function strayLineEnd(): Uint8Array {
  const stream = objstm(10, [[11, 'null']], 4 * MiB);
  return buildPdf({ streams: [{ ...stream, packed: new Uint8Array([...stream.packed, 0x0a]) }] });
}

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

const pages = [
  { path: '/rotate-pdf', slug: 'rotate-pdf', button: 'Turn and download' },
  { path: '/compress-pdf', slug: 'compress-pdf', button: 'Compress and download' },
] as const;

test.describe('the opening count', () => {
  for (const { path, slug, button } of pages) {
    test(`${path}: A5 and a dense dictionary are turned away within 5 s, then a stray line end and an ordinary file are ready`, async ({ page, context }) => {
      test.setTimeout(240_000);
      const lines = consoleOf(page);
      const mainButton = page.getByRole('button', { name: button });
      const shapes: [string, Uint8Array][] = [
        ['qz8streams.pdf', a5(12)],
        ['qz8keys.pdf', dictShape(838_860)],
      ];
      await open(page, path);
      const seen = watch(context, page);
      for (const [name, bytes] of shapes) {
        const picked = Date.now();
        await pick(page, name, bytes);
        await expect(page.getByRole('heading', { name: tooMany(name) })).toBeVisible({ timeout: 60_000 });
        test.info().annotations.push({ type: 'turned away', description: `${name} ${Date.now() - picked} ms` });
        expect(Date.now() - picked, name).toBeLessThan(5_000);
        await expect(page.getByText(`${name} is damaged and cannot be read.`)).toHaveCount(0);
        await expect(repairLink(page)).toHaveCount(0);
        await expect(mainButton).toHaveCount(0);
        await page.getByRole('button', { name: 'Choose another file' }).last().click();
      }
      for (const [name, bytes] of [['qz8stray.pdf', strayLineEnd()], ['qz8plain.pdf', ordinary()]] as const) {
        await pick(page, name, bytes);
        await expect(mainButton).toBeVisible({ timeout: 60_000 });
        await expect(page.getByRole('heading', { name: tooMany(name) })).toHaveCount(0);
      }

      await headersRead(seen);
      expect(violations(seen, new URL(page.url()).origin, ['qz8streams', 'qz8keys', 'qz8stray', 'qz8plain'], toolFiles(slug).all)).toEqual([]);
      expect(lines).toEqual([]);
      await expectNothingStored(page, context);
    });
  }

  test('/unlock-pdf: an encrypted A5 asks for its password, then is too many parts; a large protected file reads as ready', async ({ page, context }) => {
    test.setTimeout(600_000);
    const lines = consoleOf(page);
    const mainButton = page.getByRole('button', { name: 'Remove protection and download' });
    const passwordField = page.getByLabel(/^Password for /);
    const locked = await protect(a5(12));
    const manyPath = join(tmpdir(), 'pdfkaro-many-pages.pdf');
    if (!existsSync(manyPath)) execFileSync(process.execPath, [join(here, '../fixtures/make-many-pages.mjs'), tmpdir()], { stdio: 'ignore' });
    const many = await protect(new Uint8Array(readFileSync(manyPath)));

    await open(page, '/unlock-pdf');
    const seen = watch(context, page);
    await pick(page, 'qz8locked.pdf', locked);
    await expect(passwordField).toBeFocused({ timeout: 60_000 });
    await passwordField.fill(secret);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: tooMany('qz8locked.pdf') })).toBeVisible({ timeout: 60_000 });
    await expect(repairLink(page)).toHaveCount(0);
    await expect(mainButton).toHaveCount(0);
    await page.getByRole('button', { name: 'Choose another file' }).last().click();

    await pick(page, 'qz8many.pdf', many);
    await expect(passwordField).toBeFocused({ timeout: 60_000 });
    await passwordField.fill(secret);
    const entered = Date.now();
    await page.keyboard.press('Enter');
    await expect(mainButton).toBeVisible({ timeout: 120_000 });
    test.info().annotations.push({ type: 'ready', description: `qz8many.pdf ${Date.now() - entered} ms after the password` });

    await headersRead(seen);
    expect(violations(seen, new URL(page.url()).origin, ['qz8locked', 'qz8many', secret], toolFiles('unlock-pdf').all)).toEqual([]);
    expect(lines).toEqual([]);
    await expectNothingStored(page, context);
  });
});
