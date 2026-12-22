// Overlapping streams (bound-stream-unpacking, stage 2 security, task 7.1): a cross-reference table can place stream
// objects inside one another's data, every /Length right, so qpdf's listing is clean while the stated lengths add up to
// many times the file. qpdf then copies, packs or unpacks the same bytes once per object. Every reading adds up the
// stated lengths of every stream before any raw read and turns the file away as too many parts past the file's size
// plus a small slack. Imports nothing from repack.ts, so it runs against the build before this fix to fail first.

import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { readPdf } from '../../src/engines/inspect';
import type { Qpdf } from '../../src/engines/qpdf';
import { readDictionaries } from '../../src/engines/qpdf-dicts';
import { recompressProblem } from '../../src/engines/shrink';
import { makeRun, RepairFailed } from '../../src/engines/tools/repair-pdf';
import { nodeInflate } from './listing-estimate-helpers';
import { listingOf } from './page-tree-helpers';
import { nestedFile, twoLetters } from './repack-helpers';
import { damagedCopy, tools as repairTools } from './repair-helpers';
import { recordingTools } from './stamp-helpers';

const packed = { kind: 'unsupported', reason: 'too-many-parts' };
// As repack.ts sets it (repeated here so this file runs against the build before the fix).
const overlapSlack = 4096;

function withInflate(): ReturnType<typeof recordingTools> {
  const recorded = recordingTools();
  recorded.tools = { ...recorded.tools, inflateStream: async () => ({ start: nodeInflate }) };
  return recorded;
}

/** The raw reads made on the reading's qpdf. */
const rawReads = (calls: string[][][]) => calls.flat().filter((args) => args.includes('--json-stream-data=file'));

/**
 * The same-run reference rule (entries 53 and 54): the crafted reading within 1.5 times an ordinary reading of a file
 * of about the same size, plus 200 ms, under a 10 s ceiling, the shortest of three back-to-back rounds each.
 */
async function expectWithinReference(crafted: () => Promise<unknown>, reference: () => Promise<unknown>): Promise<number> {
  let ordinary = Number.POSITIVE_INFINITY;
  let timed = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 3; round += 1) {
    let begun = performance.now();
    await reference();
    ordinary = Math.min(ordinary, performance.now() - begun);
    begun = performance.now();
    await crafted();
    timed = Math.min(timed, performance.now() - begun);
  }
  expect(timed).toBeLessThan(10_000);
  expect(timed).toBeLessThanOrEqual(1.5 * ordinary + 200);
  return timed;
}

/** The stated lengths of every stream in a file's listing, added up, less the file's size. */
async function statedExcess(bytes: Uint8Array): Promise<number> {
  const listing = await listingOf(bytes);
  let total = 0;
  for (const entry of listing.objects.values()) {
    if (!('stream' in entry)) continue;
    const given = entry.stream.dict['/Length'];
    const found = typeof given === 'string' ? listing.objects.get(given) : undefined;
    total += typeof given === 'number' ? given : found && 'value' in found ? (found.value as number) : Number.NaN;
  }
  return total - bytes.length;
}

const megabyte = 1024 * 1024;
const shapes: { name: string; bytes: () => Uint8Array }[] = [
  // Security's figures: 1,000 nested over 1 MB made plainCopy write 1.04 GB in 8.4 s at 3.27 GB; 200 unfiltered over
  // two letters took 47 s; 2,100 ASCIIHex ran all 64 raw reads, about 2 GiB in 6.9 s, and still read as ready.
  { name: 'Flate (the plain name, not counted), 1,000 deep', bytes: () => nestedFile(1000, twoLetters(megabyte), '/Filter /FlateDecode') },
  { name: 'Flate with indirect lengths, 300 deep', bytes: () => nestedFile(300, twoLetters(megabyte), '/Filter /FlateDecode', { indirect: true }) },
  { name: 'unfiltered two letters, 200 deep', bytes: () => nestedFile(200, twoLetters(megabyte)) },
  { name: 'ASCIIHex, 300 deep', bytes: () => nestedFile(300, twoLetters(megabyte), '/Filter /ASCIIHexDecode') },
];

