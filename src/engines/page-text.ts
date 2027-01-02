// Reading a PDF's text page by page, and writing it as plain UTF-8: the steps PDF to text, PDF to Markdown and Compare
// two PDFs share (moved whole from PDF to text, add-text-tools). `readText` opens the file as thumbnail.ts opens it
// (PDF.js, its safe options and the fixed helper data, with no character maps), checks its pages against qpdf's walk,
// and hands each page's pieces to a sink as they arrive. `TextFile` is the sink that writes them: lines broken where
// PDF.js ends one, a mostly right-to-left line put back in reading order, Arabic presentation forms made plain, and a
// letter PDF.js cannot name, or a control character, written as U+FFFD.
//
// Memory is bounded as the text arrives (add-pdf-to-text, design decisions 5 and 8): each piece is written at once into
// one growable buffer, only a few numbers per piece of the open line are kept, and the budget counts what is really
// held. A work count that is never given back counts every piece. Past either, OutputTooLarge. The document is opened
// afresh every 2,000 pages, so PDF.js lets go of the pages it has read.

import { chunkWork, documentRunPages, heldLineBytes, heldLinePieces, maxTextBytes, maxTextWork, pageCost, pieceWork, tidyEvery } from '../widget/text-limits';
import { markUnnamed } from '../widget/marks';
import { OutputTooLarge } from '../widget/zip-limits';
import { readPdf } from './inspect';
import { expectWalkedPage } from './page-tree';
import { OutputLimit } from './qpdf';
import { openDocument, type OpenDocument, type TextPiece } from './thumbnail';
import type { EngineTools, Progress } from './types';

/** The limits a text file keeps to; tests pass small ones. */
export type TextLimits = { maxBytes: number; maxWork: number; heldPieces: number; heldBytes: number };

/**
 * What a tool that needs more than the text follows as it is written (PDF to Markdown): each piece as it is added, and
 * each line that is not empty as it ends, by the bytes it takes in the file. PDF to text gives none.
 */
export type TextWatch = { piece?(piece: TextPiece): void; line(from: number, to: number): void };

const encoder = new TextEncoder();

const defaults: TextLimits = { maxBytes: maxTextBytes, maxWork: maxTextWork, heldPieces: heldLinePieces, heldBytes: heldLineBytes };

/** Arabic presentation forms: Arabic Presentation Forms-A (U+FB50–U+FDFF) and -B (U+FE70–U+FEFF). */
const presentationForms = /[\uFB50-\uFDFF\uFE70-\uFEFF]+/g;
const hasPresentationForms = /[\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Arabic letters stored as presentation forms, as plain letters (lam-alef as two). Only those runs are normalised:
 * NFKC on the whole text would turn Chinese full-width punctuation into ASCII.
 */
export function plainArabic(text: string): string {
  return hasPresentationForms.test(text) ? text.replace(presentationForms, (run) => run.normalize('NFKC')) : text;
}

/** For each unit from U+FB50 to U+FEFF, the UTF-8 bytes past one it takes once made plain; built once. */
let growthTable: Uint8Array | undefined;
function growthOf(unit: number): number {
  if (!growthTable) {
    growthTable = new Uint8Array(0xfeff - 0xfb50 + 1);
    for (let each = 0xfb50; each <= 0xfeff; each++) growthTable[each - 0xfb50] = Math.max(0, encoder.encode(String.fromCharCode(each).normalize('NFKC')).length - 1);
  }
  return growthTable[unit - 0xfb50]!;
}

/**
 * The fewest UTF-8 bytes `text` can take once its presentation forms are made plain: a byte a unit, plus what each
 * form grows by (U+FDFA becomes 18 letters, 33 bytes). Read before any copy is made, so a piece too big for what is
 * left is refused before it grows. Exported for the unit test.
 */
export function leastBytes(text: string): number {
  let bytes = text.length;
  if (!hasPresentationForms.test(text)) return bytes;
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit >= 0xfb50 && unit <= 0xfeff) bytes += growthOf(unit);
  }
  return bytes;
}

