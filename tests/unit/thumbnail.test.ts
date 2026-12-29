// The thumbnail function, run in Node with the real PDF.js and the real helper
// data, drawing through @napi-rs/canvas in place of the worker's OffscreenCanvas.

import { describe, expect, it } from 'vitest';
import { CanvasBudgetError, maxImagePixels, openDocument, pictureSize, renderPage, safeOptions, type PdfjsModule, type TextPiece } from '../../src/engines/thumbnail';
import type { EngineTools } from '../../src/engines/types';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { box, canvasMaker, fixture, look, tools } from './thumbnail-helpers';
import { chinese, craft, fanOut, lines } from './text-helpers';

// The JPEG 2000 decoder is checked in thumbnail-decoders.test.ts: PDF.js keeps a
// decoder once loaded, so that test needs a fresh copy of PDF.js.

describe('drawing a page', () => {
  const readable: [string, string | undefined][] = [
    ['text.pdf', undefined],
    ['pages-500.pdf', undefined],
    ['scanned.pdf', undefined],
    ['password.pdf', 'open-sesame'],
    ['restricted.pdf', undefined],
    ['warning.pdf', undefined],
    ['form.pdf', undefined],
    ['mixed.pdf', undefined],
    ['rich.pdf', undefined],
    ['images.pdf', undefined],
    // Drawn only in grey, with a soft mask and an RGB page group (make.mjs section 17).
    ['grey-only.pdf', undefined],
  ];
  it.each(readable)('draws page 1 of %s inside the box, not blank', async (name, password) => {
    const png = await renderPage(fixture(name), 1, box, password, tools);
    const seen = await look(png);
    expect(seen.width).toBeLessThanOrEqual(box.width);
    expect(seen.height).toBeLessThanOrEqual(box.height);
    expect(Math.max(seen.width, seen.height)).toBeGreaterThan(90);
    expect(seen.ink).toBeGreaterThan(0.0005);
  }, 30000);

  /** The helper data, recording what PDF.js asks for. */
  async function watched() {
    const { pdfjsData } = await import('../../src/workers/pdfjs-data');
    const asked: string[] = [];
    const data = {
      font: (name: string) => (asked.push(name), pdfjsData.font(name)),
      decoder: (name: string) => (asked.push(name), pdfjsData.decoder(name)),
    };
    return { asked, tools: { ...tools, pdfjsData: async () => data } as EngineTools };
  }

  it("takes the ordinary file's font from the fixed helper data", async () => {
    const { asked, tools: watching } = await watched();
    await renderPage(fixture('text.pdf'), 1, box, undefined, watching);
    expect(asked).toContain('LiberationSans-Regular.ttf');
  });

  it('keeps the shape of a wide page', async () => {
    const seen = await look(await renderPage(fixture('mixed.pdf'), 2, box, undefined, tools));
    expect(seen.width).toBe(box.width);
    expect(seen.height).toBeLessThan(seen.width);
  });

  it('fits a very tall page inside the box', async () => {
    const seen = await look(await renderPage(fixture('mixed.pdf'), 1, { width: 104, height: 40 }, undefined, tools));
    expect(seen.height).toBeLessThanOrEqual(40);
  });

  it('refuses damaged files, a missing password and a page that does not exist', async () => {
    // damaged-xref.pdf is left out: PDF.js repairs it, though qpdf cannot read it. The page asks for
    // thumbnails only of files that qpdf has read, so it never gets that far.
    for (const name of ['damaged-cut.pdf', 'not-a-pdf.pdf']) {
      await expect(renderPage(fixture(name), 1, box, undefined, tools)).rejects.toThrow();
    }
    await expect(renderPage(fixture('password.pdf'), 1, box, undefined, tools)).rejects.toThrow();
    await expect(renderPage(fixture('password.pdf'), 1, box, 'wrong', tools)).rejects.toThrow();
    await expect(renderPage(fixture('text.pdf'), 4, box, undefined, tools)).rejects.toThrow();
  });

});

