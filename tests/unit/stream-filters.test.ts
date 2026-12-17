// The filter check at reading (fix-filter-chains): crafted streams qpdf would unpack without bound in a job's write or
// check are turned away by every PDF tool's reading, before any job; the rules one by one; the check's own work on
// hostile listings; and the jobs and tools that read a file again.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { readPdf } from '../../src/engines/inspect';
import { filterProblem, maxPredictorRow, referenceDepth } from '../../src/engines/stream-filters';
import { makeInspect as fillInspect } from '../../src/engines/tools/fill-pdf-form';
import { makeInspect as flattenInspect } from '../../src/engines/tools/flatten-pdf';
import { run as picturesRun } from '../../src/engines/tools/pdf-to-images';
import { run as textRun } from '../../src/engines/tools/pdf-to-text';
import { makeInspect as repairInspect, makeRun as repairRun, RepairFailed } from '../../src/engines/tools/repair-pdf';
import { inspect as unlockInspect } from '../../src/engines/tools/unlock-pdf';
import type { Dict } from '../../src/engines/qpdf-dicts';
import { lyingCounts, treeObjects, writePdf } from './page-tree-helpers';
import { damagedCopy, tools as repairTools } from './repair-helpers';
import { recordingTools } from './stamp-helpers';
import { craftedShapes, layeredZeros, listingOf, ordinaryShape, streamFile } from './stream-filters-helpers';

const packed = { kind: 'unsupported', reason: 'too-many-parts' };
const noProgress = () => undefined;