/**
 * Each UTF-16 unit's kind, built once: 0 not a letter, 1 a letter of a left-to-right script, 2 a letter of a strong
 * right-to-left script (Hebrew, Arabic, Syriac, Thaana, NKo and their presentation forms: U+0590–U+08FF,
 * U+FB1D–U+FDFF, U+FE70–U+FEFF). A high surrogate counts as one left-to-right letter, its low surrogate as none.
 */
let unitKinds: Uint8Array | undefined;
function kinds(): Uint8Array {
  if (unitKinds) return unitKinds;
  const table = new Uint8Array(0x10000);
  const letter = /\p{L}/u;
  for (let unit = 0; unit < 0x10000; unit++) {
    if (unit >= 0xd800 && unit <= 0xdfff) {
      table[unit] = unit <= 0xdbff ? 1 : 0;
      continue;
    }
    if (!letter.test(String.fromCharCode(unit))) continue;
    const rtl = (unit >= 0x0590 && unit <= 0x08ff) || (unit >= 0xfb1d && unit <= 0xfdff) || (unit >= 0xfe70 && unit <= 0xfeff);
    table[unit] = rtl ? 2 : 1;
  }
  unitKinds = table;
  return table;
}

const space = 0x20;
const tab = 0x09;
const newline = 0x0a;

/**
 * The text file, written as the pieces arrive (design decisions 5 to 8). Plain code, tested without PDF.js.
 * `startPage`, then `add` for each chunk of the page's pieces, then `endPage`; `finish` gives the file.
 */
export class TextFile {
  private readonly limits: TextLimits;
  private readonly watch: TextWatch | undefined;
  private buffer: Uint8Array;
  private length = 0;
  private workDone = 0;
  private anyText = false;
  private page = 0;
  /** Whether a line has been written since the page line. */
  private pageHasLines = false;
  /** Whether the last line written on this page was an empty one. */
  private lastEmpty = false;
  // The open line: where it starts, its pieces' starts and places (while recorded), and its letters by direction.
  private lineStart = 0;
  private recording = true;
  private pieces = 0;
  private starts = new Uint32Array(8);
  private places = new Float64Array(8);
  /** The sort order of a line being put in order, made when first needed and grown with it. */
  private order = new Uint32Array(0);
  private scratch = new Uint8Array(0);
  private rtlLetters = 0;
  private ltrLetters = 0;

  constructor(limits: Partial<TextLimits> = {}, watch?: TextWatch) {
    this.watch = watch;
    this.limits = { ...defaults, ...limits };
    // 64 KiB to start, or a quarter of a small budget (the tests'), so the open line's records have room.
    this.buffer = new Uint8Array(Math.min(64 * 1024, Math.floor(Math.max(0, this.limits.maxBytes - this.records) / 4)));
    if (this.counted > this.limits.maxBytes) throw new OutputTooLarge(this.limits.maxBytes);
  }

  private get records(): number {
    return this.starts.byteLength + this.places.byteLength + this.order.byteLength + this.scratch.byteLength;
  }

  /** The bytes held, counted as capacity: the output buffer, the open line's records and the scratch buffer. */
  get counted(): number {
    return this.buffer.byteLength + this.records;
  }

  /** The bytes written so far, page lines included: where the next line starts. */
  get size(): number {
    return this.length;
  }

  /** The work done, never given back. */
  get work(): number {
    return this.workDone;
  }

  /** True once any line holds a character that is not white space; page lines and "may be missing" lines do not count. */
  get hasText(): boolean {
    return this.anyText;
  }

  private tooLarge(): never {
    throw new OutputTooLarge(this.limits.maxBytes);
  }

  private spend(work: number): void {
    if (this.workDone + work > this.limits.maxWork) throw new OutputTooLarge();
    this.workDone += work;
  }

  /** Room for `extra` more bytes in the output buffer, growing it by doubling, never past the budget. */
  private room(extra: number): void {
    const need = this.length + extra;
    if (need <= this.buffer.byteLength) return;
    const others = this.records;
    let capacity = Math.max(this.buffer.byteLength * 2, need);
    if (capacity + others > this.limits.maxBytes) capacity = this.limits.maxBytes - others;
    if (capacity < need) this.tooLarge();
    const grown = new Uint8Array(capacity);
    grown.set(this.buffer.subarray(0, this.length));
    this.buffer = grown;
  }

