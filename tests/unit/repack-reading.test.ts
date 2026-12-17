// The re-pack count at reading (bound-stream-unpacking, tasks 1.2 and 1.3): crafted files whose streams qpdf's default
// write would unpack past the budget are turned away by every PDF reading, before any job, within a same-run reference;
// and the count as a reading makes it. Imports nothing from repack.ts, so it runs against main to fail first.

import { deflateSync, inflateSync } from 'node:zlib';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { readPdf } from '../../src/engines/inspect';
import type { InflateStart } from '../../src/engines/types';
import { nodeInflate } from './listing-estimate-helpers';
import { protectedCopy, writePdf, type Objects } from './page-tree-helpers';
import { craftedRepack, flateZeros, hex, latin1, metadataFile, once, password, shapeFile, withCryptStream } from './repack-helpers';
import { recordingTools } from './stamp-helpers';

const packed = { kind: 'unsupported', reason: 'too-many-parts' };
// As repack.ts sets them (repeated here so this file runs against main): the work budget and each stream's charge.
const repackBudget = (size: number) => 32 * 1024 * 1024 + 64 * size;
const repackStreamCharge = 4096;
const start: InflateStart = nodeInflate;

/** Recording tools with the browser's decompressor, as the worker gives it. */
function withInflate(): ReturnType<typeof recordingTools> {
  const recorded = recordingTools();
  recorded.tools = { ...recorded.tools, inflateStream: async () => ({ start }) };
  return recorded;
}

/** Every argument list that wrote the file anew (a default write: any call naming an output PDF). */
const writes = (calls: string[][][]) => calls.flat().filter((args) => args.some((arg) => /\.pdf$/.test(arg) && arg !== '/in.pdf'));
/** The raw reads made on the reading's qpdf. */
const rawReads = (calls: string[][][]) => calls.flat().filter((args) => args.includes('--json-stream-data=file'));

/** The shortest of two timed rounds of `step`, in ms. */
async function shortest(step: () => Promise<unknown>): Promise<number> {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 2; round += 1) {
    const begun = performance.now();
    await step();
    best = Math.min(best, performance.now() - begun);
  }
  return best;
}

/**
 * The same-run reference rule (as entries 53 and 54): the crafted reading within 1.5 times an ordinary reading of a
 * file of the same size, plus 200 ms, and under a 10 s ceiling.
 */
async function expectWithinReference(crafted: () => Promise<unknown>, reference: () => Promise<unknown>): Promise<void> {
  const ordinary = await shortest(reference);
  const timed = await shortest(crafted);
  expect(timed).toBeLessThan(10_000);
  expect(timed).toBeLessThanOrEqual(1.5 * ordinary + 200);
}

/** An ordinary file of about the same size: one plain Flate step over the same zeros, which qpdf's write leaves packed. */
const ordinaryLike = (bytes: Uint8Array) => once(`ordinary ${bytes.length}`, () => shapeFile('/Filter /FlateDecode', flateZeros(Math.max(1, (bytes.length - 400) * 1000))));

