// Draws the pages of a PDF: as small pictures, for the thumbnails in the list
// of files, and whole, as JPG or PNG pictures (PDF to JPG and PDF to PNG); and
// measures where a page's content is, for Crop PDF (`measure`). All three draw
// through one paint step, so the canvas budget and cleanup rules exist once.
// It also reads a page's text as PDF.js streams it (`text`, PDF to text), handing
// the engine plain pieces only, never PDF.js's own objects.
// Shared by every tool, like inspect.ts. It keeps the engine rules: PDF.js, a
// canvas maker, PDF.js's helper data and the guard against a stopped PDF.js
// worker all come in through `tools`, so it uses no page and makes no request,
// and a Node test can run it. PDF.js itself is never imported here, not even
// for its constants: they are read from the module `tools` gives.

import type { EngineTools } from './types';

/** A canvas and its 2D context, whatever kind of canvas the caller makes. */
type CanvasAndContext = { canvas: unknown; context: unknown };

/** How the worker (OffscreenCanvas) or a Node test makes canvases and encodes them. */
export type CanvasMaker = {
  create(width: number, height: number): CanvasAndContext;
  resize(canvas: unknown, width: number, height: number): void;
  release(canvas: unknown): void;
  /** Encodes the canvas as PNG bytes. */
  png(canvas: unknown): Promise<Uint8Array>;
  /** Encodes the canvas as JPG bytes at `quality`, from 0 to 1. The worker's maker has it; a tool that saves JPGs needs it. */
  jpeg?(canvas: unknown, quality: number): Promise<Uint8Array>;
  /** The RGBA pixels of a rectangle of the canvas. The worker's maker has it; measuring a page (Crop PDF) needs it. */
  pixels?(canvas: unknown, x: number, y: number, width: number, height: number): Uint8ClampedArray;
};

/** A canvas maker that can encode JPGs, as the worker gives it (Compress PDF, PDF to JPG). */
export type JpegCanvasMaker = CanvasMaker & { jpeg(canvas: unknown, quality: number): Promise<Uint8Array> };

/** Races a drawing against PDF.js's own worker stopping, so a drawing in progress fails when it does. */
export type PdfjsGuard = <T>(drawing: Promise<T>) => Promise<T>;

/** PDF.js's helper data from memory, the same fixed set for every file. */
export type HelperData = {
  font(name: string): Uint8Array | undefined;
  decoder(name: string): Uint8Array | undefined;
};

/** A page's viewport: its size at a scale, turned, and the way back from its pixels to the page's own units. */
export type PdfjsViewport = { width: number; height: number; convertToPdfPoint?(x: number, y: number): number[] };

/** The parts of PDF.js used here. Exported for the tests' stand-ins. */
export type PdfjsModule = {
  getDocument(options: Record<string, unknown>): {
    promise: Promise<{
      numPages: number;
      getPage(page: number): Promise<{
        getViewport(options: { scale: number }): PdfjsViewport;
        render(options: Record<string, unknown>): { promise: Promise<void> };
        /** Lets go of the page's decoded pictures and drawing steps once nothing is drawing it. */
        cleanup(): boolean;
        /** The box shown, its turn and its user unit, as PDF.js reads them. Measuring a page needs them; the tests' stand-ins may leave them out. */
        view?: number[];
        rotate?: number;
        userUnit?: number;
        /** The page's annotations, each with its box in the page's units and its flags. Measuring a page needs it. */
        getAnnotations?(options: { intent: string }): Promise<{ subtype?: unknown; rect?: unknown; annotationFlags?: unknown }[]>;
        /** The page's text, in chunks of items, as PDF.js reads it from the drawing. Reading text needs it; the tests' stand-ins may leave it out. */
        streamTextContent?(): ReadableStream<{ items?: unknown }>;
        /** The page's object number and generation, as PDF.js found it. The page-tree comparison needs it; the tests' stand-ins may leave it out. */
        ref?: { num: number; gen: number } | null;
      }>;
      /** Clears PDF.js's document-wide cache of fonts and other shared objects (`tidy`). The tests' stand-ins may leave it out. */
      cleanup?(): Promise<void>;
      /** The file's bytes as PDF.js holds them, a copy (`data`). The tests' stand-ins may leave it out. */
      getData?(): Promise<Uint8Array>;
      /** The file's layers, asked for once while opening. The tests' stand-ins may leave it out. */
      getOptionalContentConfig?(): Promise<unknown>;
    }>;
    destroy(): Promise<void>;
  };
  /** How annotations are drawn. Read from the loaded module, never imported, so PDF.js stays out of every engine's file. */
  AnnotationMode: { ENABLE: number; ENABLE_STORAGE: number };
};

/**
 * The largest image inside a PDF that is decoded, and the largest picture of a whole page
 * that is drawn, in pixels: Safari's canvas limit. 4096 by 4096 for a square page.
 */
export const maxImagePixels = 16 * 1024 * 1024;

/** The live canvases one drawing may hold at once, PDF.js's own included, as a multiple of its largest picture. */
export const canvasBudgetPages = 4;

