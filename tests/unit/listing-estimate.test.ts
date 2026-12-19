// The early listing estimate (src/engines/listing-estimate.ts, fix-listing-estimate): before every PDF tool's reading
// asks qpdf for every dictionary as JSON, our own code reads the file's object streams and gives `'over'` when the
// listing must pass its cap. Its answer must never be more than qpdf's real listing (checked against qpdf itself over
// every fixture and seeded random files), anything it cannot read with certainty gives no answer, and it is bounded on
// hostile files.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { Inflate } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decodeContent } from '../../src/engines/decode';
import { readPdf } from '../../src/engines/inspect';
import { deflateRatio, estimateListing, estimateWork, listingBound, maxDictKeys, maxNumber, streamCharge, undoPredictor } from '../../src/engines/listing-estimate';
import type { Qpdf } from '../../src/engines/qpdf';
import { listBounded, maxDictionaryJson } from '../../src/engines/qpdf-dicts';
import type { EngineTools, InflateStart } from '../../src/engines/types';
import {
  buildPdf,
  bytesOf,
  cleanCount,
  filledStream,
  inflateStreamKey,
  listingLength,
  makeQpdf,
  manyStreams,
  nodeInflate,
  randomFile,
  seeded,
  showNpages,
  textOf,
  type Build,
  type Section,
} from './listing-estimate-helpers';

const fixtureDir = join(__dirname, '../fixtures');
const fixture = (name: string) => new Uint8Array(readFileSync(join(fixtureDir, name)));
const withPassword = new Set(['password.pdf', 'compress-password.pdf']);
const pdfFixtures = readdirSync(fixtureDir).filter((name) => name.endsWith('.pdf') && !withPassword.has(name)).sort();

/** Whether the estimate gave no answer: `undefined`, or a failure `listBounded` turns into no answer. */
async function noAnswer(file: Uint8Array, limit: number, start: InflateStart = nodeInflate): Promise<boolean> {
  try {
    return (await estimateListing(file, limit, start)) === undefined;
  } catch {
    return true;
  }
}

/** Unhandled rejections seen while a test runs. */
let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => void unhandled.push(reason);
beforeEach(() => {
  unhandled = [];
  process.on('unhandledRejection', onUnhandled);
});
afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

// A small limit keeps qpdf's real listings of the test files quick; the rules do not depend on its size.
const limit = 50_000;
const big = `(${'x'.repeat(60_000)})`;
/** A file that the estimate turns away at `limit`: one object in an object stream holding a 60,000-byte string. */
const goodSections = (): Section[] => [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `<< /S ${big} /K 3 0 R >>` }] }] }];
const good = (build: Partial<Build> = {}) => buildPdf({ sections: goodSections(), ...build });