/** The shortest of two timed rounds of `step`, in ms. */
async function shortest(step: () => Promise<unknown>): Promise<number> {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 2; round += 1) {
    const start = performance.now();
    await step();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

describe('crafted streams are turned away at reading', () => {
  const shapes = craftedShapes();
  test.each(shapes.map((shape) => [shape.name, shape.bytes] as const))('%s', async (_name, bytes) => {
    const recorded = recordingTools();
    const read = await readPdf(bytes, undefined, recorded.tools);
    expect(read.outcome).toEqual(packed);
    expect(read.tree).toBe('packed');
    expect(read.pageIds).toBeUndefined();
    // One qpdf, asked only to count the pages and list the dictionaries: nothing unpacks the stream.
    expect(recorded.made()).toBe(1);
    expect(recorded.calls[0]!.map((args) => args.find((arg) => arg === '--show-npages' || arg.startsWith('--json')))).toEqual(['--show-npages', '--json=2']);
    const reference = ordinaryShape();
    expect((await readPdf(reference, undefined, recorded.tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    const crafted = await shortest(() => readPdf(bytes, undefined, recorded.tools));
    const ordinary = await shortest(() => readPdf(reference, undefined, recorded.tools));
    expect(crafted).toBeLessThanOrEqual(1.5 * ordinary + 200);
  }, 60_000);

  test('a crafted stream beside a page tree that fails the check is too many parts, not damaged', async () => {
    const objects = treeObjects(lyingCounts());
    const next = Math.max(...objects.keys()) + 1;
    objects.set(next, `<< /Filter [/FlateDecode /FlateDecode] /Length 0 >>\nstream\n\nendstream`);
    const read = await readPdf(writePdf(objects), undefined, recordingTools().tools);
    expect(read.outcome).toEqual(packed);
    expect(read.tree).toBe('packed');
  });
});

describe('tools and jobs that read the file again', () => {
  const [twoLayers, , , hugeRow] = craftedShapes();

  test.each([
    ['PDF to JPG and PNG', (bytes: Uint8Array, tools: Parameters<typeof picturesRun>[3]) => picturesRun([bytes], { format: 'jpg' }, noProgress, tools)],
    ['PDF to text', (bytes: Uint8Array, tools: Parameters<typeof textRun>[3]) => textRun([bytes], {}, noProgress, tools)],
  ])('the %s job stops before PDF.js opens the file', async (_name, job) => {
    for (const shape of [twoLayers!, hugeRow!]) {
      const recorded = recordingTools();
      await expect(job(shape.bytes, recorded.tools)).rejects.toThrow('The pages could not be read.');
      expect(recorded.made()).toBe(1);
    }
  }, 60_000);

  test.each([
    ['Fill a form', fillInspect()],
    ['Flatten PDF', flattenInspect()],
    ['Remove a password', unlockInspect],
  ])("%s's reading turns the file away with no plain copy", async (_name, inspect) => {
    for (const shape of [twoLayers!, hugeRow!]) {
      const recorded = recordingTools();
      expect(await inspect(shape.bytes, undefined, recorded.tools)).toEqual(packed);
      expect(recorded.made()).toBe(1);
    }
  }, 60_000);

  test("Repair PDF's reading turns away a crafted file, with or without a failing tree", async () => {
    const inspect = repairInspect();
    for (const shape of [twoLayers!, hugeRow!]) expect(await inspect(shape.bytes, undefined, repairTools)).toEqual(packed);
    const objects = treeObjects(lyingCounts());
    objects.set(Math.max(...objects.keys()) + 1, `<< /Filter [/Fl /Fl] /Length 0 >>\nstream\n\nendstream`);
    expect(await inspect(writePdf(objects), undefined, repairTools)).toEqual(packed);
  }, 60_000);

  test('Repair PDF turns away a crafted stream in a file qpdf cannot list, at reading and in the job, before qpdf unpacks it', async () => {
    const inspect = repairInspect();
    const run = repairRun();
    for (const shape of [twoLayers!, hugeRow!]) {
      const damaged = damagedCopy(shape.bytes);
      const start = performance.now();
      expect(await inspect(damaged, undefined, repairTools)).toEqual(packed);
      await expect(run([damaged], {}, noProgress, repairTools)).rejects.toBeInstanceOf(RepairFailed);
      expect(performance.now() - start).toBeLessThan(5_000);
    }
  }, 60_000);

  test('Repair PDF judges qpdf\'s own view before its job rewrites a file qpdf reads but the reading could not list', async () => {
    // An unreachable object holding an unended string: qpdf counts the pages but cannot list the file (stage 1 security).
    const run = repairRun();
    for (const shape of [twoLayers!, hugeRow!]) {
      const extra = shape === twoLayers ? '/Filter [/FlateDecode /FlateDecode]' : '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 500000000 >>';
      const data = shape === twoLayers ? layeredZeros().two : new Uint8Array(deflateSync(Buffer.alloc(10)));
      const unlisted = streamFile(extra, data, ['(an unended string']);
      const recording = recordingTools();
      const tools = { ...repairTools, qpdf: recording.tools.qpdf };
      const start = performance.now();
      await expect(run([unlisted], {}, noProgress, tools)).rejects.toBeInstanceOf(RepairFailed);
      expect(performance.now() - start).toBeLessThan(5_000);
      // qpdf is never asked to rewrite the file itself (its default write unpacks every stream): the view was judged first.
      expect(recording.calls.flat().filter((args) => args.includes('--decrypt'))).toEqual([]);
    }
  }, 60_000);

  test('Repair PDF\'s job judges qpdf\'s view before its first --check, which would read through the stream', async () => {
    // Given straight to the job: files qpdf reads whole, so its --check would unpack the stream (stage 1, architect).
    const run = repairRun();
    for (const shape of [twoLayers!, hugeRow!]) {
      const recording = recordingTools();
      await expect(run([shape.bytes], {}, noProgress, { ...repairTools, qpdf: recording.tools.qpdf })).rejects.toBeInstanceOf(RepairFailed);
      const calls = recording.calls.flat();
      expect(calls.filter((args) => args.includes('--check'))).toEqual([]);
      expect(calls.filter((args) => args.includes('--decrypt'))).toEqual([]);
    }
  }, 60_000);

  test('an ordinary damaged file still reads the repair way', async () => {
    expect(await repairInspect()(damagedCopy(ordinaryShape()), undefined, repairTools)).toMatchObject({ kind: 'ready', pages: 1 });
  }, 60_000);
});

describe('the rules', () => {
  const judge = (streams: Dict[], values: Record<number, unknown> = {}) => filterProblem(listingOf(streams, values));
  const row = (parms: Dict, filter: unknown = '/FlateDecode') => judge([{ '/Filter': filter, '/DecodeParms': parms }]);

  test('unpacking steps', () => {
    expect(judge([{ '/Filter': ['/FlateDecode', '/FlateDecode'] }])).toBe('packed');
    expect(judge([{ '/Filter': ['/LZW', '/RL'] }])).toBe('packed');
    expect(judge([{ '/Filter': ['/RunLengthDecode', '/ASCII85Decode', '/Fl'] }])).toBe('packed');
    for (const passing of [undefined, '/FlateDecode', ['/FlateDecode'], ['/ASCII85Decode', '/FlateDecode'], ['/FlateDecode', '/DCTDecode'], ['/ASCIIHexDecode', '/LZWDecode'], 7, ['/Fl', 3, '/Unknown'], { '/Fl': 1 }]) {
      expect(judge([{ '/Filter': passing }])).toBeUndefined();
    }
  });

  test('the row, its defaults and the bound', () => {
    // 4,194,304 bytes passes; one more does not.
    expect(row({ '/Predictor': 12, '/Columns': maxPredictorRow })).toBeUndefined();
    expect(row({ '/Predictor': 12, '/Columns': maxPredictorRow + 1 })).toBe('packed');
    expect(row({ '/Predictor': 15, '/Columns': 65_535, '/Colors': 32, '/BitsPerComponent': 16 })).toBeUndefined();
    expect(row({ '/Predictor': 2, '/Columns': 65_537, '/Colors': 32, '/BitsPerComponent': 16 })).toBe('packed');
    // Rounded up: 8 × 4,194,304 + 1 bits is one byte past the bound.
    expect(row({ '/Predictor': 12, '/Columns': 8 * maxPredictorRow + 1, '/BitsPerComponent': 1 })).toBe('packed');
    expect(row({ '/Predictor': 12, '/Columns': 8 * maxPredictorRow, '/BitsPerComponent': 1 })).toBeUndefined();
    // No predictor, or predictor 1: no row.
    expect(row({ '/Columns': 1e12 })).toBeUndefined();
    expect(row({ '/Predictor': 1, '/Columns': 1e12 })).toBeUndefined();
    // Under LZW and short names too; not under a step that takes no predictor.
    expect(row({ '/Predictor': 2, '/Columns': 1e9 }, '/LZW')).toBe('packed');
    expect(row({ '/Predictor': 2, '/Columns': 1e9 }, ['/Fl'])).toBe('packed');
    expect(row({ '/Predictor': 2, '/Columns': 1e9 }, '/RunLengthDecode')).toBeUndefined();
    expect(row({ '/Predictor': 2, '/Columns': 1e9 }, '/DCTDecode')).toBeUndefined();
  });

  test('predictor values that are not whole numbers of at least 1', () => {
    for (const bad of [12.5, 0, -1, '/Twelve', null, [12]]) {
      expect(row({ '/Predictor': bad })).toBe('packed');
      expect(row({ '/Predictor': 12, '/Columns': bad })).toBe('packed');
      expect(row({ '/Predictor': 12, '/Colors': bad })).toBe('packed');
      expect(row({ '/Predictor': 12, '/BitsPerComponent': bad })).toBe('packed');
    }
  });

  test('every parameters dictionary counts, wherever it sits; /DP is not read', () => {
    const huge = { '/Predictor': 12, '/Columns': 5e8 };
    expect(row([huge] as unknown as Dict)).toBe('packed');
    expect(row([null, huge] as unknown as Dict, ['/ASCIIHexDecode', '/FlateDecode'])).toBe('packed');
    expect(row([huge, null] as unknown as Dict, ['/ASCIIHexDecode', '/FlateDecode'])).toBe('packed');
    expect(row(huge, ['/FlateDecode'])).toBe('packed');
    expect(judge([{ '/Filter': '/FlateDecode', '/DP': huge }])).toBeUndefined();
    expect(row(7 as unknown as Dict)).toBeUndefined();
  });

  test('indirect values are followed', () => {
    expect(judge([{ '/Filter': '2 0 R' }], { 2: ['/FlateDecode', '3 0 R'], 3: '/Fl' })).toBe('packed');
    expect(judge([{ '/Filter': '2 0 R', '/DecodeParms': '3 0 R' }], { 2: '/FlateDecode', 3: ['4 0 R'], 4: { '/Predictor': '5 0 R', '/Columns': '6 0 R' }, 5: 12, 6: 5e8 })).toBe('packed');
    // A missing object, a loop or a stream counts as null.
    expect(judge([{ '/Filter': '9 0 R' }])).toBeUndefined();
    expect(judge([{ '/Filter': ['/FlateDecode', '9 0 R'] }])).toBeUndefined();
    expect(judge([{ '/Filter': '2 0 R' }], { 2: '3 0 R', 3: '2 0 R' })).toBeUndefined();
    // A reference to a stream (here the stream itself) is not a value.
    expect(judge([{ '/Filter': ['/FlateDecode', '1 0 R'] }])).toBeUndefined();
  });

  test('a reference chain past the depth turns the file away', () => {
    const chain = (length: number, end: unknown) => {
      const values: Record<number, unknown> = {};
      for (let index = 0; index < length; index += 1) values[100 + index] = index === length - 1 ? end : `${101 + index} 0 R`;
      return values;
    };
    // `referenceDepth` references reach the value; one more does not.
    expect(judge([{ '/Filter': '100 0 R' }], chain(referenceDepth, '/FlateDecode'))).toBeUndefined();
    expect(judge([{ '/Filter': '100 0 R' }], chain(referenceDepth + 1, '/FlateDecode'))).toBe('packed');
  });

  test('a listing that is not one is an error with a fixed sentence', () => {
    expect(() => filterProblem(undefined as never)).toThrow('The filter check was given something other than a listing.');
  });
});

describe('bounded on hostile listings', () => {
  /** Time `make(n)`'s check at full size and at a quarter, shortest of two rounds each. */
  async function linear(make: (n: number) => Parameters<typeof filterProblem>[0], n: number) {
    const large = make(n);
    const small = make(n / 4);
    const big = await shortest(async () => filterProblem(large));
    const quarter = await shortest(async () => filterProblem(small));
    expect(big).toBeLessThan(10_000);
    // Linear work takes about four times as long; quadratic about sixteen.
    expect(big).toBeLessThanOrEqual(8 * quarter + 50);
  }

  test('many streams sharing one long filter array through many references', async () => {
    await linear((n) => {
      const names = Array.from({ length: n }, () => '/ASCIIHexDecode');
      const streams = Array.from({ length: n / 10 }, (_, index) => ({ '/Filter': `${2_000_000 + index} 0 R` }));
      const values: Record<number, unknown> = { 1_999_999: names };
      for (let index = 0; index < n / 10; index += 1) values[2_000_000 + index] = '1999999 0 R';
      return listingOf(streams, values);
    }, 400_000);
  }, 60_000);

  test('many streams each behind a reference chain of the full depth', async () => {
    await linear((n) => {
      const values: Record<number, unknown> = {};
      const streams: Dict[] = [];
      for (let index = 0; index < n; index += 1) {
        const base = 1_000_000 + index * referenceDepth;
        for (let step = 0; step < referenceDepth; step += 1) values[base + step] = step === referenceDepth - 1 ? '/FlateDecode' : `${base + step + 1} 0 R`;
        streams.push({ '/Filter': `${base} 0 R` });
      }
      return listingOf(streams, values);
    }, 20_000);
  }, 60_000);

  test('many streams sharing one long parameters array', async () => {
    await linear((n) => {
      const parms = Array.from({ length: n }, () => ({ '/Predictor': 12, '/Columns': 10 }));
      const streams = Array.from({ length: n / 10 }, (_, index) => ({ '/Filter': '/FlateDecode', '/DecodeParms': `${2_000_000 + index} 0 R` }));
      const values: Record<number, unknown> = { 1_999_999: parms };
      for (let index = 0; index < n / 10; index += 1) values[2_000_000 + index] = '1999999 0 R';
      return listingOf(streams, values);
    }, 400_000);
  }, 60_000);
});

describe('ordinary shapes pass', () => {
  test('a picture with an ordinary PNG predictor reads as ready', async () => {
    const rows = Buffer.alloc(3 * (1 + 100 * 3));
    const bytes = streamFile('/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /Columns 100 >>', new Uint8Array(deflateSync(rows)));
    expect((await readPdf(bytes, undefined, recordingTools().tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
  });
});

// Task 3.1: no file in tests/fixtures/ meets the check, read with and without its password. The check only ever turns
// a reading into `packed`, so a fixture that is never `packed` reads with the same outcome and page count as before.
describe('every fixture', { timeout: 300_000 }, () => {
  const fixtureDir = join(__dirname, '../fixtures');
  const names = readdirSync(fixtureDir).filter((name) => name.endsWith('.pdf')).sort();
  const passwords = new Set(['password.pdf', 'compress-password.pdf']);

  test('reads as it did before: no fixture is turned away by the filter check', async () => {
    expect(names.length).toBeGreaterThan(30);
    const packedOnes: string[] = [];
    for (const name of names) {
      const bytes = new Uint8Array(readFileSync(join(fixtureDir, name)));
      for (const password of passwords.has(name) ? [undefined, 'open-sesame'] : [undefined]) {
        const read = await readPdf(bytes, password, recordingTools().tools);
        if (read.tree === 'packed') packedOnes.push(`${name}${password === undefined ? '' : ' (with its password)'}`);
      }
    }
    expect(packedOnes).toEqual([]);
  });
});
