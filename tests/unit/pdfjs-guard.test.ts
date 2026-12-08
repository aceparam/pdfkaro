// The guard on PDF.js's worker (scripts/pdfjs-guard.mjs): every place is found its expected number of times, in
// order, in both of PDF.js's worker builds; a source that differs at any place is refused naming it; the result is a
// working module; the inserted code makes no request and makes only fixed text; and its count helpers refuse any charge
// that is not a finite number of at least 0.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { changedFileNotice, defaultBounds, guardPdfjsWorker, occurrences, pdfjsVersion, places } from '../../scripts/pdfjs-guard.mjs';
import { toolsWith } from './guarded-pdfjs';
import { linearized, pdfjsPages, qpdfPages } from './page-tree-helpers';
import * as bombs from './pdfjs-bombs';
import { tools as guardedTools } from './thumbnail-helpers';

type Place = { name: string; find: string; replace: string; count: number };
type Bounds = Record<string, number>;

const sources = {
  modern: readFileSync(require.resolve('pdfjs-dist/build/pdf.worker.mjs'), 'utf8'),
  legacy: readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8'),
};
const all: Place[] = places({ ...defaultBounds });
const scratch = mkdtempSync(join(tmpdir(), 'pdfkaro-guard-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The place names, in the order they are applied (design decision 1). */
const order = [
  'state',
  'decode growth',
  'inflater wanted',
  'inflater pieces',
  'inflater count',
  'inflater rethrow',
  'flate wanted',
  'sampled function',
  'object',
  'array',
  'dictionary',
  'dictionary key',
  'string token',
  'hex token',
  'name token',
  'picture output',
  'jpx size',
  'jbig2 headers',
  'ccitt size',
  'mesh vertex',
  'mesh end',
  'mesh read past end',
  'mesh split points',
  'form',
  'text form',
  'cmap range',
  'cmap one',
  'postscript program',
  'postscript token',
  'annotation',
  'kept objects',
  'object stream entries',
  'xref table entry',
  'xref stream entry',
  'xref rebuilt entry',
  'widget name',
  'field walk name (field)',
  'field walk name (obj)',
  'jpeg picture or not',
  'jpeg frame',
  'font kept',
  'type 3 glyph start',
  'type 3 glyph kept',
  'function kept',
  'function start',
  'kept value',
  'kept promise (fieldObjects)',
  'kept promise (_parsedAnnotations)',
  'kept promise (annotationGlobals)',
  'font start',
  'font forgotten',
  'picture not kept as failed',
  'profile refused',
  'layers refused',
  'layers asked',
  'annotations stop',
  'window',
  'page asked',
  'document',
  'drawing end',
  'annotations end',
  'linearization ignored',
];

/** The source as written to a file of its own: without its source-map comment, whose map is not beside it. */
const unmapped = (source: string) => source.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');

/** The lines a place adds: the lines of its replacement that its found text does not hold. */
function inserted(place: Place): string {
  const kept = new Set(place.find.split('\n').map((line) => line.trim()));
  return place.replace
    .split('\n')
    .filter((line) => !kept.has(line.trim()))
    .join('\n');
}

/** The guard's count helpers, run on their own with a stand-in task handler that records what is sent. */
function helpers(bounds: Bounds = { ...defaultBounds }) {
  const first = places(bounds)[0]!;
  const state = first.replace.slice(0, first.replace.length - first.find.length);
  const make = new Function('BaseStream', 'RefSet', 'Dict', `${state}\nreturn { __pk, __pkBytes, __pkPictures, __pkUnits, __pkKeep, __pkNames, __pkWindow, __pkJpeg, __pkSettled, PdfkaroLimit };`);
  const made = make(class {}, class {}, class {}) as {
    __pk: { unpacked: number; pictures: number; units: number; names: number; kept: number; over: boolean };
    __pkBytes(n: unknown): void;
    __pkPictures(n: unknown): void;
    __pkUnits(n: unknown): void;
    __pkKeep(n: unknown): void;
    __pkNames(n: unknown): boolean;
    __pkWindow(handler: unknown): void;
    __pkJpeg(frame: unknown, draw: number): void;
    __pkSettled(obj: object, prop: string, promise: Promise<unknown>): Promise<unknown>;
    PdfkaroLimit: new () => Error;
  };
  const sent: unknown[][] = [];
  made.__pkWindow({ sendWithPromise: (...args: unknown[]) => (sent.push(args), Promise.resolve()) });
  return { ...made, sent };
}

describe('the places', () => {
  it('are the 61 places of the design and the linearization place (fix-page-tree-counts), in order, with 63 matches', () => {
    expect(all.map((place) => place.name)).toEqual(order);
    expect(all.reduce((sum, place) => sum + place.count, 0)).toBe(63);
  });

  it.each(Object.entries(sources))('are each found their expected number of times, in order, in the %s build', (_build, source) => {
    let text = source;
    for (const place of all) {
      expect(occurrences(text, place.find), place.name).toBe(place.count);
      text = text.split(place.find).join(place.replace);
    }
    expect(guardPdfjsWorker(source)).toBe(text);
  });

  it.each(all.map((place) => [place.name, place] as const))('a source missing "%s", or holding it once more, is refused naming it', (name, place) => {
    const source = sources.legacy;
    const missing = source.replace(place.find, `/* gone: ${name} */`);
    expect(() => guardPdfjsWorker(missing)).toThrow(`place "${name}" found ${place.count - 1} times, expected ${place.count}`);
    // Once more, where no earlier place can see it: right before the place's first match, after the earlier places.
    const at = source.indexOf(place.find);
    const doubled = source.slice(0, at) + place.find + '\n' + source.slice(at);
    expect(() => guardPdfjsWorker(doubled)).toThrow(`place "${name}" found ${place.count + 1} times, expected ${place.count}`);
  });

  it('refuses a source of another PDF.js version, and bounds that are not usable numbers', () => {
    expect(() => guardPdfjsWorker(sources.legacy.replace(`pdfjsVersion = ${pdfjsVersion}`, 'pdfjsVersion = 6.5.439'))).toThrow('written for PDF.js 6.5.438, not 6.5.439');
    expect(() => guardPdfjsWorker(sources.legacy, <Record<string, unknown>>{ ...defaultBounds, unpacked: -1 })).toThrow('"unpacked"');
    expect(() => guardPdfjsWorker(sources.legacy, <Record<string, unknown>>{ ...defaultBounds, formUnits: Infinity })).toThrow('"formUnits"');
    expect(() => guardPdfjsWorker(sources.legacy, <Record<string, unknown>>{ ...defaultBounds, readingUnits: '1e9' })).toThrow('"readingUnits"');
    expect(() => guardPdfjsWorker(sources.legacy, <Record<string, unknown>>{ ...defaultBounds, extra: 1 })).toThrow('exactly the known keys');
    expect(() => guardPdfjsWorker(sources.legacy, <Record<string, unknown>>{ ...defaultBounds, unpacked: Infinity })).not.toThrow();
  });

  it('were written for the PDF.js version pinned in package.json', () => {
    const pinned = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).dependencies['pdfjs-dist'];
    expect(pinned).toBe(pdfjsVersion);
    expect(JSON.parse(readFileSync(require.resolve('pdfjs-dist/package.json'), 'utf8')).version).toBe(pdfjsVersion);
  });

  it('hold the bounds of the design (pictures at the owner\'s 512 MiB)', () => {
    expect(defaultBounds).toMatchObject({ unpacked: 268_435_456, pictures: 536_870_912, readingUnits: 20_000_000, nameUnits: 8_388_608, keptUnits: 32_000_000, tokenCharacters: 4_194_304, nameBytes: 4096, postScriptBytes: 65_536 });
  });
});

describe('the guarded worker', () => {
  it('imports as a module, exports WorkerMessageHandler and says it was changed', async () => {
    const file = join(scratch, 'legacy.mjs');
    const guarded = guardPdfjsWorker(sources.legacy);
    writeFileSync(file, unmapped(guarded));
    const module = await import(pathToFileURL(file).href);
    expect(typeof module.WorkerMessageHandler?.setup).toBe('function');
    expect(guarded).toContain(changedFileNotice);
    expect(guarded.startsWith(sources.legacy.slice(0, sources.legacy.indexOf('*/') + 2))).toBe(true);
  });

  it('adds no request, page access or message of its own', () => {
    const banned = /fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import\s*\(|importScripts|new\s+URL|\bconsole\b|postMessage|\bprocess\b|\bself\b|globalThis/;
    for (const place of all) expect(inserted(place), place.name).not.toMatch(banned);
    // The whole state block, comments included.
    expect(all[0]!.replace).not.toMatch(banned);
  });

  it('makes only fixed text in its errors and its signal', () => {
    for (const place of all) {
      const text = inserted(place);
      // Every error is PdfkaroLimit, whose message is fixed; every string the inserted code makes is a literal.
      for (const made of text.matchAll(/new (\w+)\(([^)]*)\)/g)) {
        if (made[1] === 'Error') throw new Error(`${place.name} makes an Error of its own`);
        if (/Error|Limit/.test(made[1]!)) expect(made[1], place.name).toBe('PdfkaroLimit');
      }
      expect(text, place.name).not.toMatch(/`[^`]*\$\{/);
    }
    const { __pkBytes, sent, PdfkaroLimit } = helpers();
    expect(() => __pkBytes(defaultBounds.unpacked + 1)).toThrow(PdfkaroLimit);
    expect(sent).toEqual([['FetchBinaryData', { kind: 'pdfkaroLimit', filename: '' }]]);
    try {
      __pkBytes(1);
    } catch (error) {
      expect((error as Error).message).toBe('PDFkaro: past a bound');
    }
  });
});

describe('the count helpers', () => {
  const bad: [string, unknown][] = [
    ['negative', -1],
    ['−10⁹', -1e9],
    ['infinite', Infinity],
    ['minus infinite', -Infinity],
    ['not a number', NaN],
    ['a string', '5'],
    ['nothing', undefined],
  ];
  it.each(bad)('refuse a charge that is %s, and every later charge in the drawing', (_name, value) => {
    for (const name of ['__pkBytes', '__pkPictures', '__pkUnits', '__pkKeep'] as const) {
      const made = helpers();
      expect(() => made[name](value), name).toThrow(made.PdfkaroLimit);
      expect(made.sent, name).toHaveLength(1);
      expect(() => made.__pkBytes(0), name).toThrow(made.PdfkaroLimit);
      expect(made.__pkNames(0), name).toBe(false);
      expect(made.sent, name).toHaveLength(1);
      made.__pkWindow(null);
      expect(() => made.__pkBytes(1)).not.toThrow();
    }
    const names = helpers();
    expect(names.__pkNames(value)).toBe(false);
    expect(names.__pk.over).toBe(true);
    expect(names.sent).toHaveLength(1);
  });

  it('count up to each bound and refuse one past it', () => {
    const made = helpers();
    made.__pkBytes(defaultBounds.unpacked);
    expect(() => made.__pkBytes(1)).toThrow(made.PdfkaroLimit);
    const pictures = helpers();
    pictures.__pkPictures(defaultBounds.pictures);
    expect(() => pictures.__pkPictures(1)).toThrow(pictures.PdfkaroLimit);
    const units = helpers();
    units.__pkUnits(defaultBounds.readingUnits);
    expect(() => units.__pkUnits(1)).toThrow(units.PdfkaroLimit);
    const kept = helpers();
    kept.__pkKeep(defaultBounds.keptUnits);
    expect(() => kept.__pkKeep(1)).toThrow(kept.PdfkaroLimit);
    const names = helpers();
    expect(names.__pkNames(defaultBounds.nameUnits)).toBe(true);
    expect(names.__pkNames(1)).toBe(false);
  });

  it.each([
    ['negative-width', 'a picture /Width of −1,000,000,000'],
    ['infinite-width', 'a picture /Width of −10⁴⁰⁰'],
    ['infinite-mask', 'a soft mask of 0 by 10⁴⁰⁰'],
    ['nan-function', 'a sampled function /Size of 1. and 400 zeros'],
  ] as const)('refuse %s, followed by a 1 GiB form, within 1 s with the signal (%s)', async (kind, shape) => {
    expect(shape).toMatch(/^a /);
    const file = await bombs.onePage(bombs.badSize(kind));
    const guardedFile = join(scratch, `signal-${kind}.mjs`);
    writeFileSync(guardedFile, unmapped(guardPdfjsWorker(sources.legacy)));
    const worker = await import(pathToFileURL(guardedFile).href);
    const before = (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker;
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    let signals = 0;
    class BinaryDataFactory {
      async fetch({ kind: asked }: { kind: string }) {
        if (asked === 'pdfkaroLimit') {
          signals++;
          return new Uint8Array(0);
        }
        throw new Error('not given');
      }
    }
    const task = pdfjs.getDocument({ data: file, verbosity: 0, useWorkerFetch: false, disableFontFace: true, BinaryDataFactory } as Parameters<typeof pdfjs.getDocument>[0]);
    try {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const started = performance.now();
      // PDF.js's display side swallows an operator-list error after the first chunk, which is why the drawing step
      // counts the signal: it has arrived by the time the drawing settles.
      await page.getOperatorList().catch(() => {});
      expect(performance.now() - started).toBeLessThan(1000);
      expect(signals).toBe(1);
    } finally {
      await task.destroy();
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = before;
    }
  }, 30000);
});

/** A JPEG frame header (SOI, SOF0, EOI) of `w` by `h` with these components' sampling factors, enough for PDF.js to make its buffers. */
function frameOnly(w: number, h: number, sampling: [number, number][]): Uint8Array {
  const sof = [8, h >> 8, h & 255, w >> 8, w & 255, sampling.length, ...sampling.flatMap(([sh, sv], i) => [i + 1, (sh << 4) | sv, 0])];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 67, 0, ...new Array<number>(64).fill(1), 0xff, 0xc0, (sof.length + 2) >> 8, (sof.length + 2) & 255, ...sof, 0xff, 0xd9]);
}