describe('the bound is never more than qpdf\'s real listing', () => {
  it('on every fixture with no password (the full sum, early stops off), and records what each gave', async () => {
    const rows: string[] = [];
    for (const name of pdfFixtures) {
      const file = fixture(name);
      const bound = await listingBound(file, nodeInflate).catch(() => 'threw' as const);
      const qpdfCount = await showNpages(file);
      const real = await listingLength(file);
      rows.push(`${name}: ${bound === undefined ? 'no answer' : bound} / listing ${real.length}${cleanCount(qpdfCount.printed) ? '' : ' (count not clean)'}`);
      if (typeof bound === 'number') expect(bound, name).toBeLessThanOrEqual(real.length);
    }
    console.log(rows.join('\n'));
    // The crafted file's strings alone pass the cap.
    expect(await listingBound(fixture('compress-json-bomb.pdf'), nodeInflate)).toBeGreaterThan(maxDictionaryJson);
  }, 120_000);

  it('on 300 seeded random files of object streams, updates, free and left-out objects, and on byte changes to them', async () => {
    const qpdf = await makeQpdf();
    let answered = 0;
    let changedAnswered = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const file = randomFile(seed);
      const real = await listingLength(file, undefined, qpdf);
      expect(real.code, `seed ${seed}: ${real.printed}`).toBe(0);
      const bound = await listingBound(file, nodeInflate);
      if (bound !== undefined) {
        answered++;
        expect(bound, `seed ${seed}`).toBeLessThanOrEqual(real.length);
      }
      // A copy with a few bytes changed: compared only where qpdf counts its pages cleanly and lists it with no warning
      // (a file qpdf finds damaged part-way is the owner's accepted case).
      const random = seeded(seed * 7919);
      const changed = file.slice();
      for (let n = 1 + random.int(4); n > 0; n--) changed[random.int(changed.length)] = random.int(256);
      const changedBound = await listingBound(changed, nodeInflate).catch(() => undefined);
      if (changedBound === undefined) continue;
      if (!cleanCount((await showNpages(changed, qpdf)).printed)) continue;
      const changedReal = await listingLength(changed, undefined, qpdf);
      if (changedReal.code !== 0) continue;
      changedAnswered++;
      expect(changedBound, `seed ${seed}, changed`).toBeLessThanOrEqual(changedReal.length);
    }
    console.log(`random files answered: ${answered} of 300; changed copies compared: ${changedAnswered}`);
    expect(answered).toBeGreaterThan(250);
  }, 300_000);

  it('gives the over answer only when qpdf\'s listing passes the limit: strings of exactly the limit, and one byte more', async () => {
    const exact = buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `(${'y'.repeat(limit)})` }] }] }] });
    const over = buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `(${'y'.repeat(limit + 1)})` }] }] }] });
    expect(await estimateListing(exact, limit, nodeInflate)).toBeUndefined();
    expect(await estimateListing(over, limit, nodeInflate)).toBe('over');
    expect((await listingLength(over)).length).toBeGreaterThan(limit);
  });

  it('counts each string kind by its rule, never more than qpdf writes for it', async () => {
    // Each string alone in an array, so the bound is that string's count; qpdf's value for it is its listed length.
    const cases: [string, number][] = [
      ['(plain)', 5],
      ['(a\\nb\\(c\\)d\\\\e)', 9],
      ['(\\101\\7\\1234)', 4],
      ['(a\\\nb\\\r\nc\\\rd)', 4],
      ['(a\r\nb\rc\nd)', 7],
      ['(\\q\\z)', 2],
      ['(n(e)st)', 6],
      ['<41 42 4>', 3],
      ['<FEFF00410042>', 2],
      ['<FFFE41004200>', 2],
      [`<FEFF${'D83D'.repeat(50)}>`, 0],
      ['<FEFFD83DDE00D83D0041DC00>', 2],
      ['<FEFF004100>', 1],
      ['<EFBBBF41C3A9>', 0],
      ['<EFBB41>', 3],
      ['(\\376\\377\\000A)', 1],
      ['<FE>', 1],
    ];
    for (const [text, count] of cases) {
      const file = buildPdf({ sections: [{ xref: 'stream-raw', streams: [{ num: 20, objects: [{ num: 5, text: `[${text}]` }] }] }] });
      const bound = await listingBound(file, nodeInflate);
      expect(bound, text).toBe(count);
      const listed = (await listingLength(file)).text.replace(/\s+/g, ' ');
      const value = /"obj:5 0 R": \{ "value": \[ "([^"]*)" \] \}/.exec(listed)?.[1];
      expect(value, `${text} listed as ${listed.slice(0, 200)}`).toBeDefined();
      // The listed string without its two-character prefix is at least as many bytes as counted.
      expect(Buffer.byteLength(value!.slice(2), 'utf8'), text).toBeGreaterThanOrEqual(count);
    }
  });

  it('counts nothing for names, numbers, keys and other values, and nothing for objects qpdf does not list', async () => {
    const plain = buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: '<< /A /LongName /B 123456789 /C [1 2 3 0 R true false null] /D << /E 1.5 >> >>' }] }] }] });
    expect(await listingBound(plain, nodeInflate)).toBe(0);
    // Replaced by a later update, never named by an entry, freed, and placed at another index.
    const shadowed = buildPdf({
      sections: [
        { xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }, { num: 6, text: big }, { num: 7, text: big }] }], omit: [6] },
        { xref: 'stream-flate', plain: [{ num: 5, text: '(small)' }], free: [7] },
      ],
    });
    // Nothing left named in a stream: no answer, which counts nothing.
    expect((await listingBound(shadowed, nodeInflate)) ?? 0).toBe(0);
    const elsewhere = buildPdf({
      sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }] }, { num: 21, objects: [{ num: 6, text: '(x)' }] }], entries: [{ num: 5, type: 2, a: 21, b: 0 }] }],
    });
    expect(await listingBound(elsewhere, nodeInflate)).toBe(1);
    // An entry naming this stream at another index than its header gives: no answer.
    const otherIndex = buildPdf({
      sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }, { num: 6, text: '(x)' }] }], entries: [{ num: 5, type: 2, a: 20, b: 1 }] }],
    });
    expect(await noAnswer(otherIndex, limit)).toBe(true);
    // Spec "Objects the cross-reference does not place there": qpdf lists none of these big strings.
    for (const file of [shadowed, elsewhere]) expect((await listingLength(file)).length).toBeLessThan(2 * big.length);
  });
});

