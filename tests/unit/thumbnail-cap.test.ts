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

/** How long one step may take, in milliseconds of wall time. */
const stepLimit = 5000;

/** What reading a page's text does with a shape: stops the same way, or reads as today (`pieces` pieces of text). */
type TextOutcome = 'refused' | { pieces: number };

/**
 * One-page shapes: how the page is refused (`page`: its drawing; `find`: finding the page, so `PageTooLarge` carries no
 * page; `open`: opening the file), and what reading its text does.
 */
const onePageShapes: [string, () => Promise<Uint8Array>, 'page' | 'find' | 'open', TextOutcome][] = [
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
  ['a page dictionary in a packed object stream holding 12 million empty dictionaries', () => bombs.onePage(bombs.objectStreamPage(12_000_000)), 'find', 'refused'],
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
  ['the object-stream page dictionary behind 50 MB of padding', () => bombs.paddedObjectStreamPage(12_000_000, 50), 'find', 'refused'],
  ['the object-stream page dictionary behind 100 MB of padding', () => bombs.paddedObjectStreamPage(12_000_000, 100), 'find', 'refused'],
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

/** Times one step, failing past the limit. */
async function timed<T>(step: () => Promise<T>): Promise<{ value?: T; error?: unknown }> {
  const started = performance.now();
  try {
    return { value: await step() };
  } catch (error) {
    return { error };
  } finally {
    expect(performance.now() - started).toBeLessThan(stepLimit);
  }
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
    const page = how === 'page' ? 1 : undefined;
    await withDocument(file.slice(), async (doc) => {
      const rendered = await timed(() => doc.render(1, box));
      expect(rendered.error, 'a thumbnail gives no picture').toBeDefined();
    });
    await withDocument(file.slice(), async (doc) => {
      const drawn = await timed(() => doc.draw(1, drawOptions));
      expect(isPageTooLarge(drawn.error, page), String(drawn.error)).toBe(true);
    });
    await withDocument(file.slice(), async (doc) => {
      const measured = await timed(() => doc.measure(1));
      expect(measured.value?.kind).toBe('unsafe');
    });
  }, 60000);

  it.each(onePageShapes)("%s: the page's text", async (_name, make, how, text) => {
    const file = await make();
    if (how === 'open') {
      const opened = await timed(() => openDocument(file, undefined, tools));
      expect(isPageTooLarge(opened.error, undefined), String(opened.error)).toBe(true);
      return;
    }
    await withDocument(file, async (doc) => {
      let pieces = 0;
      const read = await timed(() => doc.text(1, (got) => (pieces += got.length)));
      if (text === 'refused') expect(isPageTooLarge(read.error, how === 'page' ? 1 : undefined), String(read.error)).toBe(true);
      else {
        expect(read.error).toBeUndefined();
        expect(pieces).toBe(text.pieces);
      }
    });
  }, 60000);
});

/** Ten-page shapes, drawn in one document, and which pages are refused (1-based). */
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
      expect(performance.now() - started, name).toBeLessThan(stepLimit);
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