describe('task 7.1: overlapping streams are turned away at reading', () => {
  test.each(shapes)('$name', async ({ bytes }) => {
    const file = bytes();
    // A clean listing: every length is right, and qpdf reads each object where the table places it.
    const listing = await listingOf(file);
    expect(listing.clean).toBe(true);
    expect(await statedExcess(file)).toBeGreaterThan(100 * file.length);
    const recorded = withInflate();
    expect((await readPdf(file, undefined, recorded.tools)).outcome).toEqual(packed);
    // Before any raw read.
    expect(rawReads(recorded.calls)).toEqual([]);
    // Quickly: within an ordinary reading of a file of the same size holding the same bytes once.
    const ordinary = nestedFile(1, Buffer.alloc(file.length - 600, 'a'));
    expect((await readPdf(ordinary, undefined, withInflate().tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    await expectWithinReference(
      () => readPdf(file, undefined, withInflate().tools),
      () => readPdf(ordinary, undefined, withInflate().tools),
    );
  }, 120_000);

  test('the edge: stated lengths past the file by the slack read as ready, one byte more is turned away', async () => {
    // Two objects, one inside the other: the stated lengths add up to the file's size less its headers and table, plus
    // the inner object's length. The inner data is sized so the excess is exactly the slack.
    const make = (inner: number) => nestedFile(2, Buffer.alloc(inner, 'a'));
    let inner = overlapSlack + 600;
    for (let tries = 0; tries < 5; tries += 1) inner += overlapSlack - (await statedExcess(make(inner)));
    const within = make(inner);
    const past = make(inner + 1);
    expect(await statedExcess(within)).toBe(overlapSlack);
    expect(await statedExcess(past)).toBe(overlapSlack + 1);
    expect((await readPdf(within, undefined, withInflate().tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    expect((await readPdf(past, undefined, withInflate().tools)).outcome).toEqual(packed);
  });

  test('an ordinary file far from the edge reads as ready', async () => {
    const data = deflateSync(twoLetters(200_000));
    const file = nestedFile(1, data, '/Filter /FlateDecode');
    expect(await statedExcess(file)).toBeLessThan(0);
    expect((await readPdf(file, undefined, withInflate().tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
  });

  test("Repair PDF's job stops on qpdf's own view before any check or rewrite; a damaged copy goes through pdf-lib, which reads each object once", async () => {
    const file = nestedFile(300, twoLetters(megabyte), '/Filter /FlateDecode');
    const recording = recordingTools();
    const tools = { ...repairTools, qpdf: recording.tools.qpdf, inflateStream: async () => ({ start: nodeInflate }) };
    await expect(makeRun()([file], {}, () => undefined, tools)).rejects.toBeInstanceOf(RepairFailed);
    const calls = recording.calls.flat();
    expect(calls.filter((args) => args.includes('--object-streams=disable'))).toEqual([]);
    expect(calls.filter((args) => args.includes('/dev/null'))).toEqual([]);
    // qpdf cannot read a damaged copy; the pre-pass rebuilds it linearly, so pdf-lib holds the outer object only and its
    // bytes, written fresh, overlap nothing: the repaired file is small.
    const [out] = await makeRun()([damagedCopy(file)], {}, () => undefined, { ...repairTools, inflateStream: async () => ({ start: nodeInflate }) });
    expect(out!.length).toBeLessThan(file.length);
  }, 120_000);

  test.each(shapes)("the compress tools' recompress count: $name is past the budget before any raw read", async ({ bytes }) => {
    // The compress tools list the file themselves and count --recompress-flate's work on that listing's qpdf: the same
    // overlap turns the count over at once, with no raw read (stage 2 code review, item 1).
    const file = bytes();
    const recorded = withInflate();
    const qpdf = (await recorded.tools.qpdf!()) as Qpdf;
    qpdf.write('/in.pdf', file);
    const dicts = readDictionaries(qpdf, []);
    expect(dicts?.clean).toBe(true);
    const count = await recompressProblem(qpdf, [], dicts, new Set(), file.length, recorded.tools);
    expect(count.over).toBe(true);
    expect(count.work).toBe(Number.POSITIVE_INFINITY);
    expect(rawReads(recorded.calls)).toEqual([]);
  }, 120_000);
});