describe('doubt gives no answer, and the listing runs', () => {
  it('the base file gives the over answer, so each rule below is what stops it', async () => {
    expect(await estimateListing(good(), limit, nodeInflate)).toBe('over');
    expect(await estimateListing(good({ rowFilters: seeded(3) }), limit, nodeInflate)).toBe('over');
    for (const xref of ['stream-raw', 'stream-flate', 'stream-png'] as const) {
      expect(await estimateListing(buildPdf({ sections: [{ ...goodSections()[0]!, xref }] }), limit, nodeInflate), xref).toBe('over');
    }
    // Spec "Two startxref in the tail": the last is used, as qpdf uses it, and the file reads normally.
    expect(await estimateListing(good({ decoyStartxref: 9 }), limit, nodeInflate)).toBe('over');
    expect(cleanCount((await showNpages(good({ decoyStartxref: 9 }))).printed)).toBe(true);
    // An update in a classic table after the xref stream is read too.
    expect(await estimateListing(buildPdf({ sections: [...goodSections(), { xref: 'table', plain: [{ num: 8, text: '(t)' }] }] }), limit, nodeInflate)).toBe('over');
  });

  const one = (patch: Partial<Section>, streamPatch: Record<string, unknown> = {}, build: Partial<Build> = {}) => {
    const section = goodSections()[0]!;
    return buildPdf({ sections: [{ ...section, ...patch, streams: [{ ...section.streams![0]!, ...streamPatch }] }], ...build });
  };
  /** The good file with a classic-table update whose entry for object 8 gives 2^32 plus its real offset. */
  const wrappedOffset = () => {
    const update = (entries: Section['entries']) => buildPdf({ sections: [...goodSections(), { xref: 'table', plain: [{ num: 8, text: '(t)' }], ...(entries ? { entries } : {}) }] });
    const real = textOf(update(undefined)).lastIndexOf('8 0 obj');
    const file = update([{ num: 8, type: 1, a: real + 2 ** 32, b: 0 }]);
    expect(textOf(file).lastIndexOf('8 0 obj')).toBe(real);
    return file;
  };
  const cases: [string, () => Uint8Array][] = [
    // Decision 2: the file and its cross-reference.
    ['a file not starting with %PDF-', () => good({ head: ' %PDF-1.7\n' })],
    ['a startxref whose offset is past the end', () => good({ tail: 'startxref\n999999999\n%%EOF\n' })],
    ['something after the last %%EOF', () => good({ tail: 'junk' })],
    ['the last startxref pointing to no section', () => good({ tail: 'startxref\n9\n%%EOF\n' })],
    ['a hybrid file (/XRefStm)', () => one({ trailer: '/XRefStm 9' })],
    ['an encrypted file (/Encrypt)', () => one({ trailer: '/Encrypt 4 0 R' })],
    ['an entry of type 3', () => one({ entries: [{ num: 9, type: 3 as 0, a: 0, b: 0 }] })],
    ['a type 2 entry for object 0', () => one({ entries: [{ num: 0, type: 2, a: 20, b: 0 }] })],
    ['a repeated key in the cross-reference dictionary', () => one({ trailer: '/Size 99' })],
    ['/W starting with 0', () => textChange(good(), '/W [1 4 4]', '/W [0 4 4]')],
    ['/W wider than 8', () => textChange(good(), '/W [1 4 4]', '/W [1 9 4]')],
    ['an xref stream with an unknown filter', () => textChange(one({ xref: 'stream-raw' }), '/Type /XRef', '/Type /XRef /Filter /LZWDecode')],
    ['an xref stream whose predictor columns differ', () => textChange(one({ xref: 'stream-png' }), '/Columns 9', '/Columns 8')],
    ['a damaged xref stream', () => damageStream(one({ xref: 'stream-flate' }), '/Type /XRef')],
    ['a /Prev loop', () => loopPrev()],
    ['more than 64 sections', () => buildPdf({ sections: [...goodSections(), ...Array.from({ length: 64 }, (_, at): Section => ({ xref: 'stream-raw', plain: [{ num: 30 + at, text: '1' }] }))] })],
    ['an object number at or past its section\'s /Size', () => textChange(good(), '/Size 22', '/Size 21')],
    ['a repeated object number in one section (overlapping subsections)', () => one({ duplicate: [3] })],
    ['a repeated object number in a classic table', () => buildPdf({ sections: [...goodSections(), { xref: 'table', plain: [{ num: 8, text: '1' }], duplicate: [8] }] })],
    ['a type 2 entry past the newest /Size', () => sizeBelowOlder()],
    // Decision 4: the object stream.
    ['an object stream with no filter', () => one({}, { filter: '' })],
    ['an object stream with a filter array', () => one({}, { filter: '/Filter [/FlateDecode]' })],
    ['an object stream with decode parameters', () => one({}, { dict: '/DecodeParms << /Predictor 12 /Columns 4 >>' })],
    ['an object stream with /F', () => one({}, { dict: '/F (outside.bin)' })],
    ['an object stream whose length is not a direct whole number', () => one({}, { length: '99 0 R' })],
    ['an object stream not followed by endstream', () => textChange(good(), '\nendstream', '\nxndstream')],
    ['an object stream that does not unpack cleanly', () => damageStream(good(), '/Type /ObjStm')],
    ['an object stream of generation 1', () => one({}, { gen: 1 })],
    ['a header that does not read', () => one({}, { header: '5 x ' })],
    ['a header with too few pairs', () => one({}, { header: '5 ' })],
    ['a header number touching /First followed by a regular byte', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `0${big}` }], header: '5 1' }] }] })],
    ['a header with a repeated object number', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }, { num: 6, text: big }], header: `5 0 5 ${big.length + 1} ` }] }] })],
    ['header offsets out of order', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }, { num: 6, text: big }], header: `5 ${big.length + 1} 6 0 ` }] }] })],
    ['objects that overlap', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }, { num: 6, text: '(x)' }], header: `5 0 6 10 ` }] }] })],
    ['a repeated dictionary key', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `<< /S ${big} /S (x) >>` }] }] }] })],
    ['a repeated key written with an escape', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `<< /AB ${big} /A#42 (x) >>` }] }] }] })],
    ['a key with a stray #', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `<< /A#4 ${big} >>` }] }] }] })],
    ['a dictionary key that is not a name', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `<< (k) ${big} >>` }] }] }] })],
    ['nesting past 64', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `${'['.repeat(65)}${big}${']'.repeat(65)}` }] }] }] })],
    ['an unknown keyword in a value', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `[ ${big} foo ]` }] }] }] })],
    ['a bare R', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `[ ${big} R ]` }] }] }] })],
    ['a comment in a value', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `[ ${big} %c\n ]` }] }] }] })],
    ['a hex string with a byte that is not a hex digit', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `[ ${big} <4G> ]` }] }] }] })],
    ['an octal escape past 255 among a string\'s first bytes', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `(\\777${big.slice(1)}` }] }] }] })],
    ['a string that runs to the end of the stream', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big.slice(0, -1) }] }] }] })],
    // Header numbers past 32 bits were once kept cut to 32 bits, so a header naming 2^32 + 5 read as object 5, and an
    // offset of 2^32 as 0, where qpdf finds neither.
    ['a header object number past 32 bits', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }], header: '4294967301 0 ' }] }] })],
    ['a header offset past 32 bits', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: big }], header: '5 4294967296 ' }] }] })],
    ['an object number past 8,388,608', () => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: maxNumber + 1, text: big }] }] }] })],
    // A classic table's offset of ten digits was once kept cut to 32 bits, so 2^32 plus an object's real offset read as
    // that offset, where qpdf finds nothing (exit 2, "expected n n obj").
    ['a classic table offset past 32 bits', () => wrappedOffset()],
    ['a classic table generation past 65,535', () => buildPdf({ sections: [...goodSections(), { xref: 'table', plain: [{ num: 8, text: '(t)' }], entries: [{ num: 9, type: 0, a: 0, b: 70_000 }] }] })],
  ];
  for (const [name, make] of cases) {
    it(name, async () => {
      expect(await noAnswer(make(), limit)).toBe(true);
      await settled();
      expect(unhandled).toEqual([]);
    });
  }

  it('no decompressor, one that throws when started, a write that rejects or a read that fails: no answer, the listing runs, nothing unhandled', async () => {
    const file = good();
    const failing: InflateStart[] = [
      () => {
        throw new ReferenceError('DecompressionStream is not defined');
      },
      () => ({
        readable: new ReadableStream<Uint8Array>(),
        writable: new WritableStream<Uint8Array>({
          write() {
            throw new Error('refused');
          },
        }),
      }),
      () => {
        const pair = new TransformStream<Uint8Array, Uint8Array>({
          transform(_chunk, controller) {
            controller.error(new Error('broken'));
          },
        });
        return pair;
      },
    ];
    for (const start of failing) {
      expect(await noAnswer(file, limit, start)).toBe(true);
      const { qpdf, listed } = await recordingQpdf(file);
      expect(await listBounded(qpdf, [], limit, { file, start })).toBe('over');
      expect(listed()).toBe(true);
    }
    // Tools with no `inflateStream`: readPdf makes no estimate, and the listing runs.
    const { qpdf, listed } = await recordingQpdf(file);
    await readPdf(file, undefined, { qpdf: async () => qpdf });
    expect(listed()).toBe(true);
    await settled();
    expect(unhandled).toEqual([]);
  });

  it('running out of memory inside the estimate is thrown on by listBounded, never turned into a listing that failed', async () => {
    const file = good();
    const start: InflateStart = () => {
      throw new RangeError('Array buffer allocation failed');
    };
    const { qpdf } = await recordingQpdf(file);
    await expect(listBounded(qpdf, [], limit, { file, start })).rejects.toThrow('allocation failed');
  });

  it('a password, or a count that printed a warning, makes no estimate', async () => {
    const file = good();
    let started = 0;
    const counting: InflateStart = () => {
      started++;
      return nodeInflate();
    };
    const { qpdf, listed } = await recordingQpdf(file);
    expect(await listBounded(qpdf, ['--password=x'], limit, { file, start: counting })).toBe('over');
    expect(listed()).toBe(true);
    expect(started).toBe(0);
    // readPdf on a file whose count printed a warning (warning.pdf) passes no estimate.
    const warned = fixture('warning.pdf');
    expect(cleanCount((await showNpages(warned)).printed)).toBe(false);
    await readPdf(warned, undefined, { qpdf: makeQpdf, inflateStream: async () => ({ start: counting }) });
    expect(started).toBe(0);
  });
});

