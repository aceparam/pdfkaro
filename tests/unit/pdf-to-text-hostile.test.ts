// PDF to text against hostile files (add-pdf-to-text, task 3.3): text bombs stopped by the budget, one line of a great
// many pieces held to the line cap, spaces and empty lines stopped by the work count, PDF.js's document cache tidied,
// and PDF.js stopping, missing or let go. The measurements at the real limits are by hand and recorded in the
// fixtures README.

import { describe, expect, it } from 'vitest';
import type { PdfjsModule, TextPiece } from '../../src/engines/thumbnail';
import { makeRun, TextFile } from '../../src/engines/tools/pdf-to-text';
import type { EngineTools } from '../../src/engines/types';
import { failureKind } from '../../src/workers/worker-core';
import { heldLinePieces, maxTextWork, OutputTooLarge, pieceWork } from '../../src/widget/text-limits';
import { chinese, convert, craft, decode, fanOut, lines } from './text-helpers';
import { tools } from './thumbnail-helpers';

type Seen = { streams: number; cancelled: number; pageCleanups: number; documentCleanups: number; pieces: number; opened: number; destroyed: number };

/** The real PDF.js, wrapped to count text streams started and cancelled, pages let go and document cleanups. */
function watched(): { given: EngineTools; seen: Seen } {
  const seen: Seen = { streams: 0, cancelled: 0, pageCleanups: 0, documentCleanups: 0, pieces: 0, opened: 0, destroyed: 0 };
  const given: EngineTools = {
    ...tools,
    pdfjs: async () => {
      const real = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsModule;
      return {
        ...real,
        getDocument(options: Record<string, unknown>) {
          const task = real.getDocument(options);
          seen.opened++;
          return {
            destroy: () => {
              seen.destroyed++;
              return task.destroy();
            },
            promise: task.promise.then((doc) => ({
              numPages: doc.numPages,
              cleanup: async () => {
                seen.documentCleanups++;
                await doc.cleanup?.();
              },
              getPage: async (number: number) => {
                const page = await doc.getPage(number);
                return {
                  ...page,
                  getViewport: page.getViewport.bind(page),
                  render: page.render.bind(page),
                  cleanup: () => {
                    seen.pageCleanups++;
                    return page.cleanup();
                  },
                  streamTextContent: () => {
                    seen.streams++;
                    const reader = page.streamTextContent!().getReader();
                    return new ReadableStream({
                      async pull(controller) {
                        const { value, done } = await reader.read();
                        if (done) controller.close();
                        else {
                          seen.pieces += Array.isArray(value?.items) ? value.items.length : 0;
                          controller.enqueue(value);
                        }
                      },
                      cancel(reason) {
                        seen.cancelled++;
                        // PDF.js asserts its reason is an Error, as thumbnail.ts gives it.
                        return reader.cancel(reason instanceof Error ? reason : new Error(String(reason)));
                      },
                    });
                  },
                };
              },
            })),
          };
        },
      } as PdfjsModule;
    },
  };
  return { given, seen };
}

describe('text bombs', () => {
  it('stops a small file that draws one text a great many times once the text passes the budget, cancelling PDF.js', async () => {
    // 32,768 draws of two lines (65,536 lines, about 1.6 MB of text) from a file of a few KB; a budget of 512 KiB.
    const bytes = await fanOut({ text: 'Twelve letters) Tj 0 -12 Td (and five more', levels: 3, width: 32 });
    expect(bytes.byteLength).toBeLessThan(10_000);
    const { given, seen } = watched();
    const started = performance.now();
    const error = await makeRun({ maxBytes: 512 * 1024 })([bytes], {}, () => {}, given).catch((caught: unknown) => caught);
    const took = performance.now() - started;
    expect(error).toBeInstanceOf(OutputTooLarge);
    expect((error as OutputTooLarge).limit).toBe(512 * 1024);
    expect(failureKind(error)).toBe('output-too-large');
    expect(seen.cancelled).toBe(1);
    // Stopped part way: far fewer pieces than the file would give.
    expect(seen.pieces).toBeLessThan(65_536);
    expect(took).toBeLessThan(30_000);
  }, 60_000);

  it('counts one line of a great many pieces before it ends, holds it to the line cap, and stops at the budget', async () => {
    // A fan-out of forms drawn at one place: PDF.js gives every draw as a piece of one line, with no line end.
    const bytes = await fanOut({ text: 'abc', levels: 3, width: 48 });
    const { given, seen } = watched();
    const error = await makeRun({ maxBytes: 256 * 1024 })([bytes], {}, () => {}, given).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputTooLarge);
    expect(seen.cancelled).toBe(1);
    // The same line given whole, past the cap: written straight on, in PDF.js's order, with records at the cap.
    const out = new TextFile();
    out.startPage(1);
    const chunk: TextPiece[] = Array.from({ length: 1000 }, (_, index) => ({ str: '\u0628', eol: false, x: index, rtl: true }));
    for (let index = 0; index < 100; index++) out.add(chunk);
    expect(out.counted).toBeLessThanOrEqual(64 * 1024 * 4 + heldLinePieces * 12 + 1024 * 1024);
  }, 60_000);
});