describe('the JPEG frame charge', () => {
  /** The bytes of the block buffers PDF.js's own JpegImage makes for a frame (`prepareComponents`). */
  async function blockBytes(jpeg: Uint8Array): Promise<number> {
    // @ts-expect-error: PDF.js's image decoders have no types.
    const { JpegImage } = (await import('pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs')) as { JpegImage: new () => { parse(data: Uint8Array): void } };
    const Real = globalThis.Int16Array;
    let made = 0;
    const Counting = new Proxy(Real, {
      construct(target, args) {
        const array = Reflect.construct(target, args) as Int16Array;
        // A component's 64-entry quantization table is not a block buffer; a block buffer is at least 128 entries.
        if (array.length > 64) made += array.byteLength;
        return array;
      },
    });
    globalThis.Int16Array = Counting;
    try {
      new JpegImage().parse(jpeg);
    } catch {
      // The frame has no scan: PDF.js stops after making the buffers.
    } finally {
      globalThis.Int16Array = Real;
    }
    return made;
  }

  const frames: [string, number, number, [number, number][]][] = [
    ['grey', 100, 60, [[1, 1]]],
    ['4:4:4', 333, 101, [[1, 1], [1, 1], [1, 1]]],
    ['4:2:0', 333, 101, [[2, 2], [1, 1], [1, 1]]],
    ['CMYK 4:4:4', 64, 48, [[1, 1], [1, 1], [1, 1], [1, 1]]],
    ['a sampling factor of 15', 40, 40, [[15, 15], [1, 1]]],
    ['255 components', 16, 16, Array.from({ length: 255 }, () => [1, 1] as [number, number])],
  ];
  it.each(frames)('charges exactly the block buffers PDF.js makes, %s', async (_name, w, h, sampling) => {
    const made = helpers();
    const maxH = Math.max(...sampling.map(([sh]) => sh));
    const maxV = Math.max(...sampling.map(([, sv]) => sv));
    made.__pkJpeg({ samplesPerLine: w, scanLines: h, maxH, maxV, components: sampling.map(([sh, sv]) => ({ h: sh, v: sv })) }, 0);
    // Not a picture: the block buffers, then 2 bytes a sample for the samples getData makes.
    const samples = 2 * w * h * sampling.length;
    expect(made.__pk.unpacked - samples).toBe(await blockBytes(frameOnly(w, h, sampling)));
    expect(made.__pk.pictures).toBe(0);
  });

  it('charges nothing for a frame whose sampling factors are 0, which PDF.js makes no buffer for', async () => {
    const made = helpers();
    made.__pkJpeg({ samplesPerLine: 64, scanLines: 64, maxH: 0, maxV: 0, components: [{ h: 0, v: 0 }] }, 0);
    expect(made.__pk.unpacked).toBe(0);
    expect(await blockBytes(frameOnly(64, 64, [[0, 0]]))).toBe(0);
  });

  it('charges a picture only what its frame asks past 12 bytes a drawn pixel, to the picture count', () => {
    // Three components at 4:4:4 decoded at the size drawn: about 9 bytes a pixel, under the allowance.
    const ordinary = helpers();
    ordinary.__pkJpeg({ samplesPerLine: 4000, scanLines: 3000, maxH: 1, maxV: 1, components: [{ h: 1, v: 1 }, { h: 1, v: 1 }, { h: 1, v: 1 }] }, 4000 * 3000);
    expect(ordinary.__pk.pictures).toBe(0);
    expect(ordinary.__pk.unpacked).toBe(0);
    // A frame of 32,000 by 32,000 under a 100 by 100 dictionary.
    const large = helpers();
    expect(() => large.__pkJpeg({ samplesPerLine: 32000, scanLines: 32000, maxH: 1, maxV: 1, components: [{ h: 1, v: 1 }] }, 100 * 100)).toThrow(large.PdfkaroLimit);
  });
});