describe('bounds on hostile files', () => {
  it('data that unpacks past the work budget but holds nothing counted stops with no answer, its memory recorded', async () => {
    const stream = await filledStream(20, 1, '5 0 ', '(s) ', ' ', estimateWork + 32 * 1024 * 1024);
    const file = buildPdf({ sections: [{ xref: 'stream-flate', streams: [stream], entries: [{ num: 5, type: 2, a: 20, b: 0 }] }] });
    let peak = 0;
    const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().arrayBuffers + process.memoryUsage().heapUsed)), 5);
    const before = process.memoryUsage().arrayBuffers + process.memoryUsage().heapUsed;
    const started = performance.now();
    expect(await estimateListing(file, maxDictionaryJson, nodeInflate)).toBeUndefined();
    clearInterval(timer);
    console.log(`256 MiB of spaces: ${Math.round(performance.now() - started)} ms, file ${file.length} B, peak over the start ${((peak - before) / 1048576).toFixed(1)} MiB`);
    await settled();
    expect(unhandled).toEqual([]);
  }, 60_000);

  it('a stream of a million objects and a deeply nested value take time in line with their bytes', async () => {
    // Judged against the estimate itself on the same shape at a quarter of the size, timed back to back in the same run
    // (CLAUDE.md entries 53 and 54): four times the bytes must take at most 1.5 times four times as long, plus 200 ms.
    // Plain unpacking was the reference at first, but it does not read the cross-reference entries or parse the
    // objects, so the estimate sits at 1.6 to 2.4 times it by its nature and passed the bound under CI's load.
    /** A million objects of a short string each (or `count`), in one object stream, each placed by an xref entry. */
    const objects = (count: number) => {
      let header = '';
      let body = '';
      for (let n = 0; n < count; n++) {
        header += `${n + 100} ${body.length} `;
        body += '(ab) ';
      }
      const entries = Array.from({ length: count }, (_, n) => ({ num: n + 100, type: 2 as const, a: 20, b: n }));
      return buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [], n: count, first: header.length, packed: deflateBytes(header + body) }], entries }] });
    };
    /** One object nesting 64 levels, `units` times over. */
    const nested = (units: number) => {
      const unit = `${'['.repeat(63)}(nested)${']'.repeat(63)}`;
      return buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: `[${unit.repeat(units)}]` }] }] }] });
    };
    for (const [name, small, large] of [
      ['a million objects', objects(250_000), objects(1_000_000)],
      ['deep nesting', nested(10_000), nested(40_000)],
    ] as const) {
      const times: { small: number; large: number }[] = [];
      for (let round = 0; round < 3; round++) {
        let at = performance.now();
        expect(await listingBound(small, nodeInflate), name).toBeGreaterThan(0);
        const smallTime = performance.now() - at;
        at = performance.now();
        expect(await listingBound(large, nodeInflate), name).toBeGreaterThan(0);
        times.push({ small: smallTime, large: performance.now() - at });
      }
      const smallTime = Math.min(...times.map((t) => t.small));
      const largeTime = Math.min(...times.map((t) => t.large));
      console.log(`${name}: ${Math.round(largeTime)} ms, a quarter of it ${Math.round(smallTime)} ms`);
      expect(largeTime, name).toBeLessThanOrEqual(1.5 * 4 * smallTime + 200);
      expect(Math.max(...times.map((t) => t.large))).toBeLessThan(10_000);
    }
  }, 120_000);

  it('object numbers chosen to land together in a hash table take time in line with ordinary numbers', async () => {
    // 64,512 free entries, every number at most maxNumber: on a table of 131,072 slots addressed by the low bits of the
    // number times 0x9e3779b1 (the first build), these all land in 1,024 slots next to one another, one cluster that
    // each lookup walks (seconds); read in order of number they cost what as many ordinary numbers cost.
    const multiplier = 0x9e3779b1n;
    let inverse = 1n;
    for (let i = 0; i < 6; i++) inverse = (inverse * (2n - multiplier * inverse)) & 0xffffffffn;
    const crafted: { num: number; type: 0; a: number; b: number }[] = [];
    for (let k = 1; k <= 63; k++) for (let t = 0; t < 1024; t++) crafted.push({ num: (k << 17) + Number((inverse * BigInt(t + 5000)) & 0x1ffffn), type: 0, a: 0, b: 1 });
    expect(Math.max(...crafted.map((entry) => entry.num))).toBeLessThanOrEqual(maxNumber);
    const ordinary = crafted.map((entry, at) => ({ ...entry, num: 100 + at }));
    const fileOf = (entries: typeof crafted) => buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 5, text: '(abc)' }] }], entries }] });
    const [craftedFile, ordinaryFile] = [fileOf(crafted), fileOf(ordinary)];
    const times: { crafted: number; ordinary: number }[] = [];
    for (let round = 0; round < 2; round++) {
      let at = performance.now();
      expect(await listingBound(ordinaryFile, nodeInflate)).toBe(3);
      const ordinaryTime = performance.now() - at;
      at = performance.now();
      expect(await listingBound(craftedFile, nodeInflate)).toBe(3);
      times.push({ crafted: performance.now() - at, ordinary: ordinaryTime });
    }
    const craftedTime = Math.min(...times.map((t) => t.crafted));
    const ordinaryTime = Math.min(...times.map((t) => t.ordinary));
    console.log(`clustered numbers: ${Math.round(craftedTime)} ms, ordinary numbers ${Math.round(ordinaryTime)} ms`);
    expect(craftedTime).toBeLessThanOrEqual(1.5 * ordinaryTime + 200);
    expect(Math.max(...times.map((t) => t.crafted))).toBeLessThan(10_000);
  }, 120_000);

  it('dictionaries of very many keys take time in line with their bytes, and one past the key cap gives no answer', async () => {
    // The first build looked up a dictionary's last key and value by copying every key and value it held, after each
    // value: a trailer of 80,000 keys took about 18 s. Nested dictionaries under the cap read in a pass; one dictionary
    // past maxDictKeys gives no answer. The reference is the same file with the keys' bytes in one string.
    const flat = Array.from({ length: 80_000 }, (_, i) => `/k${i} 1`).join(' ');
    const nested = Array.from({ length: 25 }, (_, d) => `/X${d} << ${Array.from({ length: maxDictKeys - 10 }, (_, i) => `/k${i} 1`).join(' ')} >>`).join(' ');
    const withTrailer = (trailer: string) => buildPdf({ sections: [{ ...goodSections()[0]!, trailer }] });
    for (const [name, text, answer] of [
      ['a trailer of 80,000 keys', flat, undefined],
      ['25 nested dictionaries of almost the key cap each', nested, 'over'],
    ] as const) {
      const file = withTrailer(text);
      const reference = withTrailer(`/Pad (${'x'.repeat(text.length - 7)})`);
      const times: { file: number; reference: number }[] = [];
      for (let round = 0; round < 2; round++) {
        let at = performance.now();
        expect(await estimateListing(reference, limit, nodeInflate)).toBe('over');
        const referenceTime = performance.now() - at;
        at = performance.now();
        expect(await estimateListing(file, limit, nodeInflate), name).toBe(answer);
        times.push({ file: performance.now() - at, reference: referenceTime });
      }
      const fileTime = Math.min(...times.map((t) => t.file));
      const referenceTime = Math.min(...times.map((t) => t.reference));
      console.log(`${name}: ${Math.round(fileTime)} ms, the same bytes in one string ${Math.round(referenceTime)} ms`);
      expect(fileTime, name).toBeLessThanOrEqual(1.5 * referenceTime + 200);
      expect(Math.max(...times.map((t) => t.file))).toBeLessThan(10_000);
    }
  }, 120_000);

  it('very many empty classic-table subsections stop at the subsection cap, with little memory', async () => {
    // Subsections of no entries ("4 0") were once each kept as an array and counted against nothing: 20 MB of them added
    // 1.3 s and about 520 MB. Past maxSubsections, across all sections, no answer.
    const head = '%PDF-1.7\nxref\n0 1\n0000000000 65535 f\r\n';
    const body = '4 0\n'.repeat(5_000_000);
    const start = head.length - 'xref\n0 1\n0000000000 65535 f\r\n'.length;
    const file = bytesOf(`${head}${body}trailer\n<< /Size 5 >>\nstartxref\n${start}\n%%EOF\n`);
    let peak = 0;
    const sample = () => process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;
    const before = sample();
    const timer = setInterval(() => (peak = Math.max(peak, sample())), 2);
    const started = performance.now();
    expect(await noAnswer(file, limit)).toBe(true);
    const took = performance.now() - started;
    clearInterval(timer);
    peak = Math.max(peak, sample());
    // The reference: one plain pass over the same bytes.
    const at = performance.now();
    let spaces = 0;
    for (let i = 0; i < file.length; i++) spaces += file[i] === 32 ? 1 : 0;
    const reference = performance.now() - at;
    console.log(`5,000,000 empty subsections: ${Math.round(took)} ms (a plain pass ${Math.round(reference)} ms, ${spaces} spaces), ${((peak - before) / 1048576).toFixed(1)} MiB over the start`);
    expect(took).toBeLessThanOrEqual(1.5 * reference + 200);
    expect(peak - before).toBeLessThan(64 * 1024 * 1024);
  }, 60_000);

  it('about 300,000 tiny object streams end with no answer at the per-stream charge', async () => {
    const file = manyStreams(300_000);
    let started = 0;
    const counting: InflateStart = () => {
      started++;
      return nodeInflate();
    };
    const at = performance.now();
    expect(await estimateListing(file, maxDictionaryJson, counting)).toBeUndefined();
    const took = performance.now() - at;
    console.log(`300,000 tiny streams: ${Math.round(took)} ms, ${started} decompressors started, file ${file.length} B`);
    expect(started).toBeLessThanOrEqual(Math.ceil(estimateWork / streamCharge) + 1);
    expect(took).toBeLessThan(10_000);
    await settled();
    expect(unhandled).toEqual([]);
  }, 60_000);

  it('a file whose packed data could not pass the limit even at deflate\'s largest ratio is never unpacked', async () => {
    let started = 0;
    const counting: InflateStart = () => {
      started++;
      return nodeInflate();
    };
    // Small files, and a larger one whose object streams are small behind an unpacked xref stream.
    expect(await estimateListing(fixture('text.pdf'), maxDictionaryJson, counting)).toBeUndefined();
    expect(await estimateListing(good(), maxDictionaryJson, counting)).toBeUndefined();
    const padded = buildPdf({ sections: [{ xref: 'stream-raw', plain: [{ num: 9, text: `(${'p'.repeat(200_000)})` }], streams: [{ num: 20, objects: [{ num: 5, text: '(s)' }] }] }] });
    expect(padded.length * deflateRatio).toBeGreaterThan(maxDictionaryJson);
    expect(await estimateListing(padded, maxDictionaryJson, counting)).toBeUndefined();
    expect(started).toBe(0);
  });

  it('every early stop leaves nothing unhandled: over, the budget, the ratio rule and a doubt', async () => {
    expect(await estimateListing(good(), limit, nodeInflate)).toBe('over');
    expect(await estimateListing(good(), 10 * limit, nodeInflate)).toBeUndefined();
    expect(await noAnswer(damageStream(good(), '/Type /ObjStm'), limit)).toBe(true);
    expect(await estimateListing(manyStreams(30_000), maxDictionaryJson, nodeInflate)).toBeUndefined();
    await settled();
    expect(unhandled).toEqual([]);
  }, 60_000);

  it('the predictor undo gives decodeContent\'s rows on every fixture\'s xref streams and on random rows', async () => {
    let compared = 0;
    for (const name of pdfFixtures) {
      const text = textOf(fixture(name));
      for (const match of text.matchAll(/\/Type\s*\/XRef[^]*?stream\r?\n/g)) {
        const dictText = match[0];
        const columns = /\/Columns (\d+)/.exec(dictText)?.[1];
        const length = /\/Length (\d+)/.exec(dictText)?.[1];
        if (!columns || !length || !/\/Predictor 1[0-5]/.test(dictText)) continue;
        const start = match.index! + match[0].length;
        const raw = bytesOf(text.slice(start, start + Number(length)));
        const decoded = decodeContent(raw, { '/Filter': '/FlateDecode', '/DecodeParms': { '/Predictor': 12, '/Columns': Number(columns) } }, () => undefined, Inflate, () => {});
        expect(decoded.kind, name).toBe('decoded');
        expect(undoPredictor(new Uint8Array(inflateSync(raw)), Number(columns)), name).toEqual((decoded as { data: Uint8Array }).data);
        compared++;
      }
    }
    const random = seeded(5);
    for (let round = 0; round < 50; round++) {
      const columns = 1 + random.int(12);
      const rows = 1 + random.int(40);
      const data = new Uint8Array(rows * (columns + 1)).map(() => random.int(256));
      for (let row = 0; row < rows; row++) data[row * (columns + 1)] = random.int(5);
      const decoded = decodeContent(deflateBytes(textOf(data)), { '/Filter': '/FlateDecode', '/DecodeParms': { '/Predictor': 15, '/Columns': columns } }, () => undefined, Inflate, () => {});
      expect(undoPredictor(data, columns)).toEqual((decoded as { data: Uint8Array }).data);
      // The same rows fed in pieces of random sizes, as the decompressor hands them on, rows split anywhere.
      const pieces = Array.from({ length: 1 + random.int(6) }, () => 1 + random.int(2 * (columns + 1)));
      expect(undoPredictor(data, columns, pieces), `pieces ${pieces.join(',')}`).toEqual((decoded as { data: Uint8Array }).data);
      compared++;
    }
    expect(compared).toBeGreaterThan(50);
  });
});