describe('an open document', () => {
  it('draws many pages of one file without opening it again', async () => {
    const doc = await openDocument(fixture('pages-500.pdf'), undefined, tools);
    expect(doc.pages).toBe(500);
    for (const page of [1, 2, 250, 500]) {
      const seen = await look(await doc.render(page, box));
      expect(seen.ink).toBeGreaterThan(0.0005);
    }
    await expect(doc.render(501, box)).rejects.toThrow();
    await doc.close();
  }, 30000);

  it('cannot draw once closed, and closing twice is harmless', async () => {
    const doc = await openDocument(fixture('text.pdf'), undefined, tools);
    await doc.close();
    await doc.close();
    await expect(doc.render(1, box)).rejects.toThrow(/closed/);
  });

  it('refuses to open a damaged file or a protected one without its password', async () => {
    await expect(openDocument(fixture('damaged-cut.pdf'), undefined, tools)).rejects.toThrow();
    await expect(openDocument(fixture('password.pdf'), undefined, tools)).rejects.toThrow();
    const opened = await openDocument(fixture('password.pdf'), 'open-sesame', tools);
    expect(opened.pages).toBe(3);
    await opened.close();
  });
});

describe('the options given to PDF.js', () => {
  it('leave every helper address unset except a decoder address that is not on the network', () => {
    expect(safeOptions).toMatchObject({ useWorkerFetch: false, disableFontFace: true, enableXfa: false, verbosity: 0, wasmUrl: 'data:,/' });
    for (const unset of ['cMapUrl', 'standardFontDataUrl', 'iccUrl']) expect(safeOptions).not.toHaveProperty(unset);
  });

  it('are accepted by the real PDF.js, which refuses an address without a trailing slash', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({ ...safeOptions, data: fixture('text.pdf') });
    await expect(task.promise).resolves.toBeTruthy();
    await task.destroy();
    expect(() => pdfjs.getDocument({ ...safeOptions, wasmUrl: 'data:,', data: fixture('text.pdf') })).toThrow(/trailing slash/);
  });
});

describe('the size of a whole page', () => {
  it('keeps a page under the cap as it is, rounded, each side at least 1', () => {
    expect(pictureSize(1239.58, 1754.17, maxImagePixels)).toEqual({ width: 1240, height: 1754, shrink: 1 });
    expect(pictureSize(0.2, 0.3, maxImagePixels)).toMatchObject({ width: 1, height: 1 });
  });

  it('scales a poster down to the cap, keeping its shape: 4096 by 4096 for a square, about 2896 by 5793 at 1:2', () => {
    expect(pictureSize(15000, 15000, maxImagePixels)).toMatchObject({ width: 4096, height: 4096 });
    const tall = pictureSize(7500, 15000, maxImagePixels);
    expect(tall).toMatchObject({ width: 2896, height: 5793 });
    expect(tall.width * tall.height).toBeLessThanOrEqual(16_777_216);
  });

  it('never passes the cap, however the sides round, even for a page too thin to keep its shape', () => {
    for (const [width, height] of [[10001, 10003], [3, 99999999], [99999999, 3], [0.001, 1e9], [12345.6, 6543.21]]) {
      const size = pictureSize(width!, height!, maxImagePixels);
      expect(size.width * size.height, `${width} by ${height}`).toBeLessThanOrEqual(maxImagePixels);
      expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(1);
    }
  });

  it('refuses a page with no size', () => {
    for (const [width, height] of [[0, 10], [10, -1], [Number.NaN, 10], [Number.POSITIVE_INFINITY, 10]]) expect(() => pictureSize(width!, height!, 100)).toThrow();
  });
});