describe('task 1.2: crafted files are turned away at reading', () => {
  const crafted = craftedRepack();
  test.each(crafted.map((shape) => [shape.name, shape.bytes] as const))('%s', async (_name, make) => {
    const bytes = make();
    const recorded = withInflate();
    const read = await readPdf(bytes, undefined, recorded.tools);
    expect(read.outcome).toEqual(packed);
    expect(read.tree).toBe('packed');
    // One qpdf, asked to count the pages, list the dictionaries and read raw data: nothing writes the file.
    expect(recorded.made()).toBe(1);
    expect(writes(recorded.calls)).toEqual([]);
    const reference = ordinaryLike(bytes);
    expect((await readPdf(reference, undefined, recorded.tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    await expectWithinReference(
      () => readPdf(bytes, undefined, recorded.tools),
      () => readPdf(reference, undefined, recorded.tools),
    );
  }, 120_000);

  test('the catalog /Metadata of 512 MiB, encrypted', async () => {
    const plain = once('meta', () => metadataFile(flateZeros(512 * 1024 * 1024)));
    const bytes = once('meta-encrypted', () => new Uint8Array(0));
    const locked = bytes.length > 0 ? bytes : await protectedCopy(plain, password);
    const recorded = withInflate();
    const read = await readPdf(locked, password, recorded.tools);
    expect(read.outcome).toEqual(packed);
    expect(writes(recorded.calls)).toEqual([]);
    const reference = await protectedCopy(ordinaryLike(locked), password);
    await expectWithinReference(
      () => readPdf(locked, password, recorded.tools),
      () => readPdf(reference, password, recorded.tools),
    );
  }, 120_000);

  test('[/Crypt /FlateDecode] in a protected file, opened with its password', async () => {
    const bytes = await withCryptStream(flateZeros(256 * 1024 * 1024));
    const recorded = withInflate();
    expect((await readPdf(bytes, password, recorded.tools)).outcome).toEqual(packed);
    expect(writes(recorded.calls)).toEqual([]);
  }, 120_000);

  test('a crafted stream beside a page tree that fails the check is too many parts, not damaged', async () => {
    const objects: Objects = new Map([
      [1, '<< /Type /Catalog /Pages 2 0 R >>'],
      [2, '<< /Type /Pages /Kids [3 0 R] /Count 5 >>'],
      [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'],
    ]);
    const one = once('one', () => new Uint8Array(flateZeros(256 * 1024 * 1024)));
    objects.set(4, `<< /Filter [/FlateDecode] /Length ${one.length} >>\nstream\n${latin1(one)}\nendstream`);
    const read = await readPdf(writePdf(objects), undefined, withInflate().tools);
    expect(read.outcome).toEqual(packed);
    expect(read.tree).toBe('packed');
  }, 60_000);
});

/** A file of exactly `length` bytes: `objects` and a padding stream with no filter, which is never counted. */
function fileOfLength(length: number, objects: Objects): Uint8Array {
  const pad = Math.max(...objects.keys()) + 1;
  let padding = 0;
  for (let round = 0; round < 4; round += 1) {
    const all = new Map(objects);
    all.set(pad, `<< /Length ${padding} >>\nstream\n${' '.repeat(padding)}\nendstream`);
    const bytes = writePdf(all);
    if (bytes.length === length) return bytes;
    padding += length - bytes.length;
    if (padding < 0) throw new Error('The objects are already longer than asked.');
  }
  throw new Error('The padding did not settle.');
}

/** A one-page file of exactly `length` bytes whose drawing is `[/FlateDecode]` over `zeros` zeros. */
const arrayFile = (length: number, zeros: number) => arrayFileOf(length, flateZeros(zeros));

/** Bytes that do not pack: a seeded sequence. */
function noise(size: number): Buffer {
  const bytes = Buffer.alloc(size);
  let state = 12345;
  for (let index = 0; index < size; index += 1) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    bytes[index] = state >>> 24;
  }
  return bytes;
}

/** A one-page file of exactly `length` bytes whose drawing is `[/FlateDecode]` over `data`, already packed. */
function arrayFileOf(length: number, data: Buffer): Uint8Array {
  return fileOfLength(
    length,
    new Map([
      [1, '<< /Type /Catalog /Pages 2 0 R >>'],
      [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
      [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'],
      [4, `<< /Filter [/FlateDecode] /Length ${data.length} >>\nstream\n${latin1(data)}\nendstream`],
    ]),
  );
}

describe('task 1.3: the count at reading', () => {
  test('nothing is read when the bound fits after a clean listing', async () => {
    const bytes = shapeFile('/Filter [/FlateDecode]', deflateSync(Buffer.from('0 0 m 9 9 l S\n'.repeat(50))));
    const recorded = withInflate();
    expect((await readPdf(bytes, undefined, recorded.tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    expect(rawReads(recorded.calls)).toEqual([]);
    expect(recorded.calls[0]).toHaveLength(2);
  });

  test('a file qpdf warns about (as when it rebuilds a table) never takes the shortcut', async () => {
    const data = deflateSync(Buffer.from('0 0 m 9 9 l S\n'.repeat(50)));
    // The page tree names its page count twice, as in warning.pdf: qpdf reads it and warns.
    const objects: Objects = new Map([
      [1, '<< /Type /Catalog /Pages 2 0 R >>'],
      [2, '<< /Type /Pages /Count 1 /Kids [3 0 R] /Count 1 >>'],
      [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'],
      [4, `<< /Filter [/FlateDecode] /Length ${data.length} >>\nstream\n${latin1(data)}\nendstream`],
    ]);
    const recorded = withInflate();
    expect((await readPdf(writePdf(objects), undefined, recorded.tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    expect(rawReads(recorded.calls)).toHaveLength(1);
  });

  test('a Flate array just within and just past the budget', async () => {
    const length = 300_000;
    const budget = repackBudget(length);
    const within = arrayFile(length, budget - repackStreamCharge);
    const past = arrayFile(length, budget - repackStreamCharge + 1);
    expect(within.length).toBe(length);
    expect(past.length).toBe(length);
    expect((await readPdf(within, undefined, withInflate().tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    expect((await readPdf(past, undefined, withInflate().tools)).outcome).toEqual(packed);
  }, 60_000);
  test('a count needed with no decompressor fails closed', async () => {
    // 100 KB that do not pack: a bound past the budget, a count of 100 KB.
    const bytes = arrayFileOf(300_000, deflateSync(noise(100_000)));
    const recorded = recordingTools();
    expect('inflateStream' in recorded.tools).toBe(false);
    // Its bound passes the budget, so raw data must be counted.
    expect((await readPdf(bytes, undefined, recorded.tools)).outcome).toEqual(packed);
    expect((await readPdf(bytes, undefined, withInflate().tools)).outcome).toMatchObject({ kind: 'ready' });
  });

  test("a protected file's raw data is counted decrypted", async () => {
    // Just within the budget: had the raw read given encrypted bytes, the decompressor would fail and the stream count
    // 1,032 times its length, past the budget.
    // 60 KB that do not pack and 20 MiB of zeros: a bound past the budget, so the raw data is read and counted.
    const data = deflateSync(Buffer.concat([noise(60_000), Buffer.alloc(20 * 1024 * 1024)]), { level: 9 });
    const bytes = await withCryptStream(data);
    expect(data.length * 1032).toBeGreaterThan(repackBudget(bytes.length));
    const recorded = withInflate();
    expect((await readPdf(bytes, password, recorded.tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    expect(rawReads(recorded.calls)).toHaveLength(1);
    expect(inflateSync(data).length).toBeLessThan(repackBudget(bytes.length));
  }, 60_000);

  describe('no file contents in any error or console line', () => {
    afterEach(() => vi.restoreAllMocks());
    test('crafted and ordinary readings', async () => {
      const lines: unknown[] = [];
      for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) vi.spyOn(console, method).mockImplementation((...args) => lines.push(args));
      const marker = 'SECRET-MARKER-WORDS';
      const text = Buffer.from(`BT (${marker}) Tj ET\n`.repeat(1000));
      for (const bytes of [shapeFile('/Filter [/FlateDecode]', deflateSync(text)), shapeFile('/Filter [/ASCIIHexDecode /FlateDecode]', hex(deflateSync(text))), craftedRepack()[0]!.bytes()]) {
        const read = await readPdf(bytes, undefined, withInflate().tools);
        expect(JSON.stringify(read.outcome)).not.toContain(marker);
      }
      expect(lines).toEqual([]);
    }, 60_000);
  });
});
