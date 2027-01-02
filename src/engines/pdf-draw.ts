// The page writer of the Office and web page converters (add-office-to-pdf, design decisions 6, 7 and 9): words, lines,
// filled shapes, pictures and links at places measured from a page's top left corner, in points.
//
// Words the standard fonts can write are written in them, so no font goes into the file. Any other word is drawn by the
// browser on a canvas with the device's own fonts (generic families only, so a font's name in the file is never looked
// up), kept as a one-bit mask that takes the text's colour, with the same invisible words over it as Make a scan
// searchable writes, so it can be searched and copied. A word drawn once is used again wherever it comes again.
//
// pdf-lib is imported for its types only: `tools.pdflib()` gives the values. Nothing is fetched here. Bounded: pages,
// drawn pixels and written bytes each have a limit, past which `OutputTooLarge` stops the job.

import type * as PdfLib from '@cantoo/pdf-lib';
import { addBlankFont, cleanWord, fontName as blankFontName, textLayer } from './ocr-text';
import { inflateFrom, jpegForPdf, pictureUnits, pngDataRead, pngImage, PngJob, readPicture, orientedMatrix, type Orientation } from './picture';
import type { CanvasMaker } from './thumbnail';
import type { EngineTools, InflateStart } from './types';
import { zlibDeflate, type Fflate } from './zlib';
import { characterRules } from '../widget/option-values';
import { OutputTooLarge } from '../widget/zip-limits';

export type Family = 'sans' | 'serif' | 'mono';

/** How a stretch of text looks. Colours are six hexadecimal digits. */
export type TextStyle = {
  family: Family;
  size: number;
  bold: boolean;
  italic: boolean;
  colour: string;
  underline?: boolean;
  strike?: boolean;
  /** The colour behind the words. */
  marked?: string;
  /** The address the words open: http, https or mailto only. */
  link?: string;
  /** How far the words sit above the line, for raised and lowered text. */
  rise?: number;
};

/**
 * The most pages a job writes, pixels it draws words in and words it draws (each at least `leastDrawn` pixels), bytes of
 * page instructions it makes, bytes of packed pages and pictures it keeps, and links.
 */
export const maxPages = 10_000;
export const maxDrawnPixels = 2_000_000_000;
const leastDrawn = 4_096;
export const maxDrawings = 200_000;
export const maxInstructions = 256 * 1024 * 1024;
export const maxWrittenBytes = 512 * 1024 * 1024;
export const maxLinks = 50_000;
/** The most characters a job sets out in lines, each use of a repeated text counted. */
export const maxLaidOut = 40_000_000;
/** The most drawn words kept to be used again. */
const maxKeptWords = 20_000;
/** A page no larger than a PDF may be, and no smaller than can be written on. */
const pageSide = { least: 36, most: 14_400 } as const;

const writable = characterRules['standard-font'];
const files: Readonly<Record<Family, readonly [string, string, string, string]>> = {
  sans: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'],
  serif: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'],
  mono: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'],
};
const families: Readonly<Record<Family, string>> = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' };

type Face = { name: string; key: string; width: Map<string, number>; code: Map<string, string>; ref: PdfLib.PDFRef };

/**
 * Text as it is written: composed (NFC), controls and marks that turn the direction of text round dropped, odd spaces
 * and hyphens as the plain ones they look like, tabs and line ends as spaces. The joiners Indian and Arabic letters
 * need are kept.
 */
export function cleanText(text: string): string {
  return text
    .toWellFormed()
    .normalize('NFC')
    .replace(/[\t\n\r\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\p{Cc}\u00AD\u200B\u200E\u200F\u2060\uFEFF\uFFFE\uFFFF\u202A-\u202E\u2066-\u2069]/gu, '')
    .replace(/[\u2000-\u200A\u202F\u205F]/g, ' ')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\u2212/g, '\u2013');
}

/** Whether the standard fonts write every character of a stretch of text. */
export function standard(text: string): boolean {
  for (const character of text) if (!writable.has(character.codePointAt(0)!)) return false;
  return true;
}

/** The joiners, and the second halves of letters past U+FFFF: a word is never cut before one. */
const joined = { has: (unit: number) => unit === 0x200c || unit === 0x200d || (unit >= 0xdc00 && unit <= 0xdfff) };

/** Hebrew, Arabic and the other scripts written from right to left. */
export const rightToLeft = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

