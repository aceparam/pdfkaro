// Each of PDF.js's bounds at its edge (add-thumbnail-cap, task 3.5): a small crafted file whose count is known is drawn
// with the bound set exactly at that count, which draws, and one under it, which is refused. Each set of bounds is its
// own guarded worker, built here by guardPdfjsWorker, with its own copy of PDF.js (PDF.js takes its fake worker from
// `globalThis.pdfjsWorker` once per copy). The counts were measured with a measuring copy of the guard (never in the
// suite) on pdfjs-dist 6.5.438 in Node; a PDF.js upgrade that changes them fails here, which is what the upgrade
// procedure in scripts/pdfjs-guard.mjs asks to be looked at.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { defaultBounds, guardPdfjsWorker } from '../../scripts/pdfjs-guard.mjs';
import { openDocument, type OpenDocument } from '../../src/engines/thumbnail';
import type { EngineTools } from '../../src/engines/types';
import * as bombs from './pdfjs-bombs';
import { box, tools } from './thumbnail-helpers';

const M = 2 ** 20;
const ttf = new Uint8Array(readFileSync(require.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')));
const legacy = readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');
const pdfMjs = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href;
const folder = join(__dirname, '../../node_modules/.cache/pdfkaro/edges');
type Bounds = Record<string, number>;

let made = 0;
let chain: Promise<unknown> = Promise.resolve();
const byBounds = new Map<string, Promise<EngineTools>>();

/** A worker file under node_modules (so it is loaded as it is), guarded with `bounds`, or PDF.js's own worker with none. */
function workerFile(bounds: Bounds | null): string {
  const source = bounds ? guardPdfjsWorker(legacy, bounds) : legacy;
  const text = source.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');
  const file = join(folder, `w-${createHash('sha256').update(text).digest('hex').slice(0, 16)}.mjs`);
  if (!existsSync(file)) {
    mkdirSync(folder, { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, text);
    renameSync(temporary, file);
  }
  return file;
}

/** The drawing step's tools with a copy of PDF.js whose worker is guarded with the default bounds and `over`, or unguarded with `null`. */
function toolsWith(over: Partial<Bounds> | null): Promise<EngineTools> {
  const key = JSON.stringify(over);
  let found = byBounds.get(key);
  if (!found) {
    found = chain.then(async () => {
      const worker = await import(pathToFileURL(workerFile(over === null ? null : { ...defaultBounds, ...over })).href);
      const scope = globalThis as { pdfjsWorker?: unknown };
      const before = scope.pdfjsWorker;
      scope.pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
      try {
        const pdfjs = await import(`${pdfMjs}?edges=${++made}`);
        // PDF.js reads globalThis.pdfjsWorker when this copy sets up its first fake worker: done now, while it is set.
        // The file may pass this worker's bounds (some are set below a plain page's): only the set-up matters.
        const task = pdfjs.getDocument({ data: await bombs.onePage(bombs.plainPage()), verbosity: 0 });
        await task.promise.catch(() => {});
        await task.destroy();
        return { ...tools, pdfjs: async () => pdfjs } as EngineTools;
      } finally {
        scope.pdfjsWorker = before;
      }
    }) as Promise<EngineTools>;
    chain = found.catch(() => {});
    byBounds.set(key, found);
  }
  return found;
}

async function withDocument<T>(file: Uint8Array, given: EngineTools, step: (doc: OpenDocument) => Promise<T>): Promise<T> {
  const doc = await openDocument(file.slice(), undefined, given);
  try {
    return await step(doc);
  } finally {
    await doc.close();
  }
}

/** Whether a thumbnail of page `page` is refused for being past a bound (any other error fails the test). */
async function refused(file: Uint8Array, given: EngineTools, page = 1): Promise<boolean> {
  return withDocument(file, given, (doc) =>
    doc.render(page, box).then(
      () => false,
      (error: unknown) => {
        expect((error as Error).name, String(error)).toBe('PageTooLarge');
        return true;
      },
    ),
  );
}

/** Whether opening is refused for being past a bound. */
async function openingRefused(file: Uint8Array, given: EngineTools): Promise<boolean> {
  try {
    await (await openDocument(file.slice(), undefined, given)).close();
    return false;
  } catch (error) {
    expect((error as Error).name, String(error)).toBe('PageTooLarge');
    expect((error as { page?: number }).page).toBeUndefined();
    return true;
  }
}

/** Each case: the file, the bound and its count, and whether the count is the drawing's or the opening's. */
const cases: [string, () => Promise<Uint8Array>, string, number, 'draw' | 'open'][] = [
  ['unpacked bytes (1 MiB of spaces through the inflater, twice each piece)', () => bombs.onePage(bombs.pageDrawing(M)), 'unpacked', 2_097_152, 'draw'],
  ['pictures (a 100 by 100 picture, 4 bytes a pixel)', () => bombs.onePage(bombs.pictureData(100, 100, 30000)), 'pictures', 40_000, 'draw'],
  ['reading units: objects (60,000 bytes of 0 0 m)', () => bombs.onePage(bombs.shortInstructions(60000)), 'readingUnits', 30_048, 'draw'],
  ['reading units: dictionaries (10,000 nested)', () => bombs.onePage(bombs.nestedDictionaries(10000)), 'readingUnits', 170_059, 'draw'],
  ['reading units: arrays and numbers (10,000 nested)', () => bombs.onePage(bombs.nestedNumbers(10000)), 'readingUnits', 10_059, 'draw'],
  ['reading units: characters (a 50,000-character string)', () => bombs.onePage(bombs.longString(50000)), 'readingUnits', 50_124, 'draw'],
  ['form units drawn (a form drawn 1,000 times)', () => bombs.onePage(bombs.formDrawnMany(1000)), 'readingUnits', 588_114, 'draw'],
  ['annotations (1,000 in one object stream)', () => bombs.onePage(bombs.annotations(1000)), 'readingUnits', 674_083, 'draw'],
  ['object-stream entries and a page dictionary while opening (10,000 dictionaries)', () => bombs.onePage(bombs.objectStreamPage(10000)), 'readingUnits', 170_399, 'open'],
  ['cross-reference entries: a table', () => bombs.onePage(bombs.plainPage()), 'readingUnits', 279, 'open'],
  ['cross-reference entries: a stream of 10,000', () => bombs.crossReferenceEntries(10000), 'readingUnits', 80_352, 'open'],
  ['cross-reference entries: a table PDF.js rebuilds', rebuiltTable, 'readingUnits', 190, 'open'],
  ['PostScript tokens (a 10 KB program)', () => bombs.onePage(bombs.postScript(0.01)), 'readingUnits', 895_429, 'draw'],
  ['character-map entries: a range of 5,000, unpacked', () => bombs.onePage(bombs.characterMaps(1, 5000)), 'unpacked', 320_000, 'draw'],
  ['character-map entries: a range of 5,000, kept', () => bombs.onePage(bombs.characterMaps(1, 5000)), 'keptUnits', 10_642, 'draw'],
  ['character-map entries: 2,000 single, kept', () => bombs.onePage(bombs.singleCharacterMap(2000)), 'keptUnits', 4_638, 'draw'],
  ['mesh points (100 patches)', () => bombs.onePage(bombs.patchMesh(100)), 'unpacked', 11_597_312, 'draw'],
  ['a JPEG 2000 header asking 300 by 300', () => bombs.onePage(bombs.headerPicture('jpx', 300)), 'unpacked', 1_080_000, 'draw'],
  ['a JBIG2 page asking 300 by 300', () => bombs.onePage(bombs.headerPicture('jbig2-page', 300)), 'unpacked', 11_400, 'draw'],
  ['a fax size of 300 by 300', () => bombs.onePage(bombs.headerPicture('ccitt', 300)), 'unpacked', 11_400, 'draw'],
  ['name units (20 widgets under a 1,000-character parent name)', () => bombs.onePage(bombs.sharedNames(20, 1000)), 'nameUnits', 62_252, 'draw'],
  ['a JPEG-filtered form, 800 by 800, charged from its frame', () => bombs.onePage(bombs.jpegForm(800)), 'unpacked', 2_572_800, 'draw'],
  ['a JPEG-filtered /FontFile2, 800 by 800, charged from its frame', () => bombs.onePage(bombs.jpegFont(800)), 'unpacked', 2_572_800, 'draw'],
  ['a JPEG picture whose 800 by 800 frame asks more than its 100 by 100 dictionary', () => bombs.onePage(bombs.jpegPictureFrame(100, 100, 800, 800)), 'pictures', 1_852_800, 'draw'],
  ['20 font dictionaries sharing one raw TrueType file, translated', () => bombs.sharedFonts(20, 1, ttf), 'unpacked', 9_819_712, 'draw'],
  ['a picture of exactly 16,777,216 pixels, charged 64 MiB', () => bombs.onePage(bombs.greyPictures(1, 4096)), 'pictures', 67_108_864, 'draw'],
];

/** A one-page file whose startxref points at nothing, so PDF.js rebuilds its cross-reference table. */
async function rebuiltTable(): Promise<Uint8Array> {
  const text = new TextDecoder('latin1').decode(await bombs.onePage(bombs.plainPage()));
  const at = text.lastIndexOf('startxref\n') + 'startxref\n'.length;
  const end = text.indexOf('\n', at);
  return bombs.latin1(text.slice(0, at) + '9'.repeat(end - at) + text.slice(end));
}

describe("each of PDF.js's bounds at its edge", () => {
  it.each(cases)('%s: met at the bound, refused one past', async (_name, make, key, count, where) => {
    const file = await make();
    const at = await toolsWith({ [key]: count });
    const under = await toolsWith({ [key]: count - 1 });
    if (where === 'open') {
      expect(await openingRefused(file, at)).toBe(false);
      expect(await openingRefused(file, under)).toBe(true);
    } else {
      expect(await refused(file, at)).toBe(false);
      expect(await refused(file, under)).toBe(true);
    }
  }, 60000);

  it('form units read for text (a form holding text, read 1,000 times): met at the bound, refused one past', async () => {
    const file = await bombs.onePage(bombs.textThroughForm(1000));
    const read = async (given: EngineTools) =>
      withDocument(file, given, (doc) =>
        doc.text(1, () => {}).then(
          () => false,
          (error: unknown) => (expect((error as Error).name).toBe('PageTooLarge'), true),
        ),
      );
    expect(await read(await toolsWith({ readingUnits: 640_109 }))).toBe(false);
    expect(await read(await toolsWith({ readingUnits: 640_108 }))).toBe(true);
  }, 60000);

  it('one token: a string of exactly tokenCharacters characters, and a name of exactly nameBytes', async () => {
    const at = await toolsWith({ tokenCharacters: 1000, nameBytes: 100 });
    expect(await refused(await bombs.onePage(bombs.longString(1000)), at)).toBe(false);
    expect(await refused(await bombs.onePage(bombs.longString(1001)), at)).toBe(true);
    // A hex string holds a byte for each two digits.
    expect(await refused(await bombs.onePage(bombs.longHexString(2000)), at)).toBe(false);
    expect(await refused(await bombs.onePage(bombs.longHexString(2002)), at)).toBe(true);
    expect(await refused(await bombs.onePage(bombs.longName(100)), at)).toBe(false);
    expect(await refused(await bombs.onePage(bombs.longName(101)), at)).toBe(true);
  }, 60000);

  it('a PostScript program of exactly postScriptBytes, and one byte more', async () => {
    // The program is "{ ", the tokens and "}": 2 + 6 × 1,747 + 1 = 10,485 bytes for 0.01 MiB.
    const file = await bombs.onePage(bombs.postScript(0.01));
    expect(await refused(file, await toolsWith({ postScriptBytes: 10_485 }))).toBe(false);
    expect(await refused(file, await toolsWith({ postScriptBytes: 10_484 }))).toBe(true);
  }, 60000);

  it('opening uses the same bounds whatever the file size: the page dictionary behind 20 MB of padding', async () => {
    const file = await bombs.paddedObjectStreamPage(10000, 20);
    expect(await openingRefused(file, await toolsWith({ readingUnits: 170_399 }))).toBe(false);
    expect(await openingRefused(file, await toolsWith({ readingUnits: 170_398 }))).toBe(true);
  }, 60000);
});

describe('the document count', () => {
  // Pages 1 and 4 hold no dictionaries and are read at opening; pages 2 and 3 each keep about 340,000 units, and finding
  // page 3 reads page 2's dictionary first.
  const kept = () => bombs.pageDictionaries(4, 20000);

  it('is met at the bound, refused one past, never reset by a drawing or a page asked for, and kept pages still draw', async () => {
    const file = await kept();
    await withDocument(file, await toolsWith({ keptUnits: 340_531 }), async (doc) => {
      await doc.render(1, box);
      await doc.render(2, box);
      await expect(doc.render(3, box)).rejects.toMatchObject({ name: 'PageTooLarge' });
      // Pages whose objects are already read draw after the count is passed.
      await doc.render(4, box);
      await doc.render(2, box);
      await doc.render(1, box);
      await expect(doc.render(3, box)).rejects.toMatchObject({ name: 'PageTooLarge' });
    });
    await withDocument(file, await toolsWith({ keptUnits: 340_530 }), async (doc) => {
      await expect(doc.render(2, box)).rejects.toMatchObject({ name: 'PageTooLarge' });
    });
  }, 60000);

  it('starts afresh for a new document', async () => {
    const file = await kept();
    const given = await toolsWith({ keptUnits: 340_531 });
    await withDocument(file, given, async (doc) => {
      await doc.render(2, box);
      await expect(doc.render(3, box)).rejects.toMatchObject({ name: 'PageTooLarge' });
    });
    // Page 2 needs new objects kept in a new document: it draws only if the count started afresh. (Finding page 3
    // reads page 2's dictionary too, so page 3 alone passes the bound in any document.)
    await withDocument(file, given, (doc) => doc.render(2, box));
  }, 60000);

  it('refuses translated fonts across pages, while a page whose fonts are translated still draws', async () => {
    const file = await bombs.sharedFonts(20, 3, ttf);
    await withDocument(file, await toolsWith({ keptUnits: 2_460_579 }), async (doc) => {
      await doc.render(1, box);
      await doc.render(2, box);
      await expect(doc.render(3, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 3 });
      await doc.render(1, box);
    });
    await withDocument(file, await toolsWith({ keptUnits: 2_460_578 }), async (doc) => {
      await doc.render(1, box);
      await expect(doc.render(2, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 2 });
    });
  }, 60000);

  it('refuses Type 3 glyphs at the glyph whose units, times 8, pass it', async () => {
    const file = await bombs.type3Pages(3, 20000);
    await withDocument(file, await toolsWith({ keptUnits: 641_745 }), async (doc) => {
      await doc.render(1, box);
      await doc.render(2, box);
      await expect(doc.render(3, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 3 });
    });
    await withDocument(file, await toolsWith({ keptUnits: 641_744 }), async (doc) => {
      await doc.render(1, box);
      await expect(doc.render(2, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 2 });
    });
  }, 60000);

  it('keeps sampled functions counted across pages', async () => {
    const file = await bombs.sampledFunctionPages(3, 100000);
    await withDocument(file, await toolsWith({ keptUnits: 404_820 }), async (doc) => {
      await doc.render(1, box);
      await doc.render(2, box);
      await expect(doc.render(3, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 3 });
    });
  }, 60000);

  it('is left as it was when a second document is refused, and a document opens once the first is closed', async () => {
    const file = await kept();
    const given = await toolsWith({ keptUnits: 340_531 });
    const first = await openDocument(file.slice(), undefined, given);
    await first.render(2, box);
    await expect(openDocument(file.slice(), undefined, given)).rejects.toThrow('Another document is still open in PDF.js.');
    // The refused open made no document, so the first one's count still allows page 4 and refuses page 3.
    await first.render(4, box);
    await expect(first.render(3, box)).rejects.toMatchObject({ name: 'PageTooLarge' });
    await first.close();
    await withDocument(file, given, (doc) => doc.render(2, box));
  }, 60000);
});

describe('drawings and their counts', () => {
  it('start afresh for each drawing: two pages each just under the bound both draw', async () => {
    const file = await bombs.pages([bombs.pageDrawing(M), bombs.pageDrawing(M)]);
    const given = await toolsWith({ unpacked: 2_097_152 });
    await withDocument(file, given, async (doc) => {
      await doc.render(1, box);
      await doc.render(2, box);
    });
  }, 60000);

  it("count a picture's decoding in its drawing, then start afresh for the next page", async () => {
    // A 4096 by 4096 grey picture unpacks to 16 MiB, decoded after its drawing's operator list.
    const picture: bombs.PageShape = async (pdf) => {
      const image = pdf.add(await bombs.flateStream('/Type /XObject /Subtype /Image /Width 4096 /Height 4096 /ColorSpace /DeviceGray /BitsPerComponent 8', bombs.repeatTo('\x80', 4096 * 4096)));
      return { page: `/MediaBox [0 0 600 800] /Contents ${pdf.add(bombs.stream('', 'q 500 0 0 500 50 50 cm /I Do Q'))} 0 R /Resources << /XObject << /I ${image} 0 R >> >>` };
    };
    const file = await bombs.pages([picture, bombs.plainPage()]);
    await withDocument(file, await toolsWith({ unpacked: 8 * M }), async (doc) => {
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      await doc.render(2, box);
    });
  }, 60000);

  it('draw an ordinary page after a reading cancelled near the bound', async () => {
    const file = await bombs.pages([bombs.longString(50000), bombs.plainPage()]);
    await withDocument(file, await toolsWith({ readingUnits: 50_200 }), async (doc) => {
      await expect(
        doc.text(1, () => {
          throw new Error('The engine stops here.');
        }),
      ).rejects.toThrow('The engine stops here.');
      await doc.render(2, box);
    });
  }, 60000);
});

describe('fonts and pictures within the bounds', () => {
  it('draws a TrueType font whose maxp declares 65,535 glyphs over 1 KB within 1 s, under +100 MB', async () => {
    const file = await bombs.onePage(bombs.trueTypePage(bombs.manyGlyphsTrueType()));
    expect(bombs.manyGlyphsTrueType().length).toBeLessThan(1100);
    const before = process.memoryUsage().rss;
    const started = performance.now();
    await withDocument(file, await toolsWith({}), (doc) => doc.render(1, box));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(process.memoryUsage().rss - before).toBeLessThan(100 * M);
  }, 60000);

  it('charges nothing for pictures PDF.js removes (two of 35 megapixels)', async () => {
    const big: bombs.PageShape = async (pdf) => {
      const data = await bombs.flate(bombs.repeatTo('\x55', (7000 / 8) * 5000));
      const names = [0, 1].map((i) => `/I${i} ${pdf.add(bombs.stream('/Type /XObject /Subtype /Image /Width 7000 /Height 5000 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode', data))} 0 R`);
      return { page: `/MediaBox [0 0 600 800] /Contents ${pdf.add(bombs.stream('', 'q 500 0 0 350 50 50 cm /I0 Do Q q 500 0 0 350 50 420 cm /I1 Do Q'))} 0 R /Resources << /XObject << ${names.join(' ')} >> >>` };
    };
    const file = await bombs.onePage(big);
    const unguarded = await withDocument(file, await toolsWith(null), (doc) => doc.render(1, box));
    expect(Buffer.from(await withDocument(file, await toolsWith({ pictures: 1 }), (doc) => doc.render(1, box))).equals(Buffer.from(unguarded))).toBe(true);
  }, 60000);

  /** `count` different `w` by `h` photo-like JPGs, from @napi-rs/canvas. */
  function photoJpgs(count: number, w: number, h: number): Uint8Array[] {
    return Array.from({ length: count }, (_, k) => {
      const canvas = createCanvas(w, h);
      const g = canvas.getContext('2d');
      const gradient = g.createLinearGradient(0, 0, w, h);
      gradient.addColorStop(0, `hsl(${k * 37} 60% 40%)`);
      gradient.addColorStop(1, `hsl(${k * 37 + 120} 70% 70%)`);
      g.fillStyle = gradient;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) {
        g.fillStyle = `hsla(${(i * 13 + k * 7) % 360} 70% ${30 + (i % 50)}% / 0.5)`;
        g.beginPath();
        g.arc((i * 7919) % w, (i * 104729) % h, 20 + (i % 200), 0, 7);
        g.fill();
      }
      return new Uint8Array(canvas.toBuffer('image/jpeg', 85));
    });
  }

  it.each([
    ['six 12-megapixel photos', 6, false],
    ['ten 12-megapixel photos', 10, false],
    ['six 12-megapixel CMYK photos at 4:4:4', 6, true],
  ] as const)('draws a page of %s pixel for pixel as today, nothing refused', async (_name, count, cmyk) => {
    // PDF.js decodes them with its own decoder in Node, as Firefox does, so the JPEG frame charge is reached.
    const jpgs = cmyk ? Array.from({ length: count }, () => bombs.emptyJpeg(4000, 3000, [1, 1], 4)) : photoJpgs(count, 4000, 3000);
    const file = await bombs.onePage(bombs.photos(jpgs, 4000, 3000, { cmyk }));
    const today = await withDocument(file, await toolsWith(null), (doc) => doc.render(1, box));
    const guarded = await withDocument(file, await toolsWith({}), (doc) => doc.render(1, box));
    expect(Buffer.from(guarded).equals(Buffer.from(today))).toBe(true);
  }, 120000);
});
