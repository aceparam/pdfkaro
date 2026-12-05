// PDF.js's work is bounded (add-thumbnail-cap): every crafted file of the change's proposal, drawn through the drawing
// step with the guarded PDF.js worker that the unit tests run (tests/unit/global-pdfjs.ts), is refused quickly, and the
// drawing step treats it as too large: a thumbnail gives no picture, a page drawn whole or read for text stops with
// `PageTooLarge` naming the page, and a measured page is not safe to measure. The crafted files are built here
// (pdfjs-bombs.ts) and never committed. Times are wall time in this process, PDF.js's fake worker included.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { maxImagePixels, openDocument, type OpenDocument } from '../../src/engines/thumbnail';
import * as bombs from './pdfjs-bombs';
import { box, look, tools } from './thumbnail-helpers';

const G = 2 ** 30;
const M = 2 ** 20;
const ttf = new Uint8Array(readFileSync(require.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')));

/** PDF to JPG and PNG's settings. */
const drawOptions = { scale: 150 / 72, maxPixels: maxImagePixels, format: 'png' as const };

/** How long one step may take, in milliseconds of wall time, on a machine doing nothing else. */
const stepLimit = 5000;

/**
 * Under load (CI runs other files beside this one), a step past `stepLimit` is judged against a plain reference pass
 * timed right after it in the same process: drawing an ordinary page of 16 MiB of `0 0 m` (about 8.4 million reading
 * units, under the bound), best of two. The step may take at most `referenceFactor` reference passes: unloaded the
 * reference takes about 0.6 to 0.7 s, so the factor matches `stepLimit`, while work that grows past the bounds (as the
 * 400,000 annotations did before PDF.js stopped making them) fails either way. Unloaded, the slowest shapes take about
 * 3 s (one small form drawn 1,000,000 times) and 2.6 s (64 MiB of `0 0 m`): PDF.js's own parsing up to the bound.
 */
const referenceFactor = 7;
let referenceFile: Promise<Uint8Array> | undefined;

/** The best of two plain reference passes, in milliseconds, timed now. */
async function referencePass(): Promise<number> {
  const file = await (referenceFile ??= bombs.onePage(bombs.shortInstructions(16 * M)));
  let best = Infinity;
  for (let i = 0; i < 2; i++) {
    const doc = await openDocument(file.slice(), undefined, tools);
    const started = performance.now();
    try {
      await doc.render(1, box);
    } finally {
      best = Math.min(best, performance.now() - started);
      await doc.close();
    }
  }
  return best;
}

/** Fails when `elapsed` is past `stepLimit` and also past `referenceFactor` reference passes timed now. */
async function inTime(elapsed: number): Promise<void> {
  if (elapsed < stepLimit) return;
  const reference = await referencePass();
  expect(elapsed, `past ${stepLimit} ms, judged against a reference pass of ${Math.round(reference)} ms`).toBeLessThan(referenceFactor * reference);
}

/** What reading a page's text does with a shape: stops the same way, or reads as today (`pieces` pieces of text). */
type TextOutcome = 'refused' | { pieces: number };

/**
 * One-page shapes: how the page is refused (`page`: its drawing; `open`: opening the file, so `PageTooLarge` carries no
 * page), and what reading its text does. A page dictionary past the bounds is refused at opening: PDF.js reads the
 * first page's dictionary while it opens a file (`checkFirstPage`).
 */
const onePageShapes: [string, () => Promise<Uint8Array>, 'page' | 'open', TextOutcome][] = [
  // Round 1
  ['a page drawing that unpacks to 1 GiB', () => bombs.onePage(bombs.pageDrawing(G)), 'page', 'refused'],
  ["a form field's drawing that unpacks to 1 GiB", () => bombs.onePage(bombs.widgetDrawing(G)), 'page', { pieces: 0 }],
  ['200 widgets under one parent with a 1 MiB /T', () => bombs.onePage(bombs.sharedNames(200, M)), 'page', { pieces: 0 }],
  ['800 widgets under one parent with a 1 MiB /T', () => bombs.onePage(bombs.sharedNames(800, M)), 'page', { pieces: 0 }],
  ['a sampled function declaring 12,000 by 12,000 samples', () => bombs.onePage(bombs.sampledFunction(12000)), 'page', { pieces: 0 }],
  ['one small form drawn 1,000,000 times', () => bombs.onePage(bombs.formDrawnMany(1_000_000)), 'page', { pieces: 0 }],
  ['64 MiB of 0 0 m', () => bombs.onePage(bombs.shortInstructions(64 * M)), 'page', 'refused'],
  ['30 different 1-bit 4000 by 4000 grey pictures', () => bombs.onePage(bombs.greyPictures(30)), 'page', { pieces: 0 }],
  ['100 different 4000 by 4000 picture masks', () => bombs.onePage(bombs.pictureMasks(100)), 'page', { pieces: 0 }],
  ['a patch mesh of 16,000 patches', () => bombs.onePage(bombs.patchMesh(16000)), 'page', { pieces: 0 }],
  ['an operand of nested arrays holding 12 million empty dictionaries', () => bombs.onePage(bombs.nestedDictionaries(12_000_000)), 'page', 'refused'],
  ['a 100 MiB string shown with Tj', () => bombs.onePage(bombs.longString(100 * M)), 'page', 'refused'],
  ['a 64 MiB hex string shown with Tj', () => bombs.onePage(bombs.longHexString(64 * M)), 'page', 'refused'],
  ['a 100 MiB name', () => bombs.onePage(bombs.longName(100 * M)), 'page', 'refused'],
  ['a page dictionary in a packed object stream holding 12 million empty dictionaries', () => bombs.onePage(bombs.objectStreamPage(12_000_000)), 'open', 'refused'],
  // Round 2
  ['a picture /Width of −1,000,000,000 then a 1 GiB form', () => bombs.onePage(bombs.badSize('negative-width')), 'page', 'refused'],
  ['a picture /Width of −10⁴⁰⁰ then a 1 GiB form', () => bombs.onePage(bombs.badSize('infinite-width')), 'page', 'refused'],
  ['a soft mask of 0 by 10⁴⁰⁰ then a 1 GiB form', () => bombs.onePage(bombs.badSize('infinite-mask')), 'page', 'refused'],
  ['a sampled function /Size of 1. and 400 zeros then a 1 GiB form', () => bombs.onePage(bombs.badSize('nan-function')), 'page', 'refused'],
  ['one 16.7-million-entry character map', () => bombs.onePage(bombs.characterMaps(1)), 'page', 'refused'],
  ['four 16.7-million-entry character maps', () => bombs.onePage(bombs.characterMaps(4)), 'page', 'refused'],
  ['eight 16.7-million-entry character maps', () => bombs.onePage(bombs.characterMaps(8)), 'page', 'refused'],
  ['a Type 4 function program of 16 MiB', () => bombs.onePage(bombs.postScript(16)), 'page', { pieces: 0 }],
  ['a Type 4 function program of 120 MiB', () => bombs.onePage(bombs.postScript(120)), 'page', { pieces: 0 }],
  ['250,000 Squares in one object stream', () => bombs.onePage(bombs.annotations(250_000)), 'page', { pieces: 0 }],
  ['250,000 Widgets in one object stream', () => bombs.onePage(bombs.annotations(250_000, 'Widget')), 'page', { pieces: 0 }],
  ['400,000 Squares in one object stream', () => bombs.onePage(bombs.annotations(400_000)), 'page', { pieces: 0 }],
  ['the object-stream page dictionary behind 50 MB of padding', () => bombs.paddedObjectStreamPage(12_000_000, 50), 'open', 'refused'],
  ['the object-stream page dictionary behind 100 MB of padding', () => bombs.paddedObjectStreamPage(12_000_000, 100), 'open', 'refused'],
  ['text read through a small form drawn 4 million times', () => bombs.onePage(bombs.textThroughForm(4_000_000)), 'page', 'refused'],
  ['4 million one-byte cross-reference entries', () => bombs.crossReferenceEntries(4_000_000), 'open', 'refused'],
  // Round 3
  ['a form filtered with /DCTDecode whose frame is 32,000 by 32,000', () => bombs.onePage(bombs.jpegForm(32000)), 'page', 'refused'],
  ['a form filtered with /DCTDecode whose frame is 16,000 by 16,000', () => bombs.onePage(bombs.jpegForm(16000)), 'page', 'refused'],
  ['a /FontFile2 filtered with /DCTDecode whose frame is 32,000 by 32,000', () => bombs.onePage(bombs.jpegFont(32000)), 'page', 'refused'],
  ['a /FontFile2 filtered with /DCTDecode whose frame is 16,000 by 16,000', () => bombs.onePage(bombs.jpegFont(16000)), 'page', 'refused'],
  ['1,000 font dictionaries sharing one raw TrueType file', () => bombs.sharedFonts(1000, 1, ttf), 'page', 'refused'],
  ['5,000 font dictionaries sharing one raw TrueType file', () => bombs.sharedFonts(5000, 1, ttf), 'page', 'refused'],
];

/** Times one step, failing past the limit (`inTime`). Nothing may be left open in PDF.js by `step`. */
async function timed<T>(step: () => Promise<T>): Promise<{ value?: T; error?: unknown }> {
  const started = performance.now();
  let result: { value?: T; error?: unknown };
  try {
    result = { value: await step() };
  } catch (error) {
    result = { error };
  }
  await inTime(performance.now() - started);
  return result;
}

/**
 * Opens `file`, times one step of it, and closes it before judging the time (`inTime` may open its reference file, and
 * the drawing step opens one document at a time). Opening is not timed.
 */
async function timedIn<T>(file: Uint8Array, step: (doc: OpenDocument) => Promise<T>): Promise<{ value?: T; error?: unknown }> {
  const doc = await openDocument(file, undefined, tools);
  const started = performance.now();
  let result: { value?: T; error?: unknown };
  try {
    result = { value: await step(doc) };
  } catch (error) {
    result = { error };
  }
  const elapsed = performance.now() - started;
  await doc.close();
  await inTime(elapsed);
  return result;
}

const isPageTooLarge = (error: unknown, page: number | undefined) =>
  error instanceof Error && error.name === 'PageTooLarge' && (error as { page?: number }).page === page;

/** Opens `file` with the drawing step, runs `use` and closes it, whatever happens. */
async function withDocument<T>(file: Uint8Array, step: (doc: OpenDocument) => Promise<T>): Promise<T> {
  const doc = await openDocument(file, undefined, tools);
  try {
    return await step(doc);
  } finally {
    await doc.close();
  }
}

describe('PDF.js refuses every crafted file of the proposal', () => {
  it.each(onePageShapes)('%s: a thumbnail, a page drawn whole and a page measured', async (_name, make, how) => {
    const file = await make();
    if (how === 'open') {
      for (let i = 0; i < 3; i++) {
        const opened = await timed(() => openDocument(file.slice(), undefined, tools));
        expect(isPageTooLarge(opened.error, undefined), String(opened.error)).toBe(true);
      }
      return;
    }
    const page = 1;
    const rendered = await timedIn(file.slice(), (doc) => doc.render(1, box));
    expect(rendered.error, 'a thumbnail gives no picture').toBeDefined();
    const drawn = await timedIn(file.slice(), (doc) => doc.draw(1, drawOptions));
    expect(isPageTooLarge(drawn.error, page), String(drawn.error)).toBe(true);
    const measured = await timedIn(file.slice(), (doc) => doc.measure(1));
    expect(measured.value?.kind).toBe('unsafe');
    // Under load a slow step is followed by two reference passes: room for three steps and six passes at about four
    // times their unloaded time. The time each step may take is judged by `inTime`, not by this.
  }, 180000);

  it('stops making annotations once a bound is passed: 400,000 entries take no longer than 100,000', async () => {
    // Every annotation PDF.js makes costs 500 reading units, so at most 40,000 can be made, and fewer here as the object
    // stream's entries are charged first. Past the bound PDF.js used to go on asking for one annotation for each entry
    // of the page's list, each refused with a new error and its stack: 1.5 s for 100,000 entries, 3.2 s for 400,000.
    // Timed back to back, best of three, so the comparison holds whatever else the machine is doing.
    const files = { few: await bombs.onePage(bombs.annotations(100_000)), many: await bombs.onePage(bombs.annotations(400_000)) };
    const best = { few: Infinity, many: Infinity };
    for (let round = 0; round < 3; round++) {
      for (const which of ['few', 'many'] as const) {
        await withDocument(files[which].slice(), async (doc) => {
          const started = performance.now();
          await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
          best[which] = Math.min(best[which], performance.now() - started);
        });
      }
    }
    expect(best.many, JSON.stringify(best)).toBeLessThan(1.5 * best.few + 100);
  }, 120000);

  it.each(onePageShapes)("%s: the page's text", async (_name, make, how, text) => {
    const file = await make();
    if (how === 'open') {
      const opened = await timed(() => openDocument(file, undefined, tools));
      expect(isPageTooLarge(opened.error, undefined), String(opened.error)).toBe(true);
      return;
    }
    {
      let pieces = 0;
      const read = await timedIn(file, (doc) => doc.text(1, (got) => (pieces += got.length)));
      if (text === 'refused') expect(isPageTooLarge(read.error, 1), String(read.error)).toBe(true);
      else {
        expect(read.error).toBeUndefined();
        expect(pieces).toBe(text.pieces);
      }
    }
  }, 180000);
});

/**
 * Ten-page shapes, drawn in one document, and which pages are refused (1-based). A refused page carries its number,
 * also when it cannot even be found (its dictionary is past the bounds): the drawing step asked for that page.
 */
const tenPageShapes: [string, () => Promise<Uint8Array>, number[]][] = [
  // Pages 1 and 10 hold no dictionaries and draw.
  ['ten pages whose dictionaries hold 2 million empty dictionaries each', () => bombs.pageDictionaries(10, 2_000_000), [2, 3, 4, 5, 6, 7, 8, 9]],
  ['ten pages with one 2-million-dictionary annotation each', () => bombs.pageAnnotations(10, 2_000_000), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
  ['1,500 font dictionaries sharing one raw TrueType file on each of ten pages', () => bombs.sharedFonts(1500, 10, ttf), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
  ['ten pages each with its own Type 3 font whose glyph holds 4 million operators', () => bombs.type3Pages(10, 4_000_000), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
  ['ten pages each with its own 28-million-sample function', () => bombs.sampledFunctionPages(10, 28_000_000), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
];

describe('PDF.js refuses crafted pages across one document', () => {
  it.each(tenPageShapes)('%s: thumbnails, pages drawn whole and pages measured, all ten within the limit', async (_name, make, refusedPages) => {
    const file = await make();
    const steps: [string, (doc: OpenDocument, page: number) => Promise<'refused' | 'done'>][] = [
      ['render', async (doc, page) => doc.render(page, box).then(() => 'done' as const, () => 'refused' as const)],
      [
        'draw',
        async (doc, page) =>
          doc.draw(page, drawOptions).then(
            () => 'done' as const,
            (error: unknown) => {
              expect(isPageTooLarge(error, page), String(error)).toBe(true);
              return 'refused' as const;
            },
          ),
      ],
      ['measure', async (doc, page) => ((await doc.measure(page)).kind === 'unsafe' ? 'refused' : 'done')],
    ];
    for (const [name, step] of steps) {
      const started = performance.now();
      const refused: number[] = [];
      await withDocument(file.slice(), async (doc) => {
        for (let page = 1; page <= 10; page++) if ((await step(doc, page)) === 'refused') refused.push(page);
      });
      expect(refused, name).toEqual(refusedPages);
      await inTime(performance.now() - started);
    }
  }, 120000);
});

describe('pictures and meshes PDF.js can draw', () => {
  it("draws the 1 GiB picture's thumbnail within 1 s, pixel for pixel today's", async () => {
    // Today's picture: the same picture with only the 3,000,000 bytes it shows.
    const shown = await withDocument(await bombs.onePage(bombs.pictureData(1000, 1000, 3_000_000)), (doc) => doc.render(1, box));
    const file = await bombs.onePage(bombs.pictureData(1000, 1000, G));
    await withDocument(file, async (doc) => {
      const started = performance.now();
      const png = await doc.render(1, box);
      expect(performance.now() - started).toBeLessThan(1000);
      expect(Buffer.from(png).equals(Buffer.from(shown))).toBe(true);
      expect((await look(png)).ink).toBeGreaterThan(0.1);
    });
  }, 60000);

  it('draws a mesh whose data ends inside a patch within 1 s', async () => {
    const file = await bombs.onePage(bombs.patchMesh(546));
    await withDocument(file, async (doc) => {
      const started = performance.now();
      await doc.render(1, box);
      expect(performance.now() - started).toBeLessThan(1000);
    });
  }, 60000);
});

describe('the drawing step past a bound', () => {
  it('draws the other pages of a file whose page 2 passes a bound, and names page 2', async () => {
    const file = await bombs.threePages(bombs.pageDrawing(G));
    await withDocument(file.slice(), async (doc) => {
      expect((await look(await doc.render(1, box))).ink).toBeGreaterThan(0.1);
      await expect(doc.render(2, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 2 });
      // Page 3 is asked for after a refused drawing: the counts start afresh and it draws.
      expect((await look(await doc.render(3, box))).ink).toBeGreaterThan(0.1);
    });
    await withDocument(file.slice(), async (doc) => {
      expect((await doc.measure(1)).kind).toBe('box');
      expect(await doc.measure(2)).toEqual({ kind: 'unsafe' });
      expect((await doc.measure(3)).kind).toBe('box');
    });
    await withDocument(file.slice(), async (doc) => {
      expect((await doc.draw(1, drawOptions)).width).toBeGreaterThan(0);
      const failed = await doc.draw(2, drawOptions).catch((error: unknown) => error);
      expect(isPageTooLarge(failed, 2), String(failed)).toBe(true);
      expect((await doc.draw(3, drawOptions)).width).toBeGreaterThan(0);
    });
    await withDocument(file.slice(), async (doc) => {
      let pieces = 0;
      await doc.text(1, (got) => (pieces += got.length));
      const failed = await doc.text(2, () => {}).catch((error: unknown) => error);
      expect(isPageTooLarge(failed, 2), String(failed)).toBe(true);
      await doc.text(3, (got) => (pieces += got.length));
    });
  }, 60000);

  it('refuses to open a second document while one is open, leaving the first as it was', async () => {
    const first = await openDocument(await bombs.onePage(bombs.plainPage()), undefined, tools);
    await expect(openDocument(await bombs.onePage(bombs.plainPage()), undefined, tools)).rejects.toThrow('Another document is still open in PDF.js.');
    expect((await look(await first.render(1, box))).ink).toBeGreaterThan(0.1);
    await first.close();
    const second = await openDocument(await bombs.onePage(bombs.plainPage()), undefined, tools);
    await second.close();
  });

  it('lets Crop PDF cut pages 1 and 3 of a file whose page 2 passes a bound, leaving page 2, within 10 s', async () => {
    const { run } = await import('../../src/engines/tools/crop-pdf');
    const { qpdfTools } = await import('./content-helpers');
    const { PDFDocument } = await import('@cantoo/pdf-lib');
    // 300 MiB, past the 256 MiB bound: qpdf's own check of the written file runs out of memory on a 1 GiB drawing
    // (std::bad_alloc), whatever PDF.js does, as on main (CLAUDE.md entry 34).
    const file = await bombs.threeCroppable(bombs.pageDrawing(300 * M));
    const started = performance.now();
    const [output] = await run([file], {}, () => {}, { ...tools, qpdf: qpdfTools.qpdf! });
    expect(performance.now() - started).toBeLessThan(10000);
    const doc = await PDFDocument.load(output!);
    const boxes = doc.getPages().map((page) => page.getCropBox());
    // Pages 1 and 3 draw a 100-point square in the middle of a 600 by 800 page: cut to it and its margin.
    for (const index of [0, 2]) {
      expect(boxes[index]!.width, `page ${index + 1}`).toBeLessThan(200);
      expect(boxes[index]!.height, `page ${index + 1}`).toBeLessThan(200);
    }
    expect(boxes[1]).toEqual({ x: 0, y: 0, width: 600, height: 800 });
  }, 60000);

  it('lets Crop PDF leave every page of a run whose opening passes a bound: no file', async () => {
    const { run } = await import('../../src/engines/tools/crop-pdf');
    const { qpdfTools } = await import('./content-helpers');
    // 1.3 million empty dictionaries (about 22 million reading units): qpdf still reads the page, PDF.js's opening refuses
    // it. The 12-million shape is refused by qpdf's own reading first ("The pages could not be read."), as on main.
    const file = await bombs.onePage(bombs.objectStreamPage(1_300_000));
    const progress: unknown[] = [];
    const outputs = await run([file], {}, (step) => progress.push(step), { ...tools, qpdf: qpdfTools.qpdf! });
    expect(outputs).toEqual([]);
    expect(progress).toContainEqual(expect.objectContaining({ stage: 'working', done: 1, total: 1 }));
  }, 60000);

  it('lets Crop PDF open the file once when its opening passes a bound, leaving every run without opening it again', async () => {
    const { run } = await import('../../src/engines/tools/crop-pdf');
    const { qpdfTools } = await import('./content-helpers');
    // Page 1's dictionary is past the bounds, and PDF.js reads it while opening: every run of 2,000 pages would be
    // refused the same way, so the file is opened once for its 4,001 pages, not three times.
    const file = await bombs.pages([bombs.objectStreamPage(1_300_000), ...Array.from({ length: 4000 }, () => bombs.plainPage())]);
    const pdfjs = await tools.pdfjs!();
    let opened = 0;
    const counted = { ...(pdfjs as object), getDocument: (...given: unknown[]) => (opened++, (pdfjs as { getDocument: (...a: unknown[]) => unknown }).getDocument(...given)) };
    const progress: { done?: number; total?: number }[] = [];
    const outputs = await run([file], {}, (step) => progress.push(step as { done?: number; total?: number }), { ...tools, pdfjs: async () => counted, qpdf: qpdfTools.qpdf! });
    expect(outputs).toEqual([]);
    expect(opened).toBe(1);
    expect(progress.at(-1)).toMatchObject({ done: 4001, total: 4001 });
  }, 120000);
});