/** A colour as the three numbers a PDF takes. Anything but six hexadecimal digits is black. */
export function colourOf(colour: string): string {
  const value = /^[0-9a-fA-F]{6}$/.test(colour) ? parseInt(colour, 16) : 0;
  return [value >> 16, (value >> 8) & 255, value & 255].map((part) => String(Math.round((part / 255) * 1000) / 1000)).join(' ');
}

/** Plain letters in hexadecimal: no character of an address can end the string it is written in. */
const hexOf = (text: string) => Array.from(text, (letter) => (letter.charCodeAt(0) & 255).toString(16).padStart(2, '0')).join('');

/** A number as a PDF takes it: never an exponent, held within what a page can need. */
export function short(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(Math.max(-100_000, Math.min(100_000, value)) * 100) / 100 || 0);
}

/** Only web and mail addresses become links; every other kind is words alone. */
export function safeLink(address: string | undefined): string | undefined {
  if (!address || address.length > 2048 || !/^\s*(https?:\/\/|mailto:)/i.test(address) || /\p{Cc}/u.test(address.trim())) return undefined;
  let read: URL;
  try {
    // No base: a relative address is none at all. The browser's own reading gives plain letters, the rest as percents.
    read = new URL(address.trim());
  } catch {
    return undefined;
  }
  const { href, protocol } = read;
  return (protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:') && /^[\x21-\x7e]{1,4096}$/.test(href) ? href : undefined;
}

/** A picture put into the file: its reference, its size in pixels as shown, and its camera's turn. */
export type PlacedPicture = { ref: PdfLib.PDFRef; width: number; height: number; orientation: Orientation; crop?: Crop };
/** The parts of a picture not shown, as shares of its width and height. The whole picture is still in the file. */
export type Crop = { left: number; top: number; right: number; bottom: number };

type Drawn = { ref: PdfLib.PDFRef; x: number; above: number; width: number; height: number; /** Drawn in colours of its own, as an emoji is: the key it is kept by with the words' colour. */ coloured?: string };
type Context2d = {
  font: string;
  fillStyle: string;
  textBaseline: string;
  direction?: string;
  textAlign?: string;
  fillText(text: string, x: number, y: number): void;
  drawImage(image: unknown, x: number, y: number, width: number, height: number): void;
  measureText(text: string): { width: number; actualBoundingBoxLeft: number; actualBoundingBoxRight: number; actualBoundingBoxAscent: number; actualBoundingBoxDescent: number };
};
type Decoder = { decode(bytes: Uint8Array, width: number, height: number, options?: { orientation?: 'none' }): Promise<{ image: unknown; close(): void }> };

type Open = { page: PdfLib.PDFPage; height: number; parts: string[]; notes: PdfLib.PDFRef[]; pictures: Map<string, PdfLib.PDFRef>; words: string[]; shades: Set<number>; number: number; turns?: Turn | undefined };
/** A turn of what is drawn, as a PDF writes it; `joinedTurn` is the one inside another. */
type Turn = readonly [number, number, number, number, number, number];
const joinedTurn = (own: Turn, held: Turn): Turn => [own[0] * held[0] + own[1] * held[2], own[0] * held[1] + own[1] * held[3], own[2] * held[0] + own[3] * held[2], own[2] * held[1] + own[3] * held[3], own[4] * held[0] + own[5] * held[2] + held[4], own[4] * held[1] + own[5] * held[3] + held[5]];

async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/** The first picture size a GIF or BMP states, or undefined. */
function plainSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 26 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (bytes.length > 54 && bytes[0] === 0x42 && bytes[1] === 0x4d && view.getUint32(14, true) >= 40) return { width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) };
  return undefined;
}

/** Writes one PDF, page after page. */
export class PdfWriter {
  private readonly faces = new Map<string, Face>();
  private readonly measured = new Map<string, number>();
  private readonly drawn = new Map<string, Drawn | undefined>();
  private readonly coloured = new Set<string>();
  private readonly actions = new Map<string, PdfLib.PDFRef>();
  private readonly placed = new Map<string, Promise<PlacedPicture | undefined>>();
  private blank: PdfLib.PDFRef | undefined;
  private at: Open | undefined;
  private links = 0;
  private pixels = 0;
  private written = 0;
  private readonly board: { canvas: unknown; context: Context2d };
  private readonly png: PngJob;
  private instructions = 0;
  private drawings = 0;
  private laid = 0;
  /** Set when a picture could not be put in, so a page that wants to can say so. */
  leftOut = 0;