  /** Writes text known to be well formed, counting its real bytes. */
  private write(text: string, bytes: number): void {
    this.room(bytes);
    const { read, written } = encoder.encodeInto(text, this.buffer.subarray(this.length, this.length + bytes));
    // Counted before writing: a text that took other than its counted bytes would leave the budget wrong.
    if (read !== text.length || written !== bytes) throw new Error('The text did not take the bytes it was counted at.');
    this.length += written;
  }

  private writeByte(byte: number): void {
    this.room(1);
    this.buffer[this.length++] = byte;
  }

  /** Grows the open line's records to hold one more piece, counted against the budget. */
  private recordRoom(): void {
    if (this.pieces < this.starts.length) return;
    const size = Math.min(this.starts.length * 2, this.limits.heldPieces);
    // 12 bytes a piece: its start (4) and its place (8).
    const extra = (size - this.starts.length) * 12;
    if (this.counted + extra > this.limits.maxBytes) this.tooLarge();
    const starts = new Uint32Array(size);
    starts.set(this.starts);
    const places = new Float64Array(size);
    places.set(this.places);
    this.starts = starts;
    this.places = places;
  }

  /** Starts page `page` (1-based): its page line, after an empty line from the second page on. */
  startPage(page: number): void {
    const line = `${page > 1 ? '\n' : ''}--- Page ${page} ---\n`;
    this.spend(line.length + pageCost);
    this.write(line, line.length);
    this.page = page;
    this.pageHasLines = false;
    this.lastEmpty = false;
    this.openLine();
  }

  private openLine(): void {
    this.lineStart = this.length;
    this.recording = true;
    this.pieces = 0;
    this.rtlLetters = 0;
    this.ltrLetters = 0;
  }

  /** Adds one chunk of a page's pieces, each made ready and written at once. Every chunk costs `chunkWork`, however small. */
  add(pieces: readonly TextPiece[]): void {
    this.spend(chunkWork);
    for (const piece of pieces) this.addPiece(piece);
  }

  private addPiece(piece: TextPiece): void {
    const raw = piece.str;
    this.watch?.piece?.(piece);
    // Before any copy is made: a piece too big for what is left, counted at the fewest bytes it can take, is refused here.
    const least = leastBytes(raw);
    if (this.length + least > this.limits.maxBytes - this.records) this.tooLarge();
    if (this.workDone + least + pieceWork > this.limits.maxWork) throw new OutputTooLarge();
    // Presentation forms first, so what they grow into is counted; then line ends split; then each part marked.
    const text = plainArabic(raw);
    let start = 0;
    let bytes = 0;
    // Line ends inside a piece (CR LF, CR, LF) each end a line, so the file holds no CR.
    for (let index = 0; index < text.length; index++) {
      const unit = text.charCodeAt(index);
      if (unit !== 0x0a && unit !== 0x0d) continue;
      bytes += this.addSegment(text, start, index, piece.x);
      this.endLine();
      if (unit === 0x0d && text.charCodeAt(index + 1) === 0x0a) index++;
      start = index + 1;
    }
    bytes += this.addSegment(text, start, text.length, piece.x);
    this.spend(bytes + pieceWork);
    if (piece.eol) this.endLine();
  }