/** A stand-in PDF.js whose every page streams `make(n)` pieces from `chunk(n)`, for the shapes real PDF.js does not give. */
function endless(chunk: () => unknown[], options: { pages?: number } = {}): EngineTools {
  const pdfjs: PdfjsModule = {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: options.pages ?? 1,
        getPage: async () => ({
          getViewport: () => ({ width: 1, height: 1 }),
          render: () => ({ promise: Promise.resolve() }),
          cleanup: () => true,
          streamTextContent: () => new ReadableStream({ pull: (controller) => controller.enqueue({ items: chunk() }) }),
        }),
      }),
      destroy: async () => {},
    }),
    AnnotationMode: { ENABLE: 1, ENABLE_STORAGE: 3 },
  };
  return { ...tools, pdfjs: async () => pdfjs };
}

describe('spaces and empty lines without end', () => {
  // PDF.js 6.5.438 itself drops whitespace-only pieces and lines (measured), so only a different reader gives these;
  // the work count stops them whatever reads the file.
  const spaces = () => Array.from({ length: 1000 }, () => ({ str: '   ', transform: [1, 0, 0, 1, 0, 0] }));
  const emptyLines = () => Array.from({ length: 1000 }, () => ({ str: '', hasEOL: true, transform: [1, 0, 0, 1, 0, 0] }));

  it.each([
    ['spaces', spaces],
    ['empty lines', emptyLines],
  ])('stops endless %s by the work count, with no size named, though tidying keeps the output tiny', async (_, make) => {
    const error = await makeRun({ maxWork: 8 * 1024 * 1024 })([new Uint8Array([1])], {}, () => {}, endless(make)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputTooLarge);
    expect((error as OutputTooLarge).limit).toBeUndefined();
    expect(failureKind(error)).toBe('output-too-large');
  });

  it('stops spaces at the real work limit too, by the work count alone (time recorded)', async () => {
    const started = performance.now();
    const error = await makeRun()([new Uint8Array([1])], {}, () => {}, endless(spaces)).catch((caught: unknown) => caught);
    const took = performance.now() - started;
    expect(error).toBeInstanceOf(OutputTooLarge);
    expect((error as OutputTooLarge).limit).toBeUndefined();
    // About maxTextWork / (3 + 16) pieces; recorded in the fixtures README.
    expect(maxTextWork / (3 + pieceWork)).toBeGreaterThan(1_000_000);
    expect(took).toBeLessThan(120_000);
  }, 180_000);

  it('stops the nearest real case, a letter and a gap without end, read by the real PDF.js', async () => {
    // Wide character spacing: PDF.js gives "a", " ", "b", " " … pieces, half of them spaces.
    const bytes = await fanOut({ text: 'abcdefghij', levels: 3, width: 32, step: [0, 0] });
    const error = await makeRun({ maxWork: 512 * 1024 })([bytes], {}, () => {}, tools).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputTooLarge);
  }, 60_000);
});

describe("PDF.js's document cache and its pages", () => {
  it('tidies every 50 pages, never after the last, and lets each page go once read', async () => {
    const bytes = await craft(Array.from({ length: 120 }, (_, index) => lines(`Page ${index + 1}`)));
    const { given, seen } = watched();
    const run = makeRun();
    const outputs = await run([bytes], {}, () => {}, given);
    expect(outputs).toHaveLength(1);
    expect(seen.documentCleanups).toBe(2);
    expect(seen.pageCleanups).toBe(120);
    expect(seen.streams).toBe(120);
    // 100 pages: tidied at 50 only, as the last page is never followed by a tidy.
    const hundred = watched();
    await run([await craft(Array.from({ length: 100 }, () => lines('x')))], {}, () => {}, hundred.given);
    expect(hundred.seen.documentCleanups).toBe(1);
  }, 60_000);
});

