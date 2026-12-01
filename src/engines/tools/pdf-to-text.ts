// PDF to text: the text of every page of one PDF, in page order, as one plain
// UTF-8 file, read by PDF.js in the tool worker through the document
// thumbnail.ts opens (its safe options and the owner's fixed helper data, with
// no character maps).
//
// Within a page the text follows the order the file stores it, broken into
// lines where PDF.js ends one; columns and tables are never rearranged. A line
// written mostly right to left is put back in reading order by where its pieces
// start; Arabic presentation forms become plain letters; a letter PDF.js cannot
// name (U+0000) and every other control character but tab become U+FFFD, so a
// missing letter shows. Each page starts with a line "--- Page N ---"; a page
// read after a helper-data request was refused ends with "--- Some text on page
// N may be missing ---". UTF-8, no byte order mark, LF line ends.
//
// Memory is bounded as the text arrives (add-pdf-to-text, design decisions 5 and
// 8): each piece is made ready and written at once into one growable buffer, so
// no string or array of pieces is held; only a few numbers per piece of the open
// line are kept, up to a cap. The budget counts what is really held, in bytes,
// and a work count that is never given back counts every piece, so spaces and
// empty lines that tidying drops still count. Past either, OutputTooLarge. The
// document is opened afresh every 2,000 pages, so PDF.js lets go of the pages it
// has read. The PDF is only read, never changed.

import { inspectPdf } from '../inspect';
import { openDocument, type TextPiece } from '../thumbnail';
import type { Engine, EngineModule, Inspector } from '../types';
import { chunkWork, documentRunPages, heldLineBytes, heldLinePieces, maxTextBytes, maxTextWork, pageCost, pieceWork, tidyEvery } from '../../widget/text-limits';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['pdfjs'] };

/** The limits a text file keeps to; tests pass small ones. */
export type TextLimits = { maxBytes: number; maxWork: number; heldPieces: number; heldBytes: number };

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

// Every control character but tab and the line ends, which are split first (C0, DEL, C1), U+FFFE and U+FFFF, the
// direction controls U+202A-U+202E and U+2066-U+2069, the line and paragraph separators U+2028 and U+2029, and
// unpaired surrogates.
// eslint-disable-next-line no-control-regex -- marking control characters is the point
const toMark = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
// eslint-disable-next-line no-control-regex -- as above
const hasToMark = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069\uFFFE\uFFFF\uD800-\uDFFF]/;

/**
 * The text with every letter PDF.js could not name (U+0000), every other control character but tab, LF and CR (which
 * the engine splits into lines before this), the direction controls and the line and paragraph separators (so a file
 * cannot reorder or split what an editor shows), and every unpaired surrogate as U+FFFD.
 */
export function markUnnamed(text: string): string {
  return hasToMark.test(text) ? text.replace(toMark, '\uFFFD') : text;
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

  constructor(limits: Partial<TextLimits> = {}) {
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

type Options = { passwords?: unknown };

function passwordOf(options: Options): string | undefined {
  const passwords = Array.isArray(options.passwords) ? options.passwords : [];
  return typeof passwords[0] === 'string' ? passwords[0] : undefined;
}

/** The engine, with the limits given; tests pass small ones, and a small tidying step and run of pages. */
export function makeRun(limits: Partial<TextLimits> = {}, every = tidyEvery, runPages = documentRunPages): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('This tool takes one file.');
    const password = passwordOf(options);
    // qpdf has read the file before the job and asked for any password; PDF.js opens it with the same one. PDF.js takes
    // over the bytes it is given, so the first run gets the file itself, with no copy.
    let doc = await openDocument(file, password, tools);
    try {
      const out = new TextFile(limits);
      const pages = doc.pages;
      // A file of more pages than a run is asked back from PDF.js once, for the later runs: each gets a copy, the last one
      // the bytes themselves.
      let bytes = pages > runPages ? await doc.data() : undefined;
      // From the first refused helper-data request on, every later page may have lost text (decision 6). A document
      // opened afresh has counted none, so the engine carries it from run to run.
      let refusedOnce = false;
      for (let page = 1; page <= pages; page++) {
        if (page > 1 && (page - 1) % runPages === 0 && bytes) {
          // PDF.js keeps every page it has read until the document is closed: a fresh document for the next run.
          await doc.close();
          const last = page + runPages > pages;
          doc = await openDocument(last ? bytes : bytes.slice(), password, tools);
          if (last) bytes = undefined;
          // The same file must give the same pages, as Crop PDF checks.
          if (doc.pages !== pages) throw new Error('The pages could not be read.');
        }
        onProgress({ stage: 'working', unit: 'page', done: page, total: pages });
        out.startPage(page);
        const { refused } = await doc.text(page, (pieces) => out.add(pieces));
        refusedOnce ||= refused;
        out.endPage(refusedOnce);
        // PDF.js's document-wide cache grows with fonts shared through many font dictionaries: cleared between pages.
        // Not on a page that ends a run: the close that follows lets go of everything.
        if (page % every === 0 && page < pages && page % runPages !== 0) await doc.tidy();
      }
      // No character that is not white space on any page: no file, and the page says no text was found.
      return out.hasText ? [out.finish()] : [];
    } finally {
      // A close that fails (PDF.js stopped) is not the job's result: a reading that failed has already said so.
      await doc.close().catch(() => {});
    }
  };
}

export const run: Engine<Options> = makeRun();

export const inspect: Inspector = inspectPdf;

