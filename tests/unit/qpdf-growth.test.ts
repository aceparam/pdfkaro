// The memory bound on qpdf (`Qpdf.call`'s `growth`, fix-page-tree-counts stage 2 round 2): one budget per qpdf
// instance, held against the memory's size when its first bounded call started, so two bounded calls on one qpdf can
// never together grow it past the bound, and growth in an unbounded call between them counts too. Run against a
// stand-in for the Emscripten module that grows a real WebAssembly memory as told, through
// `WebAssembly.Memory.prototype.grow` as qpdf's glue does, so the sizes are exact and small.

import { describe, expect, it } from 'vitest';
import { createQpdf, type Qpdf } from '../../src/engines/qpdf';
import { maxListingGrowth } from '../../src/engines/qpdf-dicts';
import { makeQpdf, objectStreamBomb } from './page-tree-helpers';
import { fixture } from './stamp-helpers';

const page = 64 * 1024;
const budget = 4 * 1024 * 1024;

/** A qpdf whose `callMain(['grow', n])` grows its memory by n pages, failing as qpdf does when a growth is refused. */
async function standIn(): Promise<{ qpdf: Qpdf; size: () => number }> {
  const memory = new WebAssembly.Memory({ initial: 16, maximum: 4096 });
  const module = {
    get HEAP8() {
      return new Int8Array(memory.buffer);
    },
    callMain(given: string[]): number {
      // The wrapper puts its packing level first (bound-qpdf-packing); the stand-in reads what follows it.
      const args = given.filter((arg) => !arg.startsWith('--compression-level='));
      // Growing by nothing never calls grow, as qpdf's allocator does not when its heap has room.
      if (Number(args[1]) === 0) return 0;
      try {
        memory.grow(Number(args[1]));
      } catch {
        // qpdf's allocation fails (std::bad_alloc) and it leaves through exit(2).
        throw { status: 2 };
      }
      return 0;
    },
    FS: {},
  };
  const qpdf = await createQpdf(async () => async () => module, 'unused.wasm');
  return { qpdf, size: () => memory.buffer.byteLength };
}

const grow = (bytes: number) => ['grow', String(bytes / page)];

describe('the memory bound on qpdf', () => {
  it('holds every bounded call on one qpdf to one budget, not one each', async () => {
    const { qpdf, size } = await standIn();
    const start = size();
    expect(qpdf.call(grow(3 * 1024 * 1024), { growth: budget })).toMatchObject({ code: 0, refusedGrowth: false });
    // A second call that alone fits the bound, but together with the first passes it, is refused.
    expect(qpdf.call(grow(2 * 1024 * 1024), { growth: budget })).toMatchObject({ code: 2, refusedGrowth: true });
    expect(size() - start).toBeLessThanOrEqual(budget);
    // What is left still fits.
    expect(qpdf.call(grow(1024 * 1024), { growth: budget })).toMatchObject({ code: 0, refusedGrowth: false });
    expect(size() - start).toBe(budget);
    // The browser's own grow is back after each call: an unbounded call grows as it likes.
    expect(qpdf.call(grow(1024 * 1024))).toEqual({ code: 0, out: '', printed: '' });
  });

  it('counts growth in an unbounded call made after the first bounded one, even when that one grew nothing', async () => {
    const { qpdf, size } = await standIn();
    const start = size();
    expect(qpdf.call(grow(0), { growth: budget })).toMatchObject({ code: 0, refusedGrowth: false });
    expect(qpdf.call(grow(3 * 1024 * 1024)).code).toBe(0);
    expect(qpdf.call(grow(2 * 1024 * 1024), { growth: budget })).toMatchObject({ code: 2, refusedGrowth: true });
    expect(size() - start).toBe(3 * 1024 * 1024);
  });

  it('starts each qpdf instance with a budget of its own', async () => {
    const first = await standIn();
    expect(first.qpdf.call(grow(budget), { growth: budget }).refusedGrowth).toBe(false);
    const second = await standIn();
    expect(second.qpdf.call(grow(budget), { growth: budget }).refusedGrowth).toBe(false);
    expect(second.qpdf.call(grow(page), { growth: budget }).refusedGrowth).toBe(true);
  });

  it('reads the real glue\'s memory size at the first bounded call, so later growth in an unbounded call counts', async () => {
    const qpdf = await makeQpdf();
    qpdf.write('/small.pdf', fixture('text.pdf'));
    expect(qpdf.call(['--show-npages', '/small.pdf'], { growth: maxListingGrowth })).toMatchObject({ code: 0, refusedGrowth: false });
    // An unbounded count of a 400 MiB object stream grows qpdf's memory by more than the budget…
    qpdf.write('/in.pdf', await objectStreamBomb(400, { inStream: true }));
    expect(qpdf.call(['--show-npages', '/in.pdf']).code).toBe(0);
    // …so the next bounded call that grows memory at all (a 500 MiB stream needs more than the heap the 400 MiB one
    // left, about 100 MiB more) is refused. Were the start taken at that call's first growth (no `HEAP8` read), it
    // would pass.
    qpdf.remove('/in.pdf');
    qpdf.write('/big.pdf', await objectStreamBomb(500, { inStream: true }));
    expect(qpdf.call(['--show-npages', '/big.pdf'], { growth: maxListingGrowth }).refusedGrowth).toBe(true);
  }, 60_000);
});