describe('runs of pages (task 2.3)', () => {
  it('opens the document afresh every run of pages, giving the same text as one document', async () => {
    const bytes = await craft(Array.from({ length: 120 }, (_, index) => lines(`Page ${index + 1} words`)));
    const one = watched();
    const whole = await makeRun({}, 50, 10_000)([bytes.slice()], {}, () => {}, one.given);
    expect(one.seen.opened).toBe(1);
    const runs = watched();
    const progress: unknown[] = [];
    const parts = await makeRun({}, 50, 50)([bytes.slice()], {}, (step) => progress.push(step), runs.given);
    // Pages 1–50, 51–100 and 101–120, each in a document of its own, each closed.
    expect(runs.seen.opened).toBe(3);
    expect(runs.seen.destroyed).toBe(3);
    expect(decode(parts[0]!)).toBe(decode(whole[0]!));
    expect(progress).toHaveLength(120);
    expect(progress.at(-1)).toEqual({ stage: 'working', unit: 'page', done: 120, total: 120 });
  }, 60_000);

  it('keeps marking every page from a refusal in an earlier run, as a fresh document has counted none', async () => {
    const bytes = await craft([chinese, ...Array.from({ length: 11 }, (_, index) => lines(`English ${index + 2}`))]);
    const { text } = await convert(bytes, undefined, makeRun({}, 50, 5));
    for (let page = 1; page <= 12; page++) expect(text, `page ${page}`).toContain(`--- Some text on page ${page} may be missing ---`);
    expect(text).toContain('English 12');
  }, 60_000);

  it('closes the run that was open when the budget stops the job in a later run', async () => {
    const bytes = await craft(Array.from({ length: 30 }, (_, index) => lines(`Page ${index + 1} with a line of some length to fill the budget quickly`)));
    const { given, seen } = watched();
    const error = await makeRun({ maxBytes: 2_048 }, 50, 5)([bytes], {}, () => {}, given).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputTooLarge);
    expect(seen.opened).toBeGreaterThan(1);
    expect(seen.destroyed).toBe(seen.opened);
  }, 60_000);

  it('runs 2,000 pages a document by default', async () => {
    const { documentRunPages } = await import('../../src/widget/text-limits');
    expect(documentRunPages).toBe(2_000);
  });
});

describe('PDF.js stopping or missing', () => {
  it('fails the job at once when PDF.js stops while a page is read, never left on "Page n of m"', async () => {
    let stop: (error: Error) => void = () => {};
    const stopped = new Promise<never>((_, reject) => (stop = reject));
    stopped.catch(() => {});
    const guard = <T,>(work: Promise<T>) => Promise.race([work, stopped]);
    const hanging = endless(() => []);
    const pdfjs = (await hanging.pdfjs!()) as PdfjsModule;
    const given: EngineTools = {
      ...hanging,
      pdfjsGuard: async () => guard,
      pdfjs: async () => ({
        ...pdfjs,
        getDocument: () => ({
          promise: Promise.resolve({
            numPages: 3,
            getPage: async () => ({
              getViewport: () => ({ width: 1, height: 1 }),
              render: () => ({ promise: Promise.resolve() }),
              cleanup: () => true,
              streamTextContent: () => new ReadableStream({ pull: () => new Promise<void>(() => {}) }),
            }),
          }),
          destroy: async () => {},
        }),
      }),
    };
    const progress: unknown[] = [];
    const job = makeRun()([new Uint8Array([1])], {}, (step) => progress.push(step), given);
    await new Promise((resolve) => setTimeout(resolve, 20));
    stop(new Error('PDF.js stopped.'));
    await expect(job).rejects.toThrow('PDF.js stopped.');
    expect(progress).toEqual([{ stage: 'working', unit: 'page', done: 1, total: 3 }]);
  });

  it('fails with its own sentence when the PDF.js given cannot read text', async () => {
    const given = endless(() => []);
    const pdfjs = (await given.pdfjs!()) as PdfjsModule;
    const without: EngineTools = {
      ...given,
      pdfjs: async () => ({
        ...pdfjs,
        getDocument: () => ({
          promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getViewport: () => ({ width: 1, height: 1 }), render: () => ({ promise: Promise.resolve() }), cleanup: () => true }) }),
          destroy: async () => {},
        }),
      }),
    };
    await expect(makeRun()([new Uint8Array([1])], {}, () => {}, without)).rejects.toThrow('This PDF.js cannot read text.');
  });

  it('takes one file only', async () => {
    await expect(convert(new Uint8Array(0), undefined, (files, options, onProgress, given) => makeRun()([...files, ...files], options, onProgress, given))).rejects.toThrow(
      'This tool takes one file.',
    );
  });
});