  private constructor(
    private readonly lib: typeof PdfLib,
    private readonly fflate: Fflate,
    private readonly doc: PdfLib.PDFDocument,
    private readonly sizes: PdfLib.PDFDocument,
    private readonly canvases: CanvasMaker,
    private readonly decoder: Decoder,
    private readonly start: InflateStart | undefined,
    private readonly most: number,
    size: number,
  ) {
    // The picture work a job may do grows with the file, as for Image to PDF.
    this.png = new PngJob(size);
    this.board = canvases.create(16, 16) as unknown as { canvas: unknown; context: Context2d };
  }

  /** `size` is the visitor's file's, in bytes. */
  static async open(tools: EngineTools, size: number, most = maxPages): Promise<PdfWriter> {
    const lib = await need<typeof PdfLib>(tools, 'pdflib');
    const fflate = await need<Fflate>(tools, 'fflate');
    const canvases = await need<CanvasMaker>(tools, 'canvas');
    const decoder = await need<Decoder>(tools, 'decodePicture');
    const make = () => lib.PDFDocument.create({ updateMetadata: false });
    // Fonts are measured in a document of their own, so the file holds only those it uses.
    const writer = new PdfWriter(lib, fflate, await make(), await make(), canvases, decoder, await inflateFrom(tools), most, size);
    for (const names of Object.values(files)) for (const name of names) await writer.measureFace(name);
    return writer;
  }

  get pages(): number {
    return this.doc.getPageCount();
  }

  private async measureFace(name: string): Promise<void> {
    const font = await this.sizes.embedFont(name as PdfLib.StandardFonts);
    const face: Face = { name, key: `F${this.faces.size + 1}`, width: new Map(), code: new Map(), ref: this.doc.context.nextRef() };
    for (const point of writable) {
      const character = String.fromCodePoint(point);
      face.width.set(character, font.widthOfTextAtSize(character, 1000) / 1000);
      face.code.set(character, font.encodeText(character).asString());
    }
    this.faces.set(name, face);
  }

  private face(style: TextStyle): Face {
    return this.faces.get(files[style.family][(style.bold ? 1 : 0) + (style.italic ? 2 : 0)]!)!;
  }

  /** How wide a stretch of cleaned text is. */
  width(text: string, style: TextStyle): number {
    if (text === '') return 0;
    if (standard(text)) {
      const { width } = this.face(style);
      let sum = 0;
      for (const character of text) sum += width.get(character)!;
      return sum * style.size;
    }
    const key = this.keyOf(text, style, 0);
    let wide = this.measured.get(key);
    if (wide === undefined) {
      this.board.context.font = this.canvasFont(style, 100);
      wide = this.board.context.measureText(text).width / 100;
      if (this.measured.size >= maxKeptWords) this.measured.clear();
      this.measured.set(key, wide);
    }
    return wide * style.size;
  }

  private keyOf = (text: string, style: TextStyle, size: number) => `${style.family}${style.bold ? 'b' : ''}${style.italic ? 'i' : ''} ${size} ${text}`;
  private canvasFont = (style: TextStyle, pixels: number) => `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${pixels}px ${families[style.family]}`;

  /** Starts a page. */
  page(width: number, height: number): void {
    this.close();
    if (this.pages >= this.most) throw new OutputTooLarge();
    const held = (side: number) => Math.round(Math.min(pageSide.most, Math.max(pageSide.least, side)) * 100) / 100;
    const size: [number, number] = [held(width), held(height)];
    this.at = { page: this.doc.addPage(size), height: size[1], parts: [], notes: [], pictures: new Map(), words: [], shades: new Set(), number: this.pages };
  }

  /** Goes back to a page already written, to add to it: page numbers need the count, known only at the end. */
  reopen(number: number): void {
    this.close();
    const page = this.doc.getPage(number - 1);
    this.at = { page, height: page.getHeight(), parts: [], notes: [], pictures: new Map(), words: [], shades: new Set(), number };
  }

  private get now(): Open {
    if (!this.at) throw new Error('No page is open.');
    return this.at;
  }

  /** Counts characters set out in lines, or a table's places: whatever is used again is counted again. */
  charge(count: number): void {
    this.laid += count;
    if (this.laid > maxLaidOut) throw new OutputTooLarge();
  }

  /** Adds instructions to the page, counted as they are made. */
  private put(text: string, list: string[] = this.now.parts): void {
    this.instructions += text.length + 1;
    if (this.instructions > maxInstructions) throw new OutputTooLarge();
    list.push(text);
  }