describe('the crafted listing file', () => {
  it('readPdf on compress-json-bomb.pdf gives too-many-parts with no listing asked of qpdf, timed against a reference', async () => {
    const file = fixture('compress-json-bomb.pdf');
    const times: { reading: number; reference: number }[] = [];
    for (let round = 0; round < 2; round++) {
      // The reference: the page count on a fresh qpdf and one full unpacking of the file's object streams.
      let at = performance.now();
      const counter = await makeQpdf();
      counter.write('/in.pdf', file);
      counter.call(['--show-npages', '/in.pdf']);
      for (const packed of objectStreamsOf(file)) await plainUnpack(packed);
      const reference = performance.now() - at;
      const asked: string[] = [];
      const tools: EngineTools = {
        qpdf: async () => {
          const qpdf = await makeQpdf();
          const write = qpdf.write.bind(qpdf);
          qpdf.write = (path, data) => {
            if (path === '/args') asked.push(new TextDecoder().decode(data));
            write(path, data);
          };
          const call = qpdf.call.bind(qpdf);
          qpdf.call = (args, options) => {
            asked.push(args.join(' '));
            return call(args, options);
          };
          return qpdf;
        },
        inflateStream: inflateStreamKey,
      };
      at = performance.now();
      const read = await readPdf(file, undefined, tools);
      const reading = performance.now() - at;
      expect(read.outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
      // Since bound-object-streams the opening count turns it away first (its object streams unpack past the opening
      // budget), before qpdf opens it at all: no page count and no listing (the estimate's own answer stays pinned
      // by its tests above).
      expect(read.tree).toBe('packed');
      expect(asked.join('\n')).not.toContain('--json=2');
      expect(asked.join('\n')).not.toContain('--show-npages');
      times.push({ reading, reference });
    }
    const reading = Math.min(...times.map((t) => t.reading));
    const reference = Math.min(...times.map((t) => t.reference));
    console.log(`compress-json-bomb.pdf: reading ${Math.round(reading)} ms, reference ${Math.round(reference)} ms`);
    expect(reading).toBeLessThanOrEqual(1.5 * reference + 200);
    for (const t of times) expect(t.reading).toBeLessThan(10_000);
  }, 120_000);
});

// Helpers for this file.

function textChange(file: Uint8Array, from: string, to: string): Uint8Array {
  const text = textOf(file);
  if (!text.includes(from)) throw new Error(`No "${from}" in the file.`);
  return bytesOf(text.replace(from, to));
}

/** Changes a byte inside the packed data of the stream whose dictionary holds `marker` (its checksum then fails). */
function damageStream(file: Uint8Array, marker: string): Uint8Array {
  const text = textOf(file);
  const at = text.indexOf('stream\n', text.indexOf(marker)) + 'stream\n'.length;
  const length = Number(/\/Length (\d+)/.exec(text.slice(text.lastIndexOf('obj', at), at))![1]);
  const changed = file.slice();
  changed[at + Math.max(2, length - 3)]! ^= 0x55;
  return changed;
}

/** The base file with an update whose /Prev points back to itself. */
function loopPrev(): Uint8Array {
  const file = buildPdf({ sections: [...goodSections(), { xref: 'stream-raw', plain: [{ num: 8, text: '1' }] }] });
  const text = textOf(file);
  const last = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
  return bytesOf(text.replace(/\/Prev \d+/, `/Prev ${last}`));
}

/** An object at number 50 in an object stream, then a classic-table update whose trailer's /Size is 10. */
function sizeBelowOlder(): Uint8Array {
  const file = buildPdf({ sections: [{ xref: 'stream-flate', streams: [{ num: 20, objects: [{ num: 50, text: big }] }] }, { xref: 'table', plain: [{ num: 8, text: '1' }] }] });
  const text = textOf(file);
  const at = text.lastIndexOf('/Size ');
  return bytesOf(text.slice(0, at) + text.slice(at).replace(/\/Size \d+/, '/Size 10'));
}

function deflateBytes(text: string): Uint8Array {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return new Uint8Array((require('node:zlib') as typeof import('node:zlib')).deflateSync(Buffer.from(text, 'latin1'), { level: 6 }));
}

/** Unpacks with the same decompressor, reading every piece, as a reference for the estimate's own time. */
async function plainUnpack(packed: Uint8Array): Promise<number> {
  const { readable, writable } = nodeInflate();
  const writer = writable.getWriter();
  const reader = readable.getReader();
  const writing = (async () => {
    for (let at = 0; at < packed.length; at += 4096) {
      await writer.ready;
      void writer.write(packed.subarray(at, at + 4096));
    }
    await writer.close();
  })();
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (let at = 0; at < value.length; at++) total += value[at]! === 40 ? 1 : 0;
  }
  await writing;
  return total;
}

/** The packed data of every object stream in a file, found by its dictionary. */
function objectStreamsOf(file: Uint8Array): Uint8Array[] {
  const text = textOf(file);
  const found: Uint8Array[] = [];
  for (const match of text.matchAll(/<<[^>]*\/Type \/ObjStm[^>]*>>\s*stream\n/g)) {
    const length = Number(/\/Length (\d+)/.exec(match[0])![1]);
    const start = match.index! + match[0].length;
    found.push(file.subarray(start, start + length));
  }
  return found;
}

/** A qpdf holding `file` that records whether it was asked for the listing. */
async function recordingQpdf(file: Uint8Array): Promise<{ qpdf: Qpdf; listed: () => boolean }> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  let listedNow = false;
  const write = qpdf.write.bind(qpdf);
  qpdf.write = (path, data) => {
    if (path === '/args' && new TextDecoder().decode(data).includes('--json=2')) listedNow = true;
    write(path, data);
  };
  return { qpdf, listed: () => listedNow };
}