  /** Writes `text` from `from` to `to` on the open line and gives its bytes. */
  private addSegment(text: string, from: number, to: number, x: number): number {
    if (to <= from) return 0;
    const part = markUnnamed(from === 0 && to === text.length ? text : text.slice(from, to));
    const table = this.recording ? kinds() : undefined;
    let bytes = 0;
    let rtl = 0;
    let ltr = 0;
    for (let index = 0; index < part.length; index++) {
      const unit = part.charCodeAt(index);
      // Well formed after marking: a surrogate pair is 4 bytes, 2 for each of its units.
      bytes += unit < 0x80 ? 1 : unit < 0x800 || (unit >= 0xd800 && unit <= 0xdfff) ? 2 : 3;
      if (table) {
        const kind = table[unit];
        if (kind === 1) ltr++;
        else if (kind === 2) rtl++;
      }
    }
    if (!this.anyText && /\S/.test(part)) this.anyText = true;
    if (this.recording) {
      // The held-line cap: past it the line is written straight on and never put in order.
      if (this.pieces + 1 > this.limits.heldPieces || this.length + bytes - this.lineStart > this.limits.heldBytes) {
        this.recording = false;
      } else {
        this.recordRoom();
        this.starts[this.pieces] = this.length;
        this.places[this.pieces] = x;
        this.pieces++;
        this.rtlLetters += rtl;
        this.ltrLetters += ltr;
      }
    }
    this.write(part, bytes);
    return bytes;
  }

  /** Ends the open line: puts it in order when mostly right to left, drops its trailing spaces, keeps empty lines to one. */
  private endLine(): void {
    if (this.recording && this.pieces > 1 && this.rtlLetters > this.ltrLetters) this.reorder();
    let end = this.length;
    while (end > this.lineStart && (this.buffer[end - 1] === space || this.buffer[end - 1] === tab)) end--;
    this.length = end;
    if (end === this.lineStart) {
      // An empty line is kept only after a line that was not empty, and never at the page's start.
      if (this.pageHasLines && !this.lastEmpty) {
        this.writeByte(newline);
        this.lastEmpty = true;
      }
    } else {
      this.watch?.line(this.lineStart, end);
      this.writeByte(newline);
      this.pageHasLines = true;
      this.lastEmpty = false;
    }
    this.openLine();
  }

  /** The open line's pieces from the largest start across the page to the smallest, ties in their order. */
  private reorder(): void {
    const count = this.pieces;
    const lineBytes = this.length - this.lineStart;
    if (this.scratch.byteLength < lineBytes) {
      const extra = lineBytes - this.scratch.byteLength;
      if (this.counted + extra > this.limits.maxBytes) this.tooLarge();
      this.scratch = new Uint8Array(lineBytes);
    }
    if (this.order.length < count) {
      const extra = (count - this.order.length) * 4;
      if (this.counted + extra > this.limits.maxBytes) this.tooLarge();
      this.order = new Uint32Array(count);
    }
    const order = this.order.subarray(0, count);
    for (let index = 0; index < count; index++) order[index] = index;
    const places = this.places;
    order.sort((a, b) => places[b]! - places[a]! || a - b);
    let at = 0;
    for (let index = 0; index < count; index++) {
      const piece = order[index]!;
      const from = this.starts[piece]!;
      const to = piece + 1 < count ? this.starts[piece + 1]! : this.length;
      this.scratch.set(this.buffer.subarray(from, to), at);
      at += to - from;
    }
    this.buffer.set(this.scratch.subarray(0, lineBytes), this.lineStart);
  }

  /** Ends the page: its last line, no empty line at its end, and the "may be missing" line when `refused`. */
  endPage(refused: boolean): void {
    this.endLine();
    if (this.lastEmpty) {
      this.length--;
      this.lastEmpty = false;
    }
    if (refused) {
      const line = `${this.pageHasLines ? '\n' : ''}--- Some text on page ${this.page} may be missing ---\n`;
      this.spend(line.length);
      this.write(line, line.length);
    }
    this.openLine();
  }

  /** The file, in a buffer exactly its size; the growable one is let go. */
  finish(): Uint8Array {
    const file = this.length === this.buffer.byteLength ? this.buffer : this.buffer.slice(0, this.length);
    this.buffer = new Uint8Array(0);
    this.starts = new Uint32Array(0);
    this.places = new Float64Array(0);
    this.order = new Uint32Array(0);
    this.scratch = new Uint8Array(0);
    return file;
  }
}

/** What takes a file's text, page by page: `refused` when some of the page's text may be missing. */
export type TextSink = { startPage(page: number): void; add(pieces: readonly TextPiece[]): void; endPage(refused: boolean): void };

