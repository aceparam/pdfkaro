// Text and Markdown to PDF (/text-to-pdf and /markdown-to-pdf, one tool with two pages): one text file in, one PDF of
// A4 or Letter pages out (add-text-tools, design decision 5). Plain text is written line for line in Courier, long
// lines broken at a space; Markdown is read by markdown.ts and laid out in Helvetica, with code in Courier. Both are
// standard fonts every PDF reader has, so no font goes into the file, and only the characters those fonts draw can be
// written (issue #20): a file with any other is turned away when it is read, naming them, never written with "?".
//
// pdf-lib is imported for its types only (`tools.pdflib()` gives the values) and makes the document; the drawing
// instructions are written here and packed by our own writer. Nothing in the file is fetched: a picture in Markdown is
// its description, and a link's address only goes into the PDF. No details (title, author, date) are written.
//
// Bounded: at most `maxTextPages` pages, every step linear in the text.

import type * as PdfLib from '@cantoo/pdf-lib';
import { blocks, type Block, type Run } from '../markdown';
import type { DeclaredOutcome, Engine, EngineModule, EngineTools, Inspector } from '../types';
import { zlibDeflate, type Fflate } from '../zlib';
import { acceptedValue, characterRules } from '../../widget/option-values';
import { decodeText } from '../../widget/text-file';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: [], job: ['fflate', 'pdflib'] };

/** A file with characters the fonts cannot write is turned away with those characters. */
export const outcomes: readonly DeclaredOutcome[] = ['characters'];

/** A text file has no pages to draw before the job. */
export const thumbnails = 'none';

type Options = { format?: unknown; paper?: unknown };

/** The most pages one file makes, and the most links written in them. */
export const maxTextPages = 10_000;
export const maxLinks = 50_000;

const writable = characterRules['standard-font'];

/**
 * The text as it is written: composed (NFC), line ends of one kind, tabs as spaces to every fourth column, characters
 * with no shape of their own dropped, and the odd spaces and hyphens as the plain ones they look like. A form feed is
 * kept: it starts a page.
 */
export function plainText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n')
    .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/[\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/^[^\n]*\t[^\n]*$/gm, spaced);
}

/** A line with each tab made into spaces up to the next fourth column. */
function spaced(line: string): string {
  let out = '';
  for (const [index, part] of line.split('\t').entries()) out += index === 0 ? part : ' '.repeat(4 - (out.length % 4)) + part;
  return out;
}

/** The characters of a text that cannot be written, each once: the first five as code points, and how many more there are. */
export function unwritable(text: string): { characters: number[]; more: number } | undefined {
  const found = new Set<number>();
  for (const character of text) {
    const point = character.codePointAt(0)!;
    if (point !== 0x0a && point !== 0x0c && !writable.has(point)) found.add(point);
  }
  return found.size === 0 ? undefined : { characters: [...found].slice(0, 5), more: Math.max(0, found.size - 5) };
}

type FontName = 'Helvetica' | 'Helvetica-Bold' | 'Helvetica-Oblique' | 'Helvetica-BoldOblique' | 'Courier' | 'Courier-Bold' | 'Courier-Oblique' | 'Courier-BoldOblique';
/** One of the standard fonts with every writable character's width (a thousandth of the size) and code, looked up once. */
type Face = { key: string; width: Map<string, number>; code: Map<string, string> };

/** The page: 20 mm margins, on A4 or Letter. */
const papers = { a4: [595.28, 841.89], letter: [612, 792] } as const;
const margin = 56.69;

/** Sizes and distances in points. */
const body = { size: 11, line: 15.5, gap: 8 };
const code = { size: 9.5, line: 12.5 };
const typed = { size: 10, line: 12.5 };
const headings = [22, 17, 14, 12, 11, 11];
const step = { list: 18, quote: 16, code: 8 };

/** A stretch of one line in one font; `link` is the address it opens. */
type Piece = { text: string; font: FontName; width: number; link?: string };

/** Writes pages one after the other: words at places, lines, and links; packs each page when it is full. */
class Pages {
  count = 0;
  y = 0;
  private parts: string[] = [];
  private annotations: PdfLib.PDFRef[] = [];
  private links = 0;
  private readonly faces = new Map<FontName, Face>();
  private readonly fonts: PdfLib.PDFDict;
  private open: { page: PdfLib.PDFPage } | undefined;
  readonly width: number;
  readonly height: number;

