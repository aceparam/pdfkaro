// bound-fflate-packing, tasks 3.1 and 3.3 (design decisions 3 and 9). A capture test: fflate's Deflate is wrapped for
// every engine, run on fixtures of each kind it takes, and every construction must be at level 1, or at level 6 while a
// deflate grant was used (at most two constructions a use: a stream written again with its window stored makes a
// second). Only Compress PDF, Compress to a target size and Grayscale PDF may pack at level 6. And no grant is ever
// asked to make more encodes than its uses (each `use()` true): Compress to a target size's measured and written sizes
// stay at one level.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PackGrant } from '../../src/engines/pack';
import type { EngineModule } from '../../src/engines/types';
import { allTools, engineIds } from './engine-loads-helpers';
import { losslessPictures } from './packing-helpers';

const levels: number[] = [];
vi.mock('fflate', async (original) => {
  const real = await original<typeof import('fflate')>();
  class Deflate extends real.Deflate {
    constructor(options: { level?: number; dictionary?: Uint8Array }, ondata?: (chunk: Uint8Array, final: boolean) => void) {
      levels.push(options?.level ?? -1);
      super(options as never, ondata as never);
    }
  }
  return { ...real, Deflate };
});

const fixtures = join(__dirname, '../fixtures');
const read = (...path: string[]) => new Uint8Array(readFileSync(join(fixtures, ...path)));
const pdfs = ['compress-lossless.pdf', 'compress-kinds.pdf', 'extract-kinds.pdf', 'rich.pdf', 'images.pdf', 'multilingual.pdf'];
const inputs: Record<string, () => Uint8Array[][]> = {
  'images-to-pdf': () => [[read('pictures', 'alpha.png'), read('pictures', 'screenshot.png'), read('pictures', 'details.jpg')]],
  'webp-tiff-to-pdf': () => [[read('webp-tiff', 'alpha-lossless.webp')], [read('webp-tiff', 'bilevel-none.tif')], [read('webp-tiff', 'rgba-associated.tif')]],
  'text-to-pdf': () => [[read('text', 'notes.md')]],
  'word-to-pdf': () => [[read('office', 'document.docx')]],
  'excel-to-pdf': () => [[read('office', 'workbook.xlsx')]],
  'powerpoint-to-pdf': () => [[read('office', 'slides.pptx')]],
  'web-page-to-pdf': () => [[read('office', 'page.html')], [read('office', 'page.mhtml')]],
  'compare-pdf': () => [pdfs.slice(0, 2).map((name) => read(name))],
  'merge-pdf': () => [pdfs.slice(0, 2).map((name) => read(name))],
  'interleave-pdf': () => [pdfs.slice(0, 2).map((name) => read(name))],
};
const optionsFor: Record<string, Record<string, unknown>> = { 'watermark-pdf': { text: 'DRAFT' }, 'text-to-pdf': { format: 'markdown', paper: 'a4' }, 'web-page-to-pdf': { paper: 'a4' } };
const granted = new Set(['compress-pdf', 'compress-to-target', 'grayscale-pdf']);

/** The levels of every Deflate made while `call` runs, and every `use()` answer of every grant. */
async function captured(call: () => Promise<unknown>): Promise<{ levels: number[]; uses: boolean[] }> {
  levels.length = 0;
  const uses: boolean[] = [];
  const use = PackGrant.prototype.use;
  const spy = vi.spyOn(PackGrant.prototype, 'use').mockImplementation(function (this: PackGrant) {
    const answer = use.call(this);
    uses.push(answer);
    return answer;
  });
  try {
    await call();
  } finally {
    spy.mockRestore();
  }
  return { levels: [...levels], uses };
}

describe('every Deflate an engine makes (decision 9)', { timeout: 600_000 }, () => {
  for (const id of engineIds) {
    it(`${id}: level 1, or level 6 under a used deflate grant`, async () => {
      const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
      const jobs = inputs[id]?.() ?? pdfs.map((name) => [read(name)]);
      let six = 0;
      let used = 0;
      let made = 0;
      for (const files of jobs) {
        const found = await captured(async () => {
          try {
            // Every fixture is under Compress to a target size's smallest target: its own step takes half the file as one.
            if (id === 'compress-to-target') await (engine as unknown as typeof import('../../src/engines/tools/compress-to-target')).shrinkToBytes(files[0]!, Math.floor(files[0]!.length / 2), [], allTools, () => {});
            else await engine.run(files, { passwords: [], ...optionsFor[id] } as never, () => {}, allTools);
          } catch {
            // A job that needs options or another kind of file stops; what it made before still counts.
          }
        });
        made += found.levels.length;
        for (const level of found.levels) expect([1, 6]).toContain(level);
        six += found.levels.filter((level) => level === 6).length;
        used += found.uses.filter(Boolean).length;
        // No grant is asked for more encodes than it has (task 3.3).
        expect(found.uses.every(Boolean), `${id}: a grant refused a use`).toBe(true);
      }
      expect(six).toBeLessThanOrEqual(2 * used);
      if (!granted.has(id)) expect(six).toBe(0);
      // The tools that pack lossless pictures or drawings did pack on these fixtures.
      if (id === 'compress-pdf' || id === 'compress-to-target' || id === 'webp-tiff-to-pdf' || id === 'extract-images') expect(made).toBeGreaterThan(0);
    });
  }
});

describe('a deflate grant covers every encode of its picture (task 3.3)', { timeout: 600_000 }, () => {
  it('Compress to a target size measures and writes each lossless picture under one grant, never past its uses', async () => {
    const { shrinkToBytes } = await import('../../src/engines/tools/compress-to-target');
    const file = losslessPictures(2, 3);
    const found = await captured(() => shrinkToBytes(file, 20_000, [], allTools, () => {}));
    expect(found.uses.length).toBeGreaterThan(2);
    expect(found.uses.every(Boolean)).toBe(true);
    expect(found.levels.filter((level) => level === 6).length).toBeGreaterThan(0);
  });

  // Stage 2: when the final write packs every stream again (`--recompress-flate`), Compress PDF asks no deflate grant for its
  // pictures, so the allowance stays for that write; each picture packs at level 1 (before, 5 grants were used here).
  it('Compress PDF asks no deflate grant when its final write packs again', async () => {
    const { run } = await import('../../src/engines/tools/compress-pdf');
    const found = await captured(() => run([losslessPictures(2, 3)], { passwords: [] } as never, () => {}, allTools));
    expect(found.uses).toEqual([]);
    expect(found.levels.length).toBeGreaterThanOrEqual(5);
    expect(found.levels.every((level) => level === 1)).toBe(true);
  });
});