describe('drawing a whole page', () => {
  const scale = 150 / 72;

  it('draws an A4 page at 150 to the inch as PNG and as JPG, each checked by its first bytes', async () => {
    const doc = await openDocument(fixture('text.pdf'), undefined, tools);
    const png = await doc.draw(1, { scale, maxPixels: maxImagePixels, format: 'png' });
    const jpg = await doc.draw(1, { scale, maxPixels: maxImagePixels, format: 'jpg', quality: 0.85 });
    expect([png.width, png.height, jpg.width, jpg.height]).toEqual([1240, 1754, 1240, 1754]);
    expect([...png.bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect([...jpg.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(await look(png.bytes)).toMatchObject({ width: 1240, height: 1754 });
    expect((await look(jpg.bytes)).ink).toBeGreaterThan(0.0005);
    await doc.close();
  });

  it("follows each page's turn: mixed.pdf's Letter page on its side and its A5 page turned a quarter are drawn wide", async () => {
    const doc = await openDocument(fixture('mixed.pdf'), undefined, tools);
    const sizes = [];
    for (let page = 1; page <= 4; page++) {
      const drawn = await doc.draw(page, { scale, maxPixels: maxImagePixels, format: 'png' });
      sizes.push([drawn.width, drawn.height]);
    }
    expect(sizes).toEqual([[1240, 1754], [1650, 1275], [1240, 875], [1240, 1754]]);
    await doc.close();
  });

  it('draws to the cap it is given, keeping the shape', async () => {
    const doc = await openDocument(fixture('text.pdf'), undefined, tools);
    const drawn = await doc.draw(1, { scale, maxPixels: 10_000, format: 'png' });
    expect(drawn.width * drawn.height).toBeLessThanOrEqual(10_000);
    expect(drawn.height / drawn.width).toBeCloseTo(842 / 595, 1);
    await doc.close();
  });

  it('refuses a JPG with no JPG encoder, a format it does not know, a bad scale and a page that does not exist', async () => {
    const plain = { ...tools, canvas: async () => canvasMaker };
    const doc = await openDocument(fixture('text.pdf'), undefined, plain);
    await expect(doc.draw(1, { scale, maxPixels: maxImagePixels, format: 'jpg' })).rejects.toThrow(/JPG encoder/);
    await expect(doc.draw(1, { scale, maxPixels: maxImagePixels, format: 'gif' as 'png' })).rejects.toThrow(/format/);
    await expect(doc.draw(1, { scale: 0, maxPixels: maxImagePixels, format: 'png' })).rejects.toThrow(/scale/);
    await expect(doc.draw(4, { scale, maxPixels: maxImagePixels, format: 'png' })).rejects.toThrow(/No such page/);
    await doc.close();
    await expect(doc.draw(1, { scale, maxPixels: maxImagePixels, format: 'png' })).rejects.toThrow(/closed/);
  });

  it("counts PDF.js's own canvases and the picture's against four times the cap, and lets each go once drawn", async () => {
    // Three nested knockout groups each ask PDF.js for two page-sized canvases: with the picture, seven at once.
    const file = await PDFDocument.create();
    const page = file.addPage([72, 72]);
    const context = file.context;
    let inner = context.register(context.stream('1 0 0 rg 0 0 72 72 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 72, 72] }));
    for (let level = 0; level < 3; level++) {
      inner = context.register(context.stream('/X Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 72, 72], Group: { S: 'Transparency', K: true, I: true }, Resources: { XObject: { X: inner } } }));
    }
    page.node.set(PDFName.of('Resources'), context.obj({ XObject: { X: inner } }));
    page.node.set(PDFName.of('Contents'), context.register(context.stream('/X Do')));
    const bytes = await file.save();
    // Counting what the canvas maker holds: every canvas made is released by the end.
    let live = 0;
    const sizes = new Map<unknown, number>();
    let pixels = 0;
    let peak = 0;
    const counting = {
      ...tools,
      canvas: async () => ({
        ...(await tools.canvas!()) as typeof canvasMaker,
        create(width: number, height: number) {
          live++;
          const pair = canvasMaker.create(width, height);
          sizes.set(pair.canvas, width * height);
          pixels += width * height;
          peak = Math.max(peak, pixels);
          return pair;
        },
        release(canvas: unknown) {
          live--;
          pixels -= sizes.get(canvas) ?? 0;
          sizes.delete(canvas);
          canvasMaker.release(canvas);
        },
      }),
    };
    const doc = await openDocument(bytes.slice(), undefined, counting);
    // The page fits a budget large enough for seven page-sized canvases, and every canvas is let go after.
    const drawn = await doc.draw(1, { scale, maxPixels: 7 * 150 * 150, format: 'png' });
    expect(drawn).toMatchObject({ width: 150, height: 150 });
    expect((await look(drawn.bytes)).ink).toBeGreaterThan(0.9);
    expect(live).toBe(0);
    const failed = await doc.draw(1, { scale, maxPixels: 150 * 150, format: 'png' }).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(CanvasBudgetError);
    // PDF.js does not destroy the canvases a failed drawing held, so the count is forgotten once a drawing settles:
    // the same open document then draws the page again within the larger budget, as a kept thumbnail document would.
    // A budget of exactly what the drawing needs at its peak: leftovers still counted would refuse it.
    const again = await doc.draw(1, { scale, maxPixels: Math.ceil(peak / 4), format: 'png' });
    expect(again).toMatchObject({ width: 150, height: 150 });
    await doc.close();
  });

  it('draws thumbnails as before: inside the box, with annotations drawn as PDF.js draws them by default', async () => {
    const real = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsModule;
    const modes: unknown[] = [];
    const watching: PdfjsModule = {
      AnnotationMode: real.AnnotationMode,
      getDocument(options) {
        const task = real.getDocument(options);
        return {
          destroy: () => task.destroy(),
          promise: task.promise.then((doc) => ({
            numPages: doc.numPages,
            getPage: async (number: number) => {
              const page = await doc.getPage(number);
              return {
                getViewport: (given: { scale: number }) => page.getViewport(given),
                render: (given: Record<string, unknown>) => (modes.push(given.annotationMode), page.render(given)),
                cleanup: () => page.cleanup(),
              };
            },
          })),
        };
      },
    };
    const png = await renderPage(fixture('text.pdf'), 1, box, undefined, { ...tools, pdfjs: async () => watching });
    expect(await look(png)).toMatchObject({ width: 96, height: 136 });
    expect(modes).toEqual([real.AnnotationMode.ENABLE]);
  });
});


describe("reading a page's text (PDF to text)", () => {
  /** Every piece of page `page`, as `text` hands them over, and what it says of refusals. */
  async function piecesOf(doc: Awaited<ReturnType<typeof openDocument>>, page: number) {
    const pieces: TextPiece[] = [];
    const { refused } = await doc.text(page, (chunk) => pieces.push(...chunk));
    return { pieces, refused };
  }

  it("streams text.pdf's lines as plain pieces, with line ends, and no refusal", async () => {
    const doc = await openDocument(fixture('text.pdf'), undefined, tools);
    const { pieces, refused } = await piecesOf(doc, 1);
    expect(refused).toBe(false);
    const text = pieces.map((piece) => piece.str + (piece.eol ? '\n' : '')).join('');
    expect(text).toContain('Ordinary document, page 1\n');
    expect(text).toContain('Line 1 of plain text on page 1, so that the page has words to keep.\n');
    // Nothing of PDF.js's own objects: plain fields of plain types.
    for (const piece of pieces) {
      expect(Object.keys(piece).sort()).toEqual(['eol', 'size', 'str', 'x', 'y']);
      expect([typeof piece.y, typeof piece.size]).toEqual(['number', 'number']);
      expect([typeof piece.str, typeof piece.eol, typeof piece.x]).toEqual(['string', 'boolean', 'number']);
      expect(Number.isFinite(piece.x)).toBe(true);
    }
    await doc.close();
  });

  it('says a page was read after a refused helper-data request, from the first refusal on (chinese-unembedded.pdf)', async () => {
    const alone = await openDocument(fixture('chinese-unembedded.pdf'), undefined, tools);
    const read = await piecesOf(alone, 1);
    expect(read.refused).toBe(true);
    expect(read.pieces.map((piece) => piece.str).join('')).toBe('');
    await alone.close();
    // English on page 1, the Chinese on page 2, English again on page 3: page 1 is not refused, pages 2 and 3 are.
    const doc = await openDocument(await craft([lines('English first'), chinese, lines('English after')]), undefined, tools);
    expect((await piecesOf(doc, 1)).refused).toBe(false);
    expect((await piecesOf(doc, 2)).refused).toBe(true);
    const after = await piecesOf(doc, 3);
    expect(after.refused).toBe(true);
    expect(after.pieces.map((piece) => piece.str).join('')).toBe('English after');
    await doc.close();
  });

  it('leaves drawing, measuring and thumbnails as they were on the same open document', async () => {
    const doc = await openDocument(fixture('text.pdf'), undefined, tools);
    await piecesOf(doc, 1);
    await doc.tidy();
    expect((await look(await doc.render(1, box))).ink).toBeGreaterThan(0.0005);
    const drawn = await doc.draw(2, { scale: 1, maxPixels: maxImagePixels, format: 'png' });
    expect(drawn.width).toBe(595);
    expect((await doc.measure(1)).kind).toBe('box');
    expect((await piecesOf(doc, 3)).pieces.length).toBeGreaterThan(0);
    await doc.close();
    await doc.tidy();
    await expect(doc.text(1, () => {})).rejects.toThrow(/closed/);
  });

  /** A stand-in PDF.js whose one page streams `chunks`, recording what happens to the page and the stream. */
  function standIn(options: { chunks?: unknown[]; noStream?: true; cleanupFails?: true; hang?: true } = {}) {
    const seen = { cleanups: 0, cancelled: 0, documentCleanups: 0 };
    const page = {
      getViewport: () => ({ width: 100, height: 100 }),
      render: () => ({ promise: Promise.resolve() }),
      cleanup: () => {
        seen.cleanups++;
        return true;
      },
      ...(options.noStream
        ? {}
        : {
            streamTextContent: () => {
              const chunks = [...(options.chunks ?? [])];
              return new ReadableStream({
                pull(controller) {
                  if (options.hang) return new Promise<void>(() => {});
                  const next = chunks.shift();
                  if (next === undefined) controller.close();
                  else controller.enqueue(next);
                },
                cancel() {
                  seen.cancelled++;
                },
              });
            },
          }),
    };
    const pdfjs: PdfjsModule = {
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 2,
          getPage: async () => page,
          cleanup: async () => {
            seen.documentCleanups++;
            if (options.cleanupFails) throw new Error('Cleanup refused');
          },
        }),
        destroy: async () => {},
      }),
      AnnotationMode: { ENABLE: 1, ENABLE_STORAGE: 3 },
    };
    const given: EngineTools = { ...tools, pdfjs: async () => pdfjs };
    return { given, seen };
  }

  it('turns items into pieces, skipping marked content and items without text, and lets the page go after each read', async () => {
    const { given, seen } = standIn({
      chunks: [
        { items: [{ str: 'a', hasEOL: true, transform: [1, 0, 0, 1, 12.5, 700], dir: 'ltr' }, { type: 'beginMarkedContent' }, { str: 7 }] },
        { items: 'not a list' },
        { items: [{ str: 'b', transform: [1, 0, 0, 1, Number.NaN, 700], dir: 'rtl' }, { str: 'c' }] },
      ],
    });
    const doc = await openDocument(new Uint8Array([1]), undefined, given);
    const chunks: TextPiece[][] = [];
    await doc.text(1, (pieces) => chunks.push(pieces));
    expect(chunks).toEqual([
      [{ str: 'a', eol: true, x: 12.5, y: 700, size: 1 }],
      [
        { str: 'b', eol: false, x: 0 },
        { str: 'c', eol: false, x: 0 },
      ],
    ]);
    expect(seen.cleanups).toBe(1);
    await doc.text(2, () => {});
    expect(seen.cleanups).toBe(2);
  });

  it('cancels the real PDF.js stream with an Error, so its worker stops and no rejection is left unhandled', async () => {
    // PDF.js's cancel asserts that its reason is an Error before it marks the stream closed and tells its worker; a
    // cancel without one left PDF.js making pieces and later closing a stream that was already closed.
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', record);
    try {
      const bytes = await fanOut({ text: 'Twelve letters) Tj 0 -12 Td (and five more', levels: 3, width: 32 });
      const doc = await openDocument(bytes, undefined, tools);
      let chunks = 0;
      const stop = new Error('Budget');
      await expect(
        doc.text(1, () => {
          if (++chunks === 50) throw stop;
        }),
      ).rejects.toBe(stop);
      await doc.close();
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', record);
    }
  });

  it('cancels the stream when the engine stops taking pieces, and the error goes on', async () => {
    const { given, seen } = standIn({ chunks: [{ items: [{ str: 'a' }] }, { items: [{ str: 'b' }] }] });
    const doc = await openDocument(new Uint8Array([1]), undefined, given);
    const stop = new Error('Budget');
    await expect(doc.text(1, () => { throw stop; })).rejects.toBe(stop);
    expect(seen.cancelled).toBe(1);
    expect(seen.cleanups).toBe(1);
  });

  it('fails with its own sentence when the PDF.js given cannot read text, letting the page go', async () => {
    const { given, seen } = standIn({ noStream: true });
    const doc = await openDocument(new Uint8Array([1]), undefined, given);
    await expect(doc.text(1, () => {})).rejects.toThrow('This PDF.js cannot read text.');
    expect(seen.cleanups).toBe(1);
  });

  it("fails at once when PDF.js's own worker stops while a page is read, never left waiting", async () => {
    const { given, seen } = standIn({ hang: true });
    let stop: (error: Error) => void = () => {};
    const stopped = new Promise<never>((_, reject) => (stop = reject));
    stopped.catch(() => {});
    const guard = <T,>(work: Promise<T>) => Promise.race([work, stopped]);
    const doc = await openDocument(new Uint8Array([1]), undefined, { ...given, pdfjsGuard: async () => guard });
    const reading = doc.text(1, () => {});
    stop(new Error('PDF.js stopped'));
    await expect(reading).rejects.toThrow('PDF.js stopped');
    expect(seen.cleanups).toBe(1);
  });

  it("tidies through the document's cleanup, swallowing its error", async () => {
    const { given, seen } = standIn({ cleanupFails: true });
    const doc = await openDocument(new Uint8Array([1]), undefined, given);
    await doc.tidy();
    await doc.tidy();
    expect(seen.documentCleanups).toBe(2);
  });
});