  constructor(
    private readonly lib: typeof PdfLib,
    private readonly fflate: Fflate,
    private readonly doc: PdfLib.PDFDocument,
    paper: readonly [number, number],
    private readonly most: number,
    private readonly embedded: ReadonlyMap<FontName, PdfLib.PDFFont>,
  ) {
    [this.width, this.height] = paper;
    this.fonts = doc.context.obj({});
  }

  face(name: FontName): Face {
    const known = this.faces.get(name);
    if (known) return known;
    const font = this.embedded.get(name)!;
    const face: Face = { key: `F${this.faces.size + 1}`, width: new Map(), code: new Map() };
    for (const point of writable) {
      const character = String.fromCodePoint(point);
      face.width.set(character, font.widthOfTextAtSize(character, 1000) / 1000);
      face.code.set(character, font.encodeText(character).asString());
    }
    this.faces.set(name, face);
    const { context } = this.doc;
    this.fonts.set(this.lib.PDFName.of(face.key), context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: name, Encoding: 'WinAnsiEncoding' })));
    return face;
  }

  /** Room for `height` more points on this page, else a new page. */
  room(height: number): void {
    if (!this.open || this.y - height < margin) this.next();
  }

  next(): void {
    this.close();
    if (this.count >= this.most) throw new OutputTooLarge();
    this.count += 1;
    this.open = { page: this.doc.addPage([this.width, this.height]) };
    this.y = this.height - margin;
  }

  /** Whether nothing is written on the page yet. */
  get atTop(): boolean {
    return !this.open || this.y >= this.height - margin;
  }

  gap(height: number): void {
    if (!this.atTop) this.y -= height;
  }

  /** Writes one line's pieces from `x`, its baseline `drop` under the place reached. Trailing spaces are left out. */
  line(pieces: readonly Piece[], x: number, size: number, drop: number): void {
    let at = x;
    const base = this.y - drop;
    for (const piece of pieces) {
      if (piece.text === '') continue;
      const face = this.face(piece.font);
      let hex = '';
      for (const character of piece.text) hex += face.code.get(character)!;
      const colour = piece.link ? '0.043 0.31 0.659 rg ' : '';
      this.parts.push(`${colour ? 'q ' : ''}${colour}BT /${face.key} ${size} Tf ${at.toFixed(2)} ${base.toFixed(2)} Td <${hex}> Tj ET${colour ? ' Q' : ''}`);
      if (piece.link) this.link(piece.link, at, base, piece.width, size);
      at += piece.width;
    }
  }

  private link(address: string, x: number, base: number, width: number, size: number): void {
    // Underlined, so it is not told by its colour alone.
    this.parts.push(`q 0.043 0.31 0.659 RG 0.5 w ${x.toFixed(2)} ${(base - size * 0.12).toFixed(2)} m ${(x + width).toFixed(2)} ${(base - size * 0.12).toFixed(2)} l S Q`);
    if (this.links >= maxLinks) return;
    this.links += 1;
    const { context } = this.doc;
    const rectangle = [x, base - size * 0.25, x + width, base + size * 0.8].map((value) => Math.round(value * 100) / 100);
    this.annotations.push(
      context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: rectangle, Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: this.lib.PDFString.of(address.replace(/[\\()]/g, (mark) => `\\${mark}`)) } })),
    );
  }

  /** A grey line from one place to another. */
  stroke(x1: number, y1: number, x2: number, y2: number, width: number): void {
    this.parts.push(`q 0.6 G ${width} w ${[x1, y1, 'm', x2, y2, 'l'].map((value) => (typeof value === 'number' ? value.toFixed(2) : value)).join(' ')} S Q`);
  }

  close(): void {
    if (!this.open) return;
    const { page } = this.open;
    const { context } = this.doc;
    const { PDFName } = this.lib;
    const packed = zlibDeflate(new TextEncoder().encode(this.parts.join('\n')), this.fflate);
    page.node.set(PDFName.of('Contents'), context.register(this.lib.PDFRawStream.of(context.obj({ Length: packed.length, Filter: 'FlateDecode' }) as PdfLib.PDFDict, packed)));
    page.node.set(PDFName.of('Resources'), context.obj({ Font: this.fonts }));
    if (this.annotations.length > 0) page.node.set(PDFName.of('Annots'), context.obj(this.annotations));
    this.parts = [];
    this.annotations = [];
    this.open = undefined;
  }
}

const fontFor = (run: Run, bold: boolean): FontName => {
  const family = run.code ? 'Courier' : 'Helvetica';
  const heavy = bold || run.bold;
  return heavy && run.italic ? `${family}-BoldOblique` : heavy ? `${family}-Bold` : run.italic ? `${family}-Oblique` : family;
};