  /** A filled box. */
  fill(x: number, y: number, width: number, height: number, colour: string): void {
    const { height: tall } = this.now;
    this.put(`${colourOf(colour)} rg ${short(x)} ${short(tall - y - height)} ${short(width)} ${short(height)} re f`);
  }

  /** A line from one place to another. */
  stroke(x1: number, y1: number, x2: number, y2: number, width: number, colour: string, dashed = false): void {
    const { height } = this.now;
    this.put(`q ${colourOf(colour)} RG ${short(width)} w ${dashed ? '[3 2] 0 d ' : ''}${short(x1)} ${short(height - y1)} m ${short(x2)} ${short(height - y2)} l S Q`);
  }

  /** A closed or open shape: `steps` are moves, lines and curves, filled, outlined or both. */
  shape(steps: readonly (readonly number[])[], closed: boolean, fill?: string, line?: { colour: string; width: number; dashed?: boolean }): void {
    if (!fill && !line) return;
    const paint = fill && line ? 'B' : fill ? 'f' : 'S';
    this.put(`q ${fill ? `${colourOf(fill)} rg ` : ''}${line ? `${colourOf(line.colour)} RG ${short(line.width)} w ${line.dashed ? '[4 3] 0 d ' : ''}` : ''}${this.path(steps)} ${closed ? 'h ' : ''}${paint} Q`);
  }

  /** Several outlines filled as one shape: one walked the other way inside another is a hole. */
  shapes(paths: readonly { steps: readonly (readonly number[])[] }[], fill: string): void {
    if (paths.length > 0) this.put(`q ${colourOf(fill)} rg ${paths.map((path) => `${this.path(path.steps)} h`).join(' ')} f Q`);
  }

  private path(steps: readonly (readonly number[])[]): string {
    const { height } = this.now;
    return steps.map((step, index) => `${step.map((value, place) => short(place % 2 === 0 ? value : height - value)).join(' ')} ${index === 0 ? 'm' : step.length === 6 ? 'c' : 'l'}`).join(' ');
  }

  /** Runs `draw` turned `degrees` clockwise about a place, and mirrored. */
  turned(x: number, y: number, degrees: number, flipX: boolean, flipY: boolean, draw: () => void): void {
    const end = this.turn(x, y, degrees, flipX, flipY);
    draw();
    end();
  }

  /** The same for drawing that waits for pictures. */
  async turnedLater(x: number, y: number, degrees: number, flipX: boolean, flipY: boolean, draw: () => Promise<void>): Promise<void> {
    const end = this.turn(x, y, degrees, flipX, flipY);
    await draw();
    end();
  }