describe('kept promises', () => {
  /** An object holding `promise` as PDF.js's `shadow` keeps it, and a way to settle it. */
  function kept(made: ReturnType<typeof helpers>) {
    let settle!: () => void;
    const promise = new Promise<void>((resolve) => (settle = resolve));
    const obj = {};
    Object.defineProperty(obj, 'value', { value: promise, configurable: true });
    made.__pkSettled(obj, 'value', promise);
    return { obj, promise, settle };
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('are forgotten when a refusal was made while they were worked out, even after the counts started afresh', async () => {
    const made = helpers();
    const { obj, settle } = kept(made);
    expect(() => made.__pkBytes(Infinity)).toThrow(made.PdfkaroLimit);
    // A new drawing or a page asked for starts the counts afresh before the promise settles.
    made.__pkWindow(null);
    settle();
    await flush();
    expect(Object.hasOwn(obj, 'value')).toBe(false);
  });

  it('are kept when no refusal was made while they were worked out', async () => {
    const made = helpers();
    expect(() => made.__pkBytes(Infinity)).toThrow(made.PdfkaroLimit);
    made.__pkWindow(null);
    const { obj, settle } = kept(made);
    settle();
    await flush();
    expect(Object.hasOwn(obj, 'value')).toBe(true);
  });
});

describe('linearization ignored (fix-page-tree-counts, task 3.1)', () => {
  const four = ['one', 'two', 'three', 'four'];
  it.each(['decoy-first', 'two-pages', 'decoy-catalog'] as const)('the guarded worker finds qpdf\'s four pages in a file whose linearization dictionary lies (%s)', async (variant) => {
    const file = linearized(variant);
    const qpdf = await qpdfPages(file);
    expect(qpdf).toEqual(['4 0 R', '6 0 R', '8 0 R', '10 0 R']);
    const shown = await pdfjsPages(file, guardedTools);
    expect(shown).toEqual({ count: 4, pages: qpdf!.map((ref, at) => ({ ref, word: four[at] })) });
  });

  it("PDF.js's own worker shows the decoy page, two pages, or the decoy catalog: the reason for the place", async () => {
    const own = await toolsWith(null);
    expect(await pdfjsPages(linearized('decoy-first'), own)).toMatchObject({ count: 4, pages: [{ word: 'one' }, { ref: '20 0 R', word: 'DECOY' }, { word: 'three' }, { word: 'four' }] });
    expect(await pdfjsPages(linearized('two-pages'), own)).toMatchObject({ count: 2, pages: [{ word: 'three' }, { word: 'two' }] });
    expect(await pdfjsPages(linearized('decoy-catalog'), own)).toMatchObject({ count: 2, pages: [{ word: 'DECOY' }, { ref: 'error' }] });
  });
});