/**
 * Breaks styled words into lines at most `width` wide, at spaces; a word wider than a line is broken where it must be.
 * A line feed in a run is a line break. Each character is looked at once.
 */
export function wrap(runs: readonly Run[], width: number, size: number, bold: boolean, widthOf: (font: FontName) => ReadonlyMap<string, number>): Piece[][] {
  const lines: Piece[][] = [];
  let line: Piece[] = [];
  let lineWidth = 0;
  let word: Piece[] = [];
  let wordWidth = 0;
  /** Spaces waiting to be written before the next word, dropped at a line's end. */
  let spaces: Piece[] = [];
  let spacesWidth = 0;
  const join = (pieces: Piece[], more: readonly Piece[]) => {
    for (const piece of more) {
      const last = pieces.at(-1);
      if (last && last.font === piece.font && last.link === piece.link) {
        last.text += piece.text;
        last.width += piece.width;
      } else pieces.push({ ...piece });
    }
  };
  const endLine = () => {
    lines.push(line);
    [line, lineWidth, spaces, spacesWidth] = [[], 0, [], 0];
  };
  const endWord = () => {
    if (word.length === 0) return;
    if (lineWidth > 0 && lineWidth + spacesWidth + wordWidth > width) endLine();
    if (lineWidth > 0) {
      join(line, spaces);
      lineWidth += spacesWidth;
    }
    join(line, word);
    lineWidth += wordWidth;
    [word, wordWidth, spaces, spacesWidth] = [[], 0, [], 0];
  };
  for (const run of runs) {
    const font = fontFor(run, bold);
    const widths = widthOf(font);
    for (const character of run.text) {
      if (character === '\n') {
        endWord();
        endLine();
        continue;
      }
      const wide = (widths.get(character) ?? 0) * size;
      const piece: Piece = { text: character, font, width: wide, ...(run.link ? { link: run.link } : {}) };
      if (character === ' ') {
        endWord();
        join(spaces, [piece]);
        spacesWidth += wide;
        continue;
      }
      // A word wider than a whole line: what fits is a line, and the rest goes on.
      if (wordWidth + wide > width && wordWidth > 0) {
        if (lineWidth > 0) endLine();
        lines.push(word);
        [word, wordWidth, spaces, spacesWidth] = [[], 0, [], 0];
      }
      join(word, [piece]);
      wordWidth += wide;
    }
  }
  endWord();
  if (line.length > 0) lines.push(line);
  return lines;
}

/** Breaks one line of fixed-width text at `columns`, at its last space when it has one. */
export function wrapTyped(line: string, columns: number): string[] {
  const parts: string[] = [];
  let from = 0;
  while (line.length - from > columns) {
    // Looked for in this part only, so a long line with no spaces takes no longer.
    let to = from + line.slice(from, from + columns + 1).lastIndexOf(' ');
    // No space to break at past the line's own indent: broken where it must be.
    if (to <= from || line.slice(from, to).trim() === '') to = from + columns;
    parts.push(line.slice(from, to));
    from = line[to] === ' ' ? to + 1 : to;
  }
  parts.push(line.slice(from));
  return parts;
}

/** Writes plain text, line for line. Gives whether any word was written. */
function writeTyped(pages: Pages, text: string): boolean {
  const { width } = pages;
  const columns = Math.floor((width - 2 * margin) / (typed.size * 0.6));
  let any = false;
  // Empty lines and page ends at the end of the text make no pages.
  let end = text.length;
  while (end > 0 && (text[end - 1] === '\n' || text[end - 1] === '\f')) end--;
  for (const [index, sheet] of text.slice(0, end).split('\f').entries()) {
    if (index > 0) pages.next();
    for (const line of sheet.split('\n')) {
      for (const part of wrapTyped(line.trimEnd(), columns)) {
        pages.room(typed.line);
        if (part !== '') {
          any ||= part.trim() !== '';
          pages.line([{ text: part, font: 'Courier', width: 0 }], margin, typed.size, typed.size * 0.8);
        }
        pages.y -= typed.line;
      }
    }
  }
  return any;
}