  private turn(x: number, y: number, degrees: number, flipX: boolean, flipY: boolean): () => void {
    if (!(degrees % 360) && !flipX && !flipY) return () => undefined;
    const { height, notes } = this.now;
    const angle = (-degrees * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [mirrorX, mirrorY] = [flipX ? -1 : 1, flipY ? -1 : 1];
    const [a, b, c, d] = [cos * mirrorX, sin * mirrorX, -sin * mirrorY, cos * mirrorY];
    const [px, py] = [x, height - y];
    const fixed = (value: number) => String(Math.round(value * 1e6) / 1e6 || 0);
    this.put(`q ${fixed(a)} ${fixed(b)} ${fixed(c)} ${fixed(d)} ${short(px - a * px - c * py)} ${short(py - b * px - d * py)} cm`);
    const before = notes.length;
    const held = this.now.turns;
    const own: Turn = [a, b, c, d, px - a * px - c * py, py - b * px - d * py];
    this.now.turns = held ? joinedTurn(own, held) : own;
    return () => {
      this.put('Q');
      this.now.turns = held;
      // A link's box cannot be turned, so turned words open nothing rather than the wrong place.
      notes.length = before;
    };
  }

  /** Whether a box is wholly beyond the page's edges, where no one sees it: it is not written, so the file does not hold it either. */
  private beyond(x: number, y: number, width: number, height: number): boolean {
    const { turns, height: tall, page } = this.now;
    const corners = [[x, tall - y], [x + width, tall - y], [x, tall - y - height], [x + width, tall - y - height]].map(([px, py]) => (turns ? [turns[0] * px! + turns[2] * py! + turns[4], turns[1] * px! + turns[3] * py! + turns[5]] : [px!, py!]));
    const wide = page.getWidth();
    return corners.every(([px]) => px! <= 0) || corners.every(([px]) => px! >= wide) || corners.every(([, py]) => py! <= 0) || corners.every(([, py]) => py! >= tall);
  }

  /** Runs `draw` with what it draws let through by a share from 0 to 1, in whole hundredths. */
  seeThrough(clear: number, draw: () => void): void {
    const percent = Math.round(Math.max(0, Math.min(1, 1 - clear)) * 100);
    if (percent === 100) return draw();
    if (percent === 0) return;
    this.put(`q /G${percent} gs`);
    this.now.shades.add(percent);
    draw();
    this.put('Q');
  }

  /** Runs `draw` with nothing shown outside a box. */
  clipped(x: number, y: number, width: number, height: number, draw: () => void): void {
    const { height: tall } = this.now;
    this.put(`q ${short(x)} ${short(tall - y - height)} ${short(Math.max(0, width))} ${short(Math.max(0, height))} re W n`);
    draw();
    this.put('Q');
  }

  /** Writes one stretch of cleaned text from `x`, its base line at `base`; gives its width. */
  text(text: string, x: number, base: number, style: TextStyle): number {
    if (text === '') return 0;
    if (text.length > 400 && !standard(text)) {
      // Drawn in parts, cut between whole letters, so no one drawing is very wide.
      let at = x;
      for (let from = 0; from < text.length; ) {
        let to = Math.min(text.length, from + 400);
        const space = to < text.length ? text.slice(from, to).lastIndexOf(' ') : -1;
        if (space > 0) to = from + space + 1;
        else while (to < text.length && to < from + 440 && (/\p{M}/u.test(text[to]!) || joined.has(text.charCodeAt(to)))) to++;
        at += this.text(text.slice(from, to), at, base, style);
        from = to;
      }
      return at - x;
    }
    const wide = this.width(text, style);
    const { height } = this.now;
    const line = base - (style.rise ?? 0);
    if (this.beyond(x, line - style.size, wide, style.size * 1.3)) return wide;
    if (style.marked) this.fill(x, base - style.size * 0.9, wide, style.size * 1.15, style.marked);
    const colour = colourOf(style.colour);
    if (standard(text)) {
      if (text.trim() !== '') {
        const face = this.face(style);
        let hex = '';
        for (const character of text) hex += face.code.get(character)!;
        this.put(`${colour} rg BT /${face.key} ${short(style.size)} Tf ${short(x)} ${short(height - line)} Td <${hex}> Tj ET`);
      }
    } else this.drawWord(text, x, line, wide, style, colour);
    const under = Math.max(0.4, style.size / 18);
    if (style.underline || style.link) this.stroke(x, line + style.size * 0.12, x + wide, line + style.size * 0.12, under, style.colour);
    if (style.strike) this.stroke(x, line - style.size * 0.28, x + wide, line - style.size * 0.28, under, style.colour);
    if (style.link) this.link(style.link, x, line - style.size * 0.8, wide, style.size * 1.05);
    return wide;
  }

  private drawWord(text: string, x: number, base: number, wide: number, style: TextStyle, colour: string): void {
    const at = this.now;
    const size = Math.round(style.size * 2) / 2;
    const plain = this.keyOf(text, style, size);
    const key = this.coloured.has(plain) ? `${plain}\n${style.colour}` : plain;
    let word = this.drawn.get(key);
    if (!word && !this.drawn.has(key)) {
      word = this.mask(text, style, size);
      if (this.drawn.size >= maxKeptWords) this.drawn.clear();
      this.drawn.set(word?.coloured ?? key, word);
    }
    if (word) {
      const name = `W${word.ref.objectNumber}`;
      at.pictures.set(name, word.ref);
      this.put(`q ${colour} rg ${short(word.width)} 0 0 ${short(word.height)} ${short(x + word.x)} ${short(at.height - base + word.above - word.height)} cm /${name} Do Q`);
    }
    const words = cleanWord(text);
    const y = at.height - base;
    if (words !== '') this.put(`q ${textLayer([{ text: words, from: [x, y], to: [x + wide, y], size: style.size, endsLine: false }])} Q`, at.words);
  }

  /** Draws one word in black on a canvas and keeps it as a mask, or nothing when it makes no mark. */
  private mask(text: string, style: TextStyle, size: number): Drawn | undefined {
    const { canvas, context } = this.board;
    // 400 pixels to the inch for body text, fewer for large letters, which need no more.
    const scale = Math.min(400 / 72, 600 / size, 8_000 / Math.max(1, this.width(text, style)));
    const font = this.canvasFont(style, size * scale);
    context.font = font;
    const box = context.measureText(text);
    const left = Math.ceil(Math.max(0, box.actualBoundingBoxLeft)) + 2;
    const above = Math.ceil(Math.max(0, box.actualBoundingBoxAscent)) + 2;
    const width = Math.min(8_192, left + Math.ceil(Math.max(0, box.actualBoundingBoxRight)) + 2);
    const height = Math.min(2_048, above + Math.ceil(Math.max(0, box.actualBoundingBoxDescent)) + 2);
    this.pixels += Math.max(leastDrawn, width * height);
    this.drawings += 1;
    if (this.pixels > maxDrawnPixels || this.drawings > maxDrawings) throw new OutputTooLarge();
    this.canvases.resize(canvas, width, height);
    context.font = font;
    context.fillStyle = '#000000';
    context.textBaseline = 'alphabetic';
    context.textAlign = 'left';
    context.direction = rightToLeft.test(text) ? 'rtl' : 'ltr';
    context.fillText(text, left, above);
    const pixels = this.canvases.pixels!(canvas, 0, 0, width, height);
    const row = Math.ceil(width / 8);
    // In a mask a 0 is painted and a 1 is not.
    const bits = new Uint8Array(row * height).fill(255);
    let any = false;
    let colours = false;
    for (let at = 0; at < pixels.length && !colours; at += 4) colours = pixels[at + 3]! > 200 && pixels[at]! + pixels[at + 1]! + pixels[at + 2]! > 60;
    if (colours) return this.inColour(text, style, size, { left, above, width, height, scale });
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3]! >= 110) {
          bits[y * row + (x >> 3)]! &= ~(128 >> (x & 7));
          any = true;
        }
      }
    }
    if (!any) return undefined;
    const ref = this.stream({ Type: 'XObject', Subtype: 'Image', ImageMask: true, Width: width, Height: height, BitsPerComponent: 1 }, bits);
    return { ref, x: -left / scale, above: above / scale, width: width / scale, height: height / scale };
  }

  /** A word that draws in colours of its own, such as an emoji, as a small picture that is clear around it. */
  private inColour(text: string, style: TextStyle, size: number, at: { left: number; above: number; width: number; height: number; scale: number }): Drawn {
    const { canvas, context } = this.board;
    const { left, above, width, height, scale } = at;
    this.pixels += width * height * 4;
    if (this.pixels > maxDrawnPixels) throw new OutputTooLarge();
    // Drawn again, so letters beside it take the words' own colour. Setting the size clears the canvas and its settings.
    this.canvases.resize(canvas, width, height);
    context.font = this.canvasFont(style, size * scale);
    context.fillStyle = `#${/^[\dA-F]{6}$/i.test(style.colour) ? style.colour : '000000'}`;
    context.textBaseline = 'alphabetic';
    context.textAlign = 'left';
    context.direction = rightToLeft.test(text) ? 'rtl' : 'ltr';
    context.fillText(text, left, above);
    const pixels = this.canvases.pixels!(canvas, 0, 0, width, height);
    const [colours, clear] = [new Uint8Array(width * height * 3), new Uint8Array(width * height)];
    for (let place = 0; place < clear.length; place++) {
      clear[place] = pixels[place * 4 + 3]!;
      for (let part = 0; part < 3; part++) colours[place * 3 + part] = pixels[place * 4 + part]!;
    }
    const picture = { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, BitsPerComponent: 8 };
    const mask = this.stream({ ...picture, ColorSpace: 'DeviceGray' }, clear);
    const ref = this.stream({ ...picture, ColorSpace: 'DeviceRGB' }, colours);
    (this.doc.context.lookup(ref) as PdfLib.PDFRawStream).dict.set(this.lib.PDFName.of('SMask'), mask);
    const plain = this.keyOf(text, style, size);
    this.coloured.add(plain);
    return { ref, x: -left / scale, above: above / scale, width: width / scale, height: height / scale, coloured: `${plain}\n${style.colour}` };
  }

  /** A packed stream with its bytes counted. */
  private stream(entries: Record<string, string | number | boolean>, bytes: Uint8Array): PdfLib.PDFRef {
    const packed = zlibDeflate(bytes, this.fflate);
    this.count(packed.length);
    const { context } = this.doc;
    return context.register(this.lib.PDFRawStream.of(context.obj({ ...entries, Length: packed.length, Filter: 'FlateDecode' }), packed));
  }

  private count(bytes: number): void {
    this.written += bytes;
    if (this.written > maxWrittenBytes) throw new OutputTooLarge();
  }

  /** The address a place opens. */
  link(address: string, x: number, y: number, width: number, height: number): void {
    if (this.links >= maxLinks) return;
    this.links += 1;
    const { context } = this.doc;
    const { notes, height: tall } = this.now;
    const box = [x, tall - y - height, x + width, tall - y].map((value) => Number(short(value)));
    // An address is written once, however many places open it.
    let action = this.actions.get(address);
    if (!action) {
      this.count(address.length * 4);
      action = context.register(context.obj({ Type: 'Action', S: 'URI', URI: this.lib.PDFHexString.of(hexOf(address)) }));
      this.actions.set(address, action);
    }
    notes.push(context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: box, Border: [0, 0, 0], A: action })));
  }

  /**
   * Puts a picture into the file, once for each `key`: JPG data as it is without the photo's details, PNG through the
   * shared bounded step, GIF, BMP and WebP as the browser decodes them. Gives nothing for any other kind, a damaged
   * one, or one past the work a job may do: it is left out.
   */
  picture(key: string, read: () => Uint8Array | undefined): Promise<PlacedPicture | undefined> {
    let made = this.placed.get(key);
    if (!made) {
      made = this.embed(read).catch((error: unknown) => {
        // Running out of memory, or past what the file may hold, stops the job; a picture that cannot be read does not.
        if (error instanceof RangeError || error instanceof OutputTooLarge) throw error;
        return undefined;
      });
      this.placed.set(key, made);
    }
    return made.then((picture) => {
      if (!picture) this.leftOut += 1;
      return picture;
    });
  }

  private async embed(read: () => Uint8Array | undefined): Promise<PlacedPicture | undefined> {
    let file = read();
    if (!file) return undefined;
    const plain = plainSize(file) ?? webpSize(file);
    if (plain) {
      const { width, height } = plain;
      if (!(width > 0 && height > 0) || width * height > 40_000_000 || width > 16_384 || height > 16_384) return undefined;
      this.png.charge(width * height * 4);
      const decoded = await this.decoder.decode(file, width, height, { orientation: 'none' });
      const made = this.canvases.create(width, height) as unknown as { canvas: unknown; context: Context2d };
      try {
        made.context.drawImage(decoded.image, 0, 0, width, height);
        file = await this.canvases.png(made.canvas);
      } finally {
        decoded.close();
        this.canvases.release(made.canvas);
      }
    }
    const found = readPicture(file);
    if (found.kind !== 'ok') return undefined;
    const { picture } = found;
    const units = pictureUnits(file)!;
    this.png.count(file, units.units);
    this.count(file.length);
    const { PDFName } = this.lib;
    if (picture.type === 'jpeg') {
      const cleaned = jpegForPdf(file);
      if (!cleaned) return undefined;
      const image = await this.doc.embedJpg(cleaned.bytes);
      await image.embed();
      if (picture.components === 4 && !cleaned.adobe) (this.doc.context.lookup(image.ref) as PdfLib.PDFRawStream).dict.delete(PDFName.of('Decode'));
      return { ref: image.ref, width: picture.width, height: picture.height, orientation: picture.orientation };
    }
    const data = pngDataRead(file, this.fflate);
    if (!data.fits) return undefined;
    const image = await pngImage(this.doc.context, file, { lib: this.lib, fflate: this.fflate, start: this.start, job: this.png, read: data });
    return { ref: image.ref, width: picture.width, height: picture.height, orientation: picture.orientation };
  }

  /** Draws a picture to fill a box. */
  image(picture: PlacedPicture, x: number, y: number, width: number, height: number): void {
    const { crop } = picture;
    if (crop) {
      const [across, down] = [1 - crop.left - crop.right, 1 - crop.top - crop.bottom];
      if (!(across > 0.001 && down > 0.001)) return;
      const whole = { ...picture, crop: undefined } as unknown as PlacedPicture;
      this.clipped(x, y, width, height, () => this.image(whole, x - (crop.left * width) / across, y - (crop.top * height) / down, width / across, height / down));
      return;
    }
    if (this.beyond(x, y, width, height)) return;
    const at = this.now;
    const name = `P${picture.ref.objectNumber}`;
    at.pictures.set(name, picture.ref);
    const matrix = orientedMatrix(picture.orientation, { x, y: at.height - y - height, width, height });
    this.put(`q ${matrix.map(short).join(' ')} cm /${name} Do Q`);
  }

  private close(): void {
    const { at } = this;
    this.at = undefined;
    if (!at) return;
    const { context } = this.doc;
    const { PDFName, PDFArray, PDFDict } = this.lib;
    const { node } = at.page;
    const text = [...at.parts, ...at.words].join('\n');
    const content = this.stream({}, new TextEncoder().encode(text));
    const before = node.get(PDFName.of('Contents'));
    if (before instanceof PDFArray) before.push(content);
    else node.set(PDFName.of('Contents'), context.obj([content]));
    let resources = node.get(PDFName.of('Resources'));
    if (!(resources instanceof PDFDict) || !resources.has(PDFName.of('Font'))) {
      resources = context.obj({ Font: {}, XObject: {} });
      node.set(PDFName.of('Resources'), resources);
    }
    const fonts = (resources as PdfLib.PDFDict).get(PDFName.of('Font')) as PdfLib.PDFDict;
    const pictures = (resources as PdfLib.PDFDict).get(PDFName.of('XObject')) as PdfLib.PDFDict;
    for (const face of this.faces.values()) {
      if (!text.includes(`/${face.key} `)) continue;
      fonts.set(PDFName.of(face.key), face.ref);
      if (!context.lookup(face.ref)) context.assign(face.ref, context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: face.name, Encoding: 'WinAnsiEncoding' }));
    }
    if (at.words.length > 0) fonts.set(PDFName.of(blankFontName), (this.blank ??= addBlankFont(this.doc, this.lib)));
    if (at.shades.size > 0) {
      let states = (resources as PdfLib.PDFDict).get(PDFName.of('ExtGState'));
      if (!(states instanceof PDFDict)) (resources as PdfLib.PDFDict).set(PDFName.of('ExtGState'), (states = context.obj({})));
      for (const percent of at.shades) (states as PdfLib.PDFDict).set(PDFName.of(`G${percent}`), context.obj({ ca: percent / 100, CA: percent / 100 }));
    }
    for (const [name, ref] of at.pictures) pictures.set(PDFName.of(name), ref);
    if (at.notes.length > 0) {
      const notes = node.get(PDFName.of('Annots'));
      if (notes instanceof PDFArray) for (const note of at.notes) notes.push(note);
      else node.set(PDFName.of('Annots'), context.obj(at.notes));
    }
  }

  /**
   * Takes out every object no page leads to. A picture is put in before it is known whether anything shows it: one that
   * was deleted, hidden or beyond the page must not stay in the file, where a program could still find it.
   */
  private dropUnused(): void {
    const { context } = this.doc;
    const { PDFRef, PDFDict, PDFArray, PDFStream } = this.lib;
    const kept = new Set<PdfLib.PDFRef>();
    const waiting: unknown[] = Object.values(context.trailerInfo);
    while (waiting.length > 0) {
      const each = waiting.pop();
      if (each instanceof PDFRef) {
        if (kept.has(each)) continue;
        kept.add(each);
        waiting.push(context.lookup(each));
      } else if (each instanceof PDFStream) waiting.push(each.dict);
      else if (each instanceof PDFDict) for (const value of each.values()) waiting.push(value);
      else if (each instanceof PDFArray) for (let place = 0; place < each.size(); place++) waiting.push(each.get(place));
    }
    for (const [ref] of context.enumerateIndirectObjects()) if (!kept.has(ref)) context.delete(ref);
  }

  /** The finished file, with no title, author, program or date. */
  async save(): Promise<Uint8Array> {
    this.close();
    this.canvases.release(this.board.canvas);
    this.dropUnused();
    return this.doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  }
}

/** A WebP's size from its header, or undefined. */
function webpSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const id = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 30 || id(0) !== 'RIFF' || id(8) !== 'WEBP') return undefined;
  const b = (at: number) => bytes[at]!;
  if (id(12) === 'VP8X') return { width: 1 + (b(24) | (b(25) << 8) | (b(26) << 16)), height: 1 + (b(27) | (b(28) << 8) | (b(29) << 16)) };
  if (id(12) === 'VP8L') return { width: 1 + (b(21) | ((b(22) & 0x3f) << 8)), height: 1 + ((b(22) >> 6) | (b(23) << 2) | ((b(24) & 0x0f) << 10)) };
  if (id(12) === 'VP8 ') return { width: (b(26) | (b(27) << 8)) & 0x3fff, height: (b(28) | (b(29) << 8)) & 0x3fff };
  return undefined;
}
