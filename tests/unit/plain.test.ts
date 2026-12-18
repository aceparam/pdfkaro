// The steps the page engines share (src/engines/plain.ts): the plain copy, the
// check of a list of pages and qpdf's page list. Extract and Delete both use
// them; their own tests cover keepPages through real runs. The argument file's
// tests moved with it to qpdf-json.test.ts.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createQpdf, type Qpdf } from '../../src/engines/qpdf';
import { chosenPages, pageList, plainCopy, writeTurned } from '../../src/engines/plain';
import type { EngineTools } from '../../src/engines/types';
import { PackAllowance } from '../../src/engines/pack';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
const tools: EngineTools = { qpdf: makeQpdf };
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));

async function qpdfOn(bytes: Uint8Array, args: string[]): Promise<{ code: number; out: string }> {
  const qpdf: Qpdf = await makeQpdf();
  qpdf.write('/check.pdf', bytes);
  return qpdf.call([...args, '/check.pdf']);
}
const pageCount = async (bytes: Uint8Array) => Number((await qpdfOn(bytes, ['--show-npages'])).out.trim());

describe('the pages chosen', () => {
  it('takes sorted, unique whole numbers in range, at least one', () => {
    expect(chosenPages(12, [1, 3, 7])).toEqual([1, 3, 7]);
    expect(chosenPages(12, [12])).toEqual([12]);
  });

  it('refuses none, repeats, disorder, out of range and anything not a whole number', () => {
    for (const chosen of [[], [3, 3], [7, 3], [0], [13], [2.5], ['1'], 'all', null, undefined]) {
      expect(() => chosenPages(12, chosen), JSON.stringify(chosen)).toThrow();
    }
  });

  it('joins runs of pages as ranges', () => {
    expect(pageList([1, 2, 3, 7])).toBe('1-3,7');
    expect(pageList([5])).toBe('5');
    expect(pageList([1, 3, 5])).toBe('1,3,5');
    expect(pageList([9, 10, 11, 12])).toBe('9-12');
  });
});

describe('the shared plain copy', () => {
  it('decrypts, counts pages, and refuses a wrong password', async () => {
    const { plain, pages } = await plainCopy(tools, fixture('password.pdf'), 'open-sesame');
    expect(pages).toBe(3);
    expect((await qpdfOn(plain, ['--show-encryption'])).out).toContain('not encrypted');
    await expect(plainCopy(tools, fixture('password.pdf'), 'wrong')).rejects.toThrow(/password/);
  });
});

describe('writing turned pages', () => {
  it('turns each group by its own angle in one write, with no list repeated', async () => {
    const { plain } = await plainCopy(tools, fixture('pages-500.pdf'), undefined);
    const output = await writeTurned(tools, plain, { 1: [1, 2], 2: [3], 3: [4, 500] }, new PackAllowance(plain.length));
    expect(await pageCount(output)).toBe(500);
    const shown = JSON.parse((await qpdfOn(output, ['--json=2', '--json-key=pages', '--json-key=qpdf'])).out) as { pages: { object: string }[]; qpdf: [unknown, Record<string, { value: { '/Rotate'?: number } }>] };
    const turn = (index: number) => shown.qpdf[1][`obj:${shown.pages[index]!.object}`]!.value['/Rotate'] ?? 0;
    expect([0, 1, 2, 3, 4, 499].map(turn)).toEqual([90, 90, 180, 270, 0, 270]);
    // Object streams go back in: the result is no bigger than the input.
    expect(output.length).toBeLessThanOrEqual(fixture('pages-500.pdf').length);
  }, 120_000);
});