/** Writes one block of Markdown. Gives whether it wrote any word. */
function writeBlock(pages: Pages, block: Block): boolean {
  const widthOf = (font: FontName) => pages.face(font).width;
  const x = margin + block.quote * step.quote + block.list * step.list;
  const width = pages.width - margin - x;
  /** The quote's lines beside what is about to be written. */
  const beside = (height: number) => {
    for (let level = 0; level < block.quote; level++) {
      const at = margin + level * step.quote + 3;
      pages.stroke(at, pages.y, at, pages.y - height, 1.5);
    }
  };
  const mark = (size: number, drop: number) => {
    if (block.mark === undefined) return;
    const wide = [...block.mark].reduce((sum, character) => sum + (widthOf('Helvetica').get(character) ?? 0), 0) * size;
    // A long number goes further left than its place rather than over the words, never past the page's edge.
    pages.line([{ text: block.mark, font: 'Helvetica', width: wide }], Math.max(10, x - wide - 6), size, drop);
  };

  if (block.kind === 'rule') {
    pages.gap(body.gap);
    pages.room(8);
    pages.stroke(x, pages.y - 4, pages.width - margin, pages.y - 4, 0.75);
    pages.y -= 8;
    return true;
  }
  if (block.kind === 'code') {
    pages.gap(body.gap);
    const columns = Math.max(10, Math.floor((width - step.code) / (code.size * 0.6)));
    let first = true;
    for (const line of block.lines) {
      for (const part of wrapTyped(line.trimEnd(), columns)) {
        pages.room(code.line);
        beside(code.line);
        if (first) mark(body.size, code.size * 0.8);
        first = false;
        if (part !== '') pages.line([{ text: part, font: 'Courier', width: 0 }], x + step.code, code.size, code.size * 0.8);
        pages.y -= code.line;
      }
    }
    return block.lines.some((line) => line.trim() !== '');
  }
  const heading = block.kind === 'heading';
  const size = heading ? headings[block.rank - 1]! : body.size;
  const height = heading ? size * 1.25 : body.line;
  if (block.kind === 'paragraph' && block.close) pages.gap(2);
  else pages.gap(heading ? size * 0.9 : body.gap);
  const lines = wrap(block.runs, width, size, heading, widthOf);
  // A heading is never left at the foot of a page with nothing under it.
  if (heading) pages.room(Math.min(height * lines.length + body.gap + 2 * body.line, pages.height / 2));
  if (lines.length === 0 && block.mark !== undefined) lines.push([]);
  for (const [index, line] of lines.entries()) {
    pages.room(height);
    beside(height);
    const drop = height * 0.5 + size * 0.3;
    if (index === 0) mark(size, drop);
    pages.line(line, x, size, drop);
    pages.y -= height;
  }
  return lines.some((line) => line.some((piece) => piece.text.trim() !== ''));
}

async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/** The engine, with the most pages given; tests pass a small one. */
export function makeRun(most = maxTextPages): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('This tool takes one file.');
    const paper = acceptedValue('text-to-pdf', 'paper', options.paper);
    if (paper !== 'a4' && paper !== 'letter') throw new Error('The paper size given is not one of the choices.');
    if (options.format !== 'text' && options.format !== 'markdown') throw new Error('The kind of text given is not one of the two.');
    onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    const read = decodeText(file);
    if (read === undefined) throw new Error('The file is not text.');
    const text = plainText(read);
    // Checked again here, so nothing is ever written with a character missing or changed.
    if (unwritable(text)) throw new Error('The file has characters that cannot be written.');
    if (text.trim() === '') return [];

    const lib = await need<typeof PdfLib>(tools, 'pdflib');
    const fflate = await need<Fflate>(tools, 'fflate');
    const doc = await lib.PDFDocument.create({ updateMetadata: false });
    const names: FontName[] =
      options.format === 'text'
        ? ['Courier']
        : ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'];
    const embedded = new Map<FontName, PdfLib.PDFFont>();
    // Measured in a document of their own, so the file holds only the fonts it uses.
    const measure = await lib.PDFDocument.create({ updateMetadata: false });
    for (const name of names) embedded.set(name, await measure.embedFont(name as PdfLib.StandardFonts));
    const pages = new Pages(lib, fflate, doc, papers[paper], most, embedded);

    let any = false;
    if (options.format === 'text') any = writeTyped(pages, text);
    else {
      // A form feed has no meaning in Markdown: it is a space between lines.
      for (const block of blocks(text.replaceAll('\f', '\n'), (point) => writable.has(point))) any = writeBlock(pages, block) || any;
    }
    // Marks with no words, or pictures with no description.
    if (!any) return [];
    pages.close();
    onProgress({ stage: 'writing', percent: 60 });
    const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    onProgress({ stage: 'writing', percent: 100 });
    return [bytes];
  };
}

export const run: Engine<Options> = makeRun();

export const inspect: Inspector = async (file) => {
  const read = decodeText(file);
  if (read === undefined) return { kind: 'damaged' };
  const found = unwritable(plainText(read));
  return found ? { kind: 'unsupported', reason: 'characters', ...found } : { kind: 'ready', pages: 1 };
};