/** How often the document is tidied and opened again; tests pass small ones. */
export type ReadPace = { every?: number; runPages?: number };

/**
 * Opens one PDF and hands each page to `step`, in order, then closes it: its pages found as qpdf finds them, the document
 * opened afresh every `runPages` pages and tidied between, so a long file's pages are let go (PDF to text, and the tools
 * that make Office files).
 */
export async function eachPage(
  file: Uint8Array,
  password: string | undefined,
  tools: EngineTools,
  step: (doc: OpenDocument, page: number, pages: number) => Promise<void>,
  { every = tidyEvery, runPages = documentRunPages, fonts }: ReadPace & { fonts?: { fontExtraProperties: true } } = {},
): Promise<void> {
  // qpdf lists and walks the page tree first (fix-page-tree-counts, design decision 5), keeping only the page ids: its
  // qpdf and the listing are let go inside readPdf, before PDF.js opens the file.
  const { pageIds: ids, tree, allowance } = await readPdf(file, password, tools);
  // Over the opening count (bound-object-streams): stopped before qpdf opened the file, with the shared output-limit failure.
  if (tree === 'packed' && allowance === undefined) throw new OutputLimit();
  if (!ids) throw new Error('The pages could not be read.');
  // qpdf has read the file before the job and asked for any password; PDF.js opens it with the same one. PDF.js takes
  // over the bytes it is given, so the first run gets the file itself, with no copy.
  let doc = await openDocument(file, password, tools, fonts);
  try {
    const pages = doc.pages;
    // PDF.js must count the walk's pages and find each page read as the walk found it.
    if (pages !== ids.length) throw new Error('The pages could not be read.');
    // A file of more pages than a run is asked back from PDF.js once, for the later runs: each gets a copy, the last one
    // the bytes themselves.
    let bytes = pages > runPages ? await doc.data() : undefined;
    for (let page = 1; page <= pages; page++) {
      if (page > 1 && (page - 1) % runPages === 0 && bytes) {
        // PDF.js keeps every page it has read until the document is closed: a fresh document for the next run.
        await doc.close();
        const last = page + runPages > pages;
        doc = await openDocument(last ? bytes : bytes.slice(), password, tools, fonts);
        if (last) bytes = undefined;
        // The same file must give the same pages, as Crop PDF checks.
        if (doc.pages !== pages) throw new Error('The pages could not be read.');
      }
      await expectWalkedPage(doc, page, ids);
      await step(doc, page, pages);
      // PDF.js's document-wide cache grows with fonts shared through many font dictionaries: cleared between pages.
      // Not on a page that ends a run: the close that follows lets go of everything.
      if (page % every === 0 && page < pages && page % runPages !== 0) await doc.tidy();
    }
  } finally {
    // A close that fails (PDF.js stopped) is not the job's result: a reading that failed has already said so.
    await doc.close().catch(() => {});
  }
}

/** Reads every page of one PDF's text into `out`, in page order, and closes the document. */
export async function readText(
  file: Uint8Array,
  password: string | undefined,
  out: TextSink,
  onPage: (page: number, pages: number) => void,
  tools: EngineTools,
  pace: ReadPace = {},
): Promise<void> {
  // From the first refused helper-data request on, every later page may have lost text (decision 6). A document
  // opened afresh has counted none, so the engine carries it from run to run.
  let refusedOnce = false;
  const step = async (doc: OpenDocument, page: number, pages: number) => {
    onPage(page, pages);
    out.startPage(page);
    const { refused } = await doc.text(page, (pieces) => out.add(pieces));
    refusedOnce ||= refused;
    out.endPage(refusedOnce);
  };
  await eachPage(file, password, tools, step, pace);
}

/** The first file's password from a job's options, if any. */
export function passwordAt(options: { passwords?: unknown }, index = 0): string | undefined {
  const passwords: unknown[] = Array.isArray(options.passwords) ? options.passwords : [];
  const password = passwords[index];
  return typeof password === 'string' ? password : undefined;
}

/** The progress for page `page` of `pages`. */
export const pageStep = (done: number, total: number): Progress => ({ stage: 'working', unit: 'page', done, total });