/** The options passed to PDF.js, apart from the file and the factories. Exported for the unit test. */
export const safeOptions = {
  enableXfa: false,
  // Glyphs are drawn as shapes, so no font is installed in the browser.
  disableFontFace: true,
  useSystemFonts: false,
  // PDF.js asks our factory for its helper data instead of fetching it.
  useWorkerFetch: false,
  // No address to fetch from: character maps, fonts and colour profiles have
  // none. A decoder's JavaScript fallback is loaded from wasmUrl outside the
  // factory, so wasmUrl is an address that is not on the network, which makes
  // that load fail inside the browser. PDF.js needs it to end in "/".
  wasmUrl: 'data:,/',
  maxImageSize: maxImagePixels,
  // No warning that might name a font from the file reaches the console.
  verbosity: 0,
} as const;

async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the thumbnail.`);
  return (await make()) as T;
}

/** The most pixels a page is drawn at to measure it (Crop PDF). */
export const measurePixels = 4_000_000;

/**
 * The most pixels a page preview may have (add-page-placement, design decision 5): its PDF.js canvas budget is four
 * times this, not four times `maxImagePixels`, on a drawing the visitor never asked for by pressing a button. The same
 * number as the worker's `previewLimits.pixels` (a test checks the two agree).
 */
export const previewPixels = 4_000_000;

/** A page whose longer shown side is under this many points is measured at this many pixels on that side, not one a point. */
export const smallPageSide = 288;

/** A pixel is ink when any of its red, green and blue is below this, of 255. */
export const whiteFrom = 240;

/** Rows or columns read at once while looking inward from an edge for ink. */
export const measureStrip = 16;

/** More annotations than this on one page, and it is not measured. */
export const maxMeasuredAnnotations = 10_000;

/** A box in a page's own units, normalised: [left, bottom, right, top]. */
export type Box = [number, number, number, number];

/** What PDF.js reads of where a page is shown: its box, its turn and its user unit. */
export type Shown = { view: Box; rotate: number; userUnit: number };

/**
 * Where a page's content is, in the page's own unturned units (before its user unit): a box with what PDF.js
 * read of where the page is shown; blank, with nothing drawn and no annotation a reader shows; or not safe to
 * measure, with the error when its drawing threw (the caller decides whether that error ends the job).
 */
export type Measured =
  | { kind: 'box'; box: Box; shown: Shown }
  | { kind: 'blank'; shown: Shown }
  /** `refused`: a helper-data request of this document has been refused, so no later page is safe either. */
  | { kind: 'unsafe'; refused?: true; error?: unknown };

/** How to draw a whole page: at `scale` (1 is 72 pixels to the inch), at most `maxPixels`, as JPG or PNG. */
export type DrawOptions = {
  scale: number;
  maxPixels: number;
  format: 'jpg' | 'png';
  quality?: number;
  /** Changes the drawn page before it is saved as a picture, on its canvas and at its size (Redact PDF's black boxes). */
  over?: (made: CanvasAndContext, size: { width: number; height: number }) => void;
};

/** A drawn page: the picture's bytes and its size in pixels. */
export type Drawn = { bytes: Uint8Array; width: number; height: number };

/**
 * One piece of a page's text, as PDF.js reads it: its letters, whether a line ends after it, and where it starts across
 * the page (the first number of its transform, 0 when not finite). PDF.js's own direction is not kept: PDF to text
 * decides a line's direction from its letters. `size` is the letters' height and `y` the line's place measured up the
 * page, square to the way the text runs, so a turned page's lines measure the same; both only when PDF.js gave a whole
 * transform (PDF to Markdown).
 */
export type TextPiece = { str: string; eol: boolean; x: number; y?: number; size?: number };

/** A piece's letter height and its place across the lines, from its transform, or nothing when it gives none. */
function placeOf(transform: unknown): { y?: number; size?: number } {
  if (!Array.isArray(transform) || transform.length < 6 || !transform.every((value) => typeof value === 'number' && Number.isFinite(value))) return {};
  const [, , c, d, e, f] = transform as number[];
  const size = Math.hypot(c!, d!);
  if (!(size > 0) || !Number.isFinite(size)) return {};
  const y = (e! * c! + f! * d!) / size;
  return Number.isFinite(y) ? { y, size } : {};
}

/** An open PDF, kept so that several pages can be drawn without reading the file again. */
export type OpenDocument = {
  pages: number;
  /** Draws page `page` (1-based) to fit inside `box`, keeping its shape, as PNG bytes. */
  render(page: number, box: { width: number; height: number }): Promise<Uint8Array>;
  /**
   * Page `page`'s size as shown, in points: PDF.js's viewport at scale 1, so after its crop box, user unit and turn. No
   * drawing. Read once per page and kept, so a page whose drawing later passes PDF.js's bounds keeps its size.
   */
  size(page: number): Promise<{ width: number; height: number }>;
  /**
   * Draws page `page` to fit inside `box`, as a thumbnail is drawn, at most `previewPixels`, with PDF.js's canvases held
   * to four times that (add-page-placement).
   */
  preview(page: number, box: { width: number; height: number }): Promise<Uint8Array>;
  /**
   * Draws page `page` (1-based) whole, as it shows in a PDF reader: turned by its `/Rotate`, on white,
   * with form fields drawn with their values and other annotations as their appearances show them.
   */
  draw(page: number, options: DrawOptions): Promise<Drawn>;
  /**
   * Where page `page` (1-based)'s content is: what is drawn and not white, as a reader shows it, with form values,
   * and the boxes of the annotations a reader shows. Unsafe from the first refused helper-data request of this
   * document on (text PDF.js could not draw must never be cut off), when the drawing does not cover the whole page,
   * when it has too many annotations, and when its drawing throws. Needs the canvas maker's `pixels`.
   */
  measure(page: number): Promise<Measured>;
  /**
   * Reads page `page` (1-based)'s text as PDF.js streams it, handing each chunk's pieces to `take`, and lets go of the
   * page after. When `take` throws (the engine's budget), PDF.js's stream is cancelled and the error goes on.
   * `refused` is true when any helper-data request of this document has been refused by the time the page is read:
   * from the first refusal on, PDF.js may leave a font's text out on every later page without asking again.
   */
  text(page: number, take: (pieces: TextPiece[]) => void): Promise<{ refused: boolean }>;
  /**
   * Clears PDF.js's document-wide cache of fonts and other shared objects, which letting go of each page does not.
   * Call it between pages, never while one is being read or drawn. A failure is swallowed: it is only tidying.
   */
  tidy(): Promise<void>;
  /**
   * A copy of the file's bytes, as PDF.js holds them: for opening the file again once PDF.js has taken over the bytes it
   * was given (PDF to text's runs of pages).
   */
  data(): Promise<Uint8Array>;
  /**
   * Page `page` (1-based)'s object as PDF.js found it, `N G R` with its generation, so the worker can compare it with
   * the page qpdf's walk found for that number (fix-page-tree-counts, design decision 5). Throws when PDF.js gives none.
   */
  pageRef(page: number): Promise<string>;
  /**
   * Hands page `page` (1-based) to a step that reads how it is made up (page-parts.ts, PDF to Word, Excel and PowerPoint),
   * within PDF.js's bounds, and lets go of the page after.
   */
  study<T>(page: number, step: (pdfPage: unknown, guard: PdfjsGuard) => Promise<T>): Promise<T>;
  /** Draws a page as `draw` does and hands its canvas over, some drawing steps left out where `keep` says so. */
  paint<T>(page: number, options: { scale: number; maxPixels: number; keep?: (index: number, steps: unknown) => boolean }, take: (made: CanvasAndContext, size: { width: number; height: number }) => Promise<T>): Promise<T>;
  /** Closes the document and lets go of its copy of the file. Safe to call twice. */
  close(): Promise<void>;
};

/**
 * The picture's size for a page whose viewport at the asked scale is `width` by `height`:
 * scaled down, keeping its shape, to at most `maxPixels`, each side whole and at least 1.
 * Exported for the unit test.
 */
export function pictureSize(width: number, height: number, maxPixels: number): { width: number; height: number; shrink: number } {
  if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) throw new Error('The page has no size.');
  const shrink = width * height > maxPixels ? Math.sqrt(maxPixels / (width * height)) : 1;
  let w = Math.max(1, Math.round(width * shrink));
  let h = Math.max(1, Math.round(height * shrink));
  // Rounding both sides up can pass the cap by a few pixels; rounding down never does, short of a side of 1.
  if (w * h > maxPixels) {
    w = Math.max(1, Math.floor(width * shrink));
    h = Math.max(1, Math.floor(height * shrink));
  }
  // A page so thin that its narrow side is held at 1: the long side gives way, so the shape is not kept. Intended:
  // the cap matters more than the shape of a page no reader could show.
  if (w * h > maxPixels) {
    if (w === 1) h = maxPixels;
    else w = maxPixels;
  }
  return { width: w, height: h, shrink };
}

/**
 * A page past PDF.js's bounds for one drawing (add-thumbnail-cap; scripts/pdfjs-guard.mjs): known to the worker by its
 * name, as content.ts's is, and reported as `page-too-large`. A commented copy of content.ts's class, with the same name
 * and message: importing content.ts here would add its built file to every PDF page's files fetched after a pick. It
 * differs only in also allowing no page, for a file whose opening passed a bound (before any page was asked for).
 */
export class PageTooLarge extends Error {
  override name = 'PageTooLarge';
  readonly page: number | undefined;
  constructor(page?: number) {
    if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) throw new Error('A page number must be a whole number from 1 up.');
    super('A page has too much drawing on it to work on here.');
    this.page = page;
  }
}

/** Thrown when a document is opened while another this step opened is not yet closed (one document at a time). */
const oneDocumentSentence = 'Another document is still open in PDF.js.';

/**
 * The PDF.js modules with a document this step opened and has not yet closed. PDF.js's bounds keep one document count
 * in its worker, made afresh when a document is opened, so a second document open at once would start the first one's
 * count again. A tool worker has one PDF.js module and one PDF.js worker; every caller opens one document at a time,
 * and this holds them to it. In a Node test, PDF.js's fake workers share one count too, so the same rule applies there.
 */
const documentOpen = new WeakSet<object>();

/** Thrown when one drawing would hold more canvas than its budget. Exported for the unit test. */
export class CanvasBudgetError extends Error {
  override name = 'CanvasBudgetError';
  constructor() {
    super('The page needs more canvas than one drawing may hold.');
  }
}

/** Counts the pixels of every live canvas of one document, and refuses past the limit of the drawing in progress. */
function canvasBudget() {
  const live = new Map<unknown, number>();
  let total = 0;
  let limit = canvasBudgetPages * maxImagePixels;
  const settle = (canvas: unknown, pixels: number) => {
    const before = live.get(canvas) ?? 0;
    if (total - before + pixels > limit) throw new CanvasBudgetError();
    total += pixels - before;
    live.set(canvas, pixels);
  };
  return {
    /** Sets the limit for the drawing about to start, from its largest picture. */
    limitTo(maxPixels: number) {
      limit = canvasBudgetPages * maxPixels;
    },
    /** Counts a canvas made or resized; throws, counting nothing, if that would pass the limit. */
    take: settle,
    /** Lets go of a canvas. */
    give(canvas: unknown) {
      total -= live.get(canvas) ?? 0;
      live.delete(canvas);
    },
    /**
     * Forgets every canvas counted, once a drawing has settled. PDF.js does not destroy every canvas it
     * makes: it empties its cache of image masks at the end of a drawing without telling the factory, and
     * a drawing that fails part way leaves its temporary canvases behind. None of them is drawn on again.
     */
    forgetAll() {
      live.clear();
      total = 0;
    },
    /** The pixels counted, given back for a canvas whose resize failed. */
    pixelsOf(canvas: unknown) {
      return live.get(canvas);
    },
    get total() {
      return total;
    },
  };
}

/**
 * Opens a PDF for drawing. `file` is handed to PDF.js, which takes it over:
 * the caller must not use it after. Close the result when done with it.
 */
export async function openDocument(file: Uint8Array, password: string | undefined, tools: EngineTools, more?: { fontExtraProperties: true }): Promise<OpenDocument> {
  const pdfjs = await need<PdfjsModule>(tools, 'pdfjs');
  if (documentOpen.has(pdfjs)) throw new Error(oneDocumentSentence);
  documentOpen.add(pdfjs);
  try {
    return await openOne(pdfjs, file, password, tools, more);
  } catch (error) {
    documentOpen.delete(pdfjs);
    throw error;
  }
}

async function openOne(pdfjs: PdfjsModule, file: Uint8Array, password: string | undefined, tools: EngineTools, more?: object): Promise<OpenDocument> {
  // The guard is given by the worker; a Node test may leave it out, and then nothing is raced.
  const guard: PdfjsGuard = tools.pdfjsGuard ? await need<PdfjsGuard>(tools, 'pdfjsGuard') : (drawing) => drawing;
  const canvases = await need<CanvasMaker>(tools, 'canvas');
  const data = await need<HelperData>(tools, 'pdfjsData');
  // Every live canvas of this document, PDF.js's own temporary ones for transparency and soft masks
  // included, and each drawing's own picture: so one page can never take gigabytes.
  const budget = canvasBudget();
  // Every helper-data request refused (a character map, which is never shipped, or anything else not in the set).
  let refused = 0;
  // Every time PDF.js's bounds were passed (scripts/pdfjs-guard.mjs): its worker says so once a drawing, through a
  // helper-data request of its own kind that asks for no data. Counted apart from refusals: it is not missing data.
  let limited = 0;

  // PDF.js makes these with `new`, with options it chooses; ours ignore them.
  class CanvasFactory {
    create(width: number, height: number) {
      if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
      const pixels = width * height;
      // Counted under a key of its own first, so a refusal makes no canvas at all.
      const key = {};
      budget.take(key, pixels);
      try {
        const pair = canvases.create(width, height);
        budget.give(key);
        budget.take(pair.canvas, pixels);
        return pair;
      } catch (error) {
        budget.give(key);
        throw error;
      }
    }
    reset(pair: CanvasAndContext, width: number, height: number) {
      if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
      const before = budget.pixelsOf(pair.canvas);
      budget.take(pair.canvas, width * height);
      try {
        canvases.resize(pair.canvas, width, height);
      } catch (error) {
        // The canvas keeps its old size, so it keeps its old count.
        if (before === undefined) budget.give(pair.canvas);
        else budget.take(pair.canvas, before);
        throw error;
      }
    }
    destroy(pair: CanvasAndContext) {
      canvases.release(pair.canvas);
      budget.give(pair.canvas);
      pair.canvas = null;
      pair.context = null;
    }
    getNoAlphaContext(canvas: { getContext(kind: '2d', options: object): unknown }) {
      return canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    }
  }

  // Filters serve a few rare effects; a thumbnail does without them.
  class FilterFactory {
    addFilter() {
      return 'none';
    }
    addHCMFilter() {
      return 'none';
    }
    addAlphaFilter() {
      return 'none';
    }
    addLuminosityFilter() {
      return 'none';
    }
    addKnockoutFilter() {
      return 'none';
    }
    addHighlightHCMFilter() {
      return 'none';
    }
    addSelectionHCMFilter() {
      return 'none';
    }
    addSelectionFilter() {
      return 'none';
    }
    createSelectionStyle() {
      return null;
    }
    destroy() {}
  }

  // Fonts and decoders from the fixed set in memory. Character maps are never
  // shipped; PDF.js leaves such text out when this refuses one.
  class BinaryDataFactory {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      if (kind === 'pdfkaroLimit') {
        limited++;
        return new Uint8Array(0);
      }
      const found = kind === 'standardFontDataUrl' ? data.font(filename) : kind === 'wasmUrl' ? data.decoder(filename) : undefined;
      if (!found) {
        refused++;
        throw new Error(`No ${kind} data for this file.`);
      }
      return found;
    }
  }

  const task = pdfjs.getDocument({
    ...safeOptions,
    ...more,
    // PDF.js takes ownership of these bytes. They are the worker's own copy, read for this call, so no further copy is made.
    data: file,
    password,
    CanvasFactory,
    FilterFactory,
    BinaryDataFactory,
  });
  let closed = false;
  // Closing waits for PDF.js's worker to answer, so it is raced too: a stopped worker never answers. The document counts
  // as closed once PDF.js has destroyed it or the race has given up on it, and only then may another be opened.
  const close = async () => {
    if (closed) return;
    closed = true;
    try {
      await guard(task.destroy());
    } finally {
      documentOpen.delete(pdfjs);
    }
  };
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await guard(task.promise);
  } catch (error) {
    await close().catch(() => {});
    throw limited > 0 ? new PageTooLarge() : error;
  }
  // A bound passed while opening, even one PDF.js recovered from: the file is too large to draw.
  if (limited > 0) {
    await close().catch(() => {});
    throw new PageTooLarge();
  }
  // The layers, asked for now as part of opening. PDF.js's page side asks for them once a document and keeps the
  // answer, a refusal kept as "no layers", so every later drawing would show every hidden layer with no new signal. A
  // layer list past the bounds therefore refuses the opening, like the rest of the file's structure.
  if (doc.getOptionalContentConfig) {
    try {
      await guard(doc.getOptionalContentConfig());
    } catch (error) {
      await close().catch(() => {});
      throw limited > 0 ? new PageTooLarge() : error;
    }
    if (limited > 0) {
      await close().catch(() => {});
      throw new PageTooLarge();
    }
  }

  /**
   * The pages a step passed PDF.js's bounds on, in this document. Each is refused again without asking PDF.js: what
   * PDF.js kept of that page from the refused step (a failed page lookup, which it gives again with no new work and so no
   * new signal, or anything else it keeps for a page) must never be drawn or measured as if it were the whole page.
   */
  const tooLarge = new Set<number>();

  /** Each page's size as shown, once read: kept so a page refused later still has its size (add-page-placement). */
  const sizes = new Map<number, { width: number; height: number }>();
  /** Notes a page's size as shown, from its viewport at scale 1. */
  const noteSize = (page: number, natural: PdfjsViewport) => {
    if (!sizes.has(page) && Number.isFinite(natural.width) && Number.isFinite(natural.height)) sizes.set(page, { width: natural.width, height: natural.height });
  };

  /** The page, after the checks every drawing makes. Finding a page that passes PDF.js's bounds refuses that page. */
  const pageOf = async (page: number) => {
    if (closed) throw new Error('The document is closed.');
    if (!Number.isInteger(page) || page < 1 || page > doc.numPages) throw new Error('No such page.');
    if (tooLarge.has(page)) throw new PageTooLarge(page);
    const before = limited;
    try {
      return await guard(doc.getPage(page));
    } catch (error) {
      if (limited === before) throw error;
      tooLarge.add(page);
      throw new PageTooLarge(page);
    }
  };

  /**
   * Runs one step of page `page` and throws `PageTooLarge` with that page when PDF.js's bounds were passed during it,
   * whether PDF.js then failed or swallowed its error and finished (it ignores errors inside a drawing).
   */
  async function bounded<T>(page: number, step: () => Promise<T>): Promise<T> {
    const before = limited;
    let value: T;
    try {
      value = await step();
    } catch (error) {
      if (limited > before) tooLarge.add(page);
      if (limited > before && !(error instanceof PageTooLarge)) throw new PageTooLarge(page);
      throw error;
    }
    if (limited > before) {
      tooLarge.add(page);
      throw new PageTooLarge(page);
    }
    return value;
  }

  /**
   * The one paint step: draws the page at `scale`, held to `maxPixels`, on white, onto a canvas counted by the
   * budget, hands it to `take`, and then lets go of the canvas, every canvas counted for this drawing and the page's
   * decoded pictures and drawing steps, whatever happens.
   */
  async function paint<T>(
    pdfPage: Awaited<ReturnType<typeof pageOf>>,
    scale: number,
    maxPixels: number,
    annotationMode: number,
    take: (made: CanvasAndContext, size: { width: number; height: number }, viewport: PdfjsViewport) => Promise<T>,
    operationsFilter?: unknown,
  ): Promise<T> {
    if (!Number.isInteger(maxPixels) || maxPixels < 1) throw new Error('The picture has no size.');
    const asked = pdfPage.getViewport({ scale });
    const size = pictureSize(asked.width, asked.height, maxPixels);
    // The viewport at the final scale, so the page fills the picture; it carries the page's /Rotate.
    const viewport = size.shrink === 1 ? asked : pdfPage.getViewport({ scale: scale * size.shrink });
    budget.limitTo(maxPixels);
    // The picture's own canvas is counted under a key of its own, from before it is made.
    const own = {};
    let made: CanvasAndContext | undefined;
    try {
      budget.take(own, size.width * size.height);
      made = canvases.create(size.width, size.height);
      await guard(pdfPage.render({ canvas: made.canvas, canvasContext: made.context, viewport, background: '#ffffff', annotationMode, ...(operationsFilter ? { operationsFilter } : {}) }).promise);
      return await take(made, { width: size.width, height: size.height }, viewport);
    } finally {
      // The picture's canvas is let go, then the page's decoded pictures and drawing steps, before the next page.
      // Every canvas counted for this drawing is forgotten, PDF.js's cached masks and a failed drawing's leftovers
      // included, so the count starts again from nothing for the next page or thumbnail.
      if (made) canvases.release(made.canvas);
      budget.give(own);
      budget.forgetAll();
      pdfPage.cleanup();
    }
  }

  function drawPage(
    pdfPage: Awaited<ReturnType<typeof pageOf>>,
    scale: number,
    { maxPixels, format, quality, over, annotationMode }: Omit<DrawOptions, 'scale'> & { annotationMode: number },
  ): Promise<Drawn> {
    return paint(pdfPage, scale, maxPixels, annotationMode, async (made, size) => {
      over?.(made, size);
      let bytes: Uint8Array;
      if (format === 'png') bytes = await canvases.png(made.canvas);
      else if (canvases.jpeg) bytes = await canvases.jpeg(made.canvas, quality ?? 0.85);
      else throw new Error('No JPG encoder was given.');
      return { bytes, width: size.width, height: size.height };
    });
  }

  /** What PDF.js reads of where the page is shown, or null when it gives no usable box, turn or user unit. */
  function shownOf(pdfPage: Awaited<ReturnType<typeof pageOf>>): Shown | null {
    const view = boxFrom(pdfPage.view);
    const rotate = pdfPage.rotate;
    const userUnit = pdfPage.userUnit ?? 1;
    if (!view || typeof rotate !== 'number' || !Number.isFinite(rotate) || !(userUnit > 0) || !Number.isFinite(userUnit)) return null;
    return { view, rotate, userUnit };
  }

  async function measurePage(page: number): Promise<Measured> {
    const pixels = canvases.pixels;
    if (!pixels) throw new Error('No pixel reader was given.');
    // From the first refusal on, a font or map PDF.js could not load may be used on any later page, undrawn.
    if (refused > 0) return { kind: 'unsafe', refused: true };
    // A page past PDF.js's bounds is left as it is, that page only: unlike a refusal, it says nothing of later pages.
    if (tooLarge.has(page)) return { kind: 'unsafe' };
    const before = limited;
    let pdfPage: Awaited<ReturnType<typeof pageOf>> | undefined;
    let ink: Box | null | 'unsafe';
    let annotations: Awaited<ReturnType<NonNullable<NonNullable<typeof pdfPage>['getAnnotations']>>>;
    let shown: Shown | null;
    // Everything that reads the page is inside the try: an error on one page leaves that page as it is. The caller
    // decides whether the error ends the job (PDF.js stopping, memory running out).
    try {
      pdfPage = await pageOf(page);
      shown = shownOf(pdfPage);
      if (!shown || !pdfPage.getAnnotations) {
        pdfPage.cleanup();
        return { kind: 'unsafe' };
      }
      annotations = await guard(pdfPage.getAnnotations({ intent: 'display' }));
      // Too many to count: not drawn at all.
      if (annotations.length > maxMeasuredAnnotations) {
        pdfPage.cleanup();
        return { kind: 'unsafe' };
      }
      const natural = pdfPage.getViewport({ scale: 1 });
      const longer = Math.max(natural.width, natural.height);
      const scale = longer > 0 && longer < smallPageSide ? smallPageSide / longer : 1;
      ink = await paint(pdfPage, scale, measurePixels, pdfjs.AnnotationMode.ENABLE_STORAGE, async (made, size, viewport) => {
        // A page so thin that the picture gave way at the cap does not show all of the page: not measured.
        if (Math.abs(viewport.width - size.width) > 1 || Math.abs(viewport.height - size.height) > 1) return 'unsafe' as const;
        if (!viewport.convertToPdfPoint) return 'unsafe' as const;
        const found = inkPixels(size.width, size.height, (x, y, w, h) => pixels(made.canvas, x, y, w, h));
        if (!found) return null;
        const corners = [
          [found[0], found[1]],
          [found[2], found[1]],
          [found[0], found[3]],
          [found[2], found[3]],
        ].map(([x, y]) => viewport.convertToPdfPoint!(x!, y!));
        return boxAround(corners) ?? ('unsafe' as const);
      });
    } catch (error) {
      pdfPage?.cleanup();
      if (limited > before) {
        tooLarge.add(page);
        return { kind: 'unsafe' };
      }
      return { kind: 'unsafe', error };
    }
    if (limited > before) {
      tooLarge.add(page);
      return { kind: 'unsafe' };
    }
    // Counted after the drawing: a request refused while drawing this page makes this page unsafe too.
    if (refused > 0) return { kind: 'unsafe', refused: true };
    if (ink === 'unsafe') return { kind: 'unsafe' };
    let box: Box | null = ink;
    for (const annotation of annotations) {
      if (annotation.subtype === 'Popup') continue;
      const flags = typeof annotation.annotationFlags === 'number' ? annotation.annotationFlags : 0;
      // Hidden (bit 2) or no-view (bit 6): a reader does not show it.
      if (flags & 2 || flags & 32) continue;
      const rect = boxFrom(annotation.rect);
      const clipped = rect ? intersect(rect, shown.view) : null;
      if (clipped) box = box ? union(box, clipped) : clipped;
    }
    if (!box) return { kind: 'blank', shown };
    return { kind: 'box', box, shown };
  }

  function readText(page: number, take: (pieces: TextPiece[]) => void): Promise<{ refused: boolean }> {
    return bounded(page, () => readPageText(page, take));
  }

  async function readPageText(page: number, take: (pieces: TextPiece[]) => void): Promise<{ refused: boolean }> {
    const pdfPage = await pageOf(page);
    try {
      if (!pdfPage.streamTextContent) throw new Error('This PDF.js cannot read text.');
      // PDF.js's defaults: its own normalising on, no marked content, so every item is a piece of text.
      const reader = pdfPage.streamTextContent().getReader();
      try {
        for (;;) {
          const { value, done } = await guard(reader.read());
          if (done) break;
          const items = value?.items;
          if (!Array.isArray(items)) continue;
          const pieces: TextPiece[] = [];
          for (const item of items as { str?: unknown; hasEOL?: unknown; transform?: unknown }[]) {
            // Marked-content items, and anything else, have no letters.
            if (typeof item?.str !== 'string') continue;
            const transform = item.transform;
            const x = Array.isArray(transform) && typeof transform[4] === 'number' && Number.isFinite(transform[4]) ? transform[4] : 0;
            pieces.push({ str: item.str, eol: item.hasEOL === true, x, ...placeOf(transform) });
          }
          if (pieces.length > 0) take(pieces);
        }
      } catch (error) {
        // PDF.js stops making pieces for this page. Its answer is not waited for: when its worker has already made the
        // page's last piece, PDF.js never answers, and the job would wait for ever.
        // PDF.js's cancel asserts its reason is an Error before it marks the stream closed and tells its worker: without
        // one, its worker went on and later closed a stream already closed, an unhandled rejection.
        void reader.cancel(new Error('The text is no longer read.')).catch(() => {});
        throw error;
      }
    } finally {
      pdfPage.cleanup();
    }
    return { refused: refused > 0 };
  }

  return {
    pages: doc.numPages,
    close,
    text: readText,
    async tidy() {
      if (closed || !doc.cleanup) return;
      await guard(doc.cleanup()).catch(() => {});
    },
    async data() {
      if (closed) throw new Error('The document is closed.');
      if (!doc.getData) throw new Error('This PDF.js cannot give the file back.');
      const bytes = await guard(doc.getData());
      if (!(bytes instanceof Uint8Array)) throw new Error('This PDF.js cannot give the file back.');
      return bytes;
    },
    // A thumbnail past PDF.js's bounds throws, so it gives no picture, as any failed thumbnail.
    render: (page, box) =>
      bounded(page, async () => {
        const pdfPage = await pageOf(page);
        const natural = pdfPage.getViewport({ scale: 1 });
        noteSize(page, natural);
        const scale = Math.min(box.width / natural.width, box.height / natural.height);
        // Thumbnails keep the way PDF.js draws annotations by default.
        return (await drawPage(pdfPage, scale, { maxPixels: maxImagePixels, format: 'png', annotationMode: pdfjs.AnnotationMode.ENABLE })).bytes;
      }),
    pageRef: (page) =>
      bounded(page, async () => {
        const ref = (await pageOf(page)).ref;
        if (!ref || !Number.isSafeInteger(ref.num) || !Number.isSafeInteger(ref.gen) || ref.num < 1 || ref.gen < 0) throw new Error('The page has no object.');
        return `${ref.num} ${ref.gen} R`;
      }),
    async size(page) {
      const known = sizes.get(page);
      if (known && !closed) return { ...known };
      return bounded(page, async () => {
        const pdfPage = await pageOf(page);
        noteSize(page, pdfPage.getViewport({ scale: 1 }));
        const size = sizes.get(page);
        if (!size) throw new Error('The page has no size.');
        return { ...size };
      });
    },
    // A preview past PDF.js's bounds throws, as a thumbnail does; its canvases are held to four times its own pixels.
    preview: (page, box) =>
      bounded(page, async () => {
        const pdfPage = await pageOf(page);
        const natural = pdfPage.getViewport({ scale: 1 });
        noteSize(page, natural);
        const scale = Math.min(box.width / natural.width, box.height / natural.height);
        return (await drawPage(pdfPage, scale, { maxPixels: previewPixels, format: 'png', annotationMode: pdfjs.AnnotationMode.ENABLE })).bytes;
      }),
    async draw(page, options) {
      if (options.format !== 'jpg' && options.format !== 'png') throw new Error('The picture format is not valid.');
      if (!(options.scale > 0) || !Number.isFinite(options.scale)) throw new Error('The scale is not valid.');
      return bounded(page, async () => {
        const pdfPage = await pageOf(page);
        // Form fields with their values, from the document's own storage, and other annotations as their appearances show them.
        return drawPage(pdfPage, options.scale, { ...options, annotationMode: pdfjs.AnnotationMode.ENABLE_STORAGE });
      });
    },
    measure: measurePage,
    study: (page, step) =>
      bounded(page, async () => {
        const pdfPage = await pageOf(page);
        try {
          return await step(pdfPage, guard);
        } finally {
          pdfPage.cleanup();
        }
      }),
    paint: (page, { scale, maxPixels, keep }, take) => bounded(page, async () => paint(await pageOf(page), scale, maxPixels, pdfjs.AnnotationMode.ENABLE_STORAGE, take, keep)),
  };
}

/** Four finite numbers, normalised, with an area; else null. */
export function boxFrom(value: unknown): Box | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [a, b, c, d] = value as number[];
  const box: Box = [Math.min(a!, c!), Math.min(b!, d!), Math.max(a!, c!), Math.max(b!, d!)];
  return box[2] > box[0] && box[3] > box[1] ? box : null;
}

/** Where two boxes overlap, or null when they do not overlap with an area. */
export function intersect(a: Box, b: Box): Box | null {
  const box: Box = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return box[2] > box[0] && box[3] > box[1] ? box : null;
}

function union(a: Box, b: Box): Box {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** The box around these points, or null when any is not two finite numbers. */
function boxAround(points: number[][]): Box | null {
  if (!points.every((point) => point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]))) return null;
  const xs = points.map((point) => point[0]!);
  const ys = points.map((point) => point[1]!);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * The pixel box of what is not white on a `width` by `height` picture, as [left, top, right, bottom] edges (right
 * and bottom past the last ink pixel), grown by one pixel on each side and kept inside the picture; null when
 * nothing is ink. It reads strips inward from each edge, so a page with wide margins reads its margins and one
 * strip of content on each side. Exported for the unit test.
 */
export function inkPixels(width: number, height: number, read: (x: number, y: number, w: number, h: number) => Uint8ClampedArray): [number, number, number, number] | null {
  const inkAt = (data: Uint8ClampedArray, i: number) => data[i]! < whiteFrom || data[i + 1]! < whiteFrom || data[i + 2]! < whiteFrom;
  /** The first row holding ink between columns x0 and x1, from the top or from the bottom; -1 when none does. */
  const findRow = (fromTop: boolean, x0: number, x1: number): number => {
    const w = x1 - x0;
    for (let edge = 0; edge < height; edge += measureStrip) {
      const h = Math.min(measureStrip, height - edge);
      const y = fromTop ? edge : height - edge - h;
      const data = read(x0, y, w, h);
      for (let r = 0; r < h; r++) {
        const row = fromTop ? r : h - 1 - r;
        for (let c = 0; c < w; c++) if (inkAt(data, (row * w + c) * 4)) return y + row;
      }
    }
    return -1;
  };
  /** The first column holding ink between rows y0 and y1, from the left or from the right; -1 when none does. */
  const findColumn = (fromLeft: boolean, y0: number, y1: number): number => {
    const h = y1 - y0;
    for (let edge = 0; edge < width; edge += measureStrip) {
      const w = Math.min(measureStrip, width - edge);
      const x = fromLeft ? edge : width - edge - w;
      const data = read(x, y0, w, h);
      for (let k = 0; k < w; k++) {
        const column = fromLeft ? k : w - 1 - k;
        for (let r = 0; r < h; r++) if (inkAt(data, (r * w + column) * 4)) return x + column;
      }
    }
    return -1;
  };
  if (!(width > 0) || !(height > 0)) return null;
  const top = findRow(true, 0, width);
  if (top < 0) return null;
  const bottom = findRow(false, 0, width);
  const left = findColumn(true, top, bottom + 1);
  const right = findColumn(false, top, bottom + 1);
  return [Math.max(0, left - 1), Math.max(0, top - 1), Math.min(width, right + 2), Math.min(height, bottom + 2)];
}

/**
 * Draws one page of a PDF to fit inside `box`, keeping its shape, and gives
 * back PNG bytes, closing the document after. `file` is handed to PDF.js,
 * which takes it over: the caller must not use it after.
 */
export async function renderPage(
  file: Uint8Array,
  page: number,
  box: { width: number; height: number },
  password: string | undefined,
  tools: EngineTools,
): Promise<Uint8Array> {
  const doc = await openDocument(file, password, tools);
  try {
    return await doc.render(page, box);
  } finally {
    await doc.close();
  }
}
