// Fill a form's own drawing of a text box's answer, for the boxes qpdf cannot place without font metrics: centred,
// right-aligned, comb and several-line boxes (add-form-box-drawing, design decisions 3 and 4). Pure functions over
// numbers and bytes: the WinAnsi code of each character, a font's widths for a character rule, the /DA's parts, each
// layout, automatic size, the number writer, escaping, and the /Tx part's drawing instructions. No qpdf, no tokenizer,
// no page and no network; the engine checks the old drawing and writes the stream.
//
// Errors are fixed sentences; nothing of the file, its fields or the answers goes into one.

import { courierNames, courierWidth, firstCode, standardWidths } from './standard-widths';
import type { Resolve } from './fields';
import type { Dict } from './qpdf-json';

/** The smallest size a box's answer is drawn at, in points (decision 4). */
export const minSize = 4;
/** qpdf's own automatic size, the largest an automatic box is drawn at. */
export const autoSize = 11;
/** The largest width a font may give one character, in thousandths of the text size. */
export const maxWidth = 10_000;

/**
 * WinAnsi's 27 characters between 0x80 and 0x9F, by code from 0x80 (0 for the 5 codes with none). The rest of the
 * Western European rule is U+0020 to U+007E and U+00A0 to U+00FF, each its own code. A test holds this table equal to
 * `characterRules['standard-font']` and to pdf-lib's WinAnsi encoding.
 */
const high = [
  0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017d, 0, 0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022,
  0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0, 0x017e, 0x0178,
];

/** Each character a box may draw, by code point, and its one-byte WinAnsi code. */
export const winAnsiCode: ReadonlyMap<number, number> = (() => {
  const codes = new Map<number, number>();
  for (let point = 0x20; point <= 0x7e; point++) codes.set(point, point);
  for (let point = 0xa0; point <= 0xff; point++) if (point !== 0xad) codes.set(point, point);
  high.forEach((point, at) => {
    if (point !== 0) codes.set(point, 0x80 + at);
  });
  return codes;
})();

const unknownCharacter = 'An answer held a character this box cannot draw.';

/**
 * An answer's characters as one-byte codes. Answers are already held to the field's rule, which every code here
 * covers (WinAnsi, or plain ASCII as itself); any other character throws a fixed sentence.
 */
export function codesOf(text: string): number[] {
  const codes: number[] = [];
  for (const character of text) {
    const code = winAnsiCode.get(character.codePointAt(0)!);
    if (code === undefined) throw new Error(unknownCharacter);
    codes.push(code);
  }
  return codes;
}

/** A font's widths by code, in thousandths of the text size; NaN where the font gives none. */
export type Widths = Float64Array;

const isObject = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const goodWidth = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maxWidth;

/**
 * The widths a box's font gives every code (design decision 3): its own /Widths from /FirstChar (at most 256 −
 * /FirstChar numbers, each from 0 to 10,000), /FontDescriptor /MissingWidth outside them; with no /Widths, the
 * standard metrics for the 12 Latin standard fonts by exact /BaseFont. Undefined when anything is in doubt, or when
 * some character of `characters` (the field's rule) has no width, so the field is left as it is.
 */
export function fontWidths(font: Dict, characters: ReadonlySet<number>, resolve: Resolve): Widths | undefined {
  const widths = new Float64Array(256).fill(Number.NaN);
  if (Object.hasOwn(font, '/Widths')) {
    const list = resolve(font['/Widths']);
    const first = resolve(font['/FirstChar']);
    if (!Array.isArray(list) || typeof first !== 'number' || !Number.isInteger(first) || first < 0 || first > 255 || list.length > 256 - first) return undefined;
    const descriptor = resolve(font['/FontDescriptor']);
    if (isObject(descriptor) && Object.hasOwn(descriptor, '/MissingWidth')) {
      const missing = resolve(descriptor['/MissingWidth']);
      if (!goodWidth(missing)) return undefined;
      widths.fill(missing);
    }
    for (let at = 0; at < list.length; at++) {
      const width = resolve(list[at]);
      if (!goodWidth(width)) return undefined;
      widths[first + at] = width;
    }
  } else {
    const base = resolve(font['/BaseFont']);
    if (typeof base !== 'string' || !base.startsWith('/')) return undefined;
    const name = base.slice(1);
    const row = standardWidths[name];
    if (row) row.forEach((width, at) => (widths[firstCode + at] = width));
    else if (courierNames.has(name)) widths.fill(courierWidth, firstCode);
    else return undefined;
  }
  for (const point of characters) {
    const code = winAnsiCode.get(point);
    if (code === undefined || Number.isNaN(widths[code]!)) return undefined;
  }
  return widths;
}

/** The parts of a /DA the drawing uses: the font's resource name, its size, and the colour operator as written. */
export type DaParts = { font: string; size: number; colour: string };

const daNumber = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const daName = /^\/[A-Za-z0-9_.+-]{1,127}$/;

/**
 * A /DA's font name, size and colour, rebuilt from its tokens: exactly one `/Name size Tf` and at most one `g`, `rg` or
 * `k` with its numbers, in any order (the grammar `daFont` accepts; the engine runs `daFont` first). The colour is
 * `0 g` when the /DA sets none. Undefined for anything else. Nothing else of the /DA is copied.
 */
export function daParts(da: string): DaParts | undefined {
  const tokens = da.trim().split(/[\0\t\n\f\r ]+/).filter(Boolean);
  let operands: string[] = [];
  let font: string | undefined;
  let size: number | undefined;
  let colour: string | undefined;
  for (const token of tokens) {
    if (daNumber.test(token) || daName.test(token)) {
      operands.push(token);
      continue;
    }
    if (token === 'Tf') {
      if (font !== undefined || operands.length !== 2 || !daName.test(operands[0]!) || !daNumber.test(operands[1]!)) return undefined;
      font = operands[0]!.slice(1);
      size = Number(operands[1]);
    } else if (token === 'g' || token === 'rg' || token === 'k') {
      const count = token === 'g' ? 1 : token === 'rg' ? 3 : 4;
      if (colour !== undefined || operands.length !== count || !operands.every((operand) => daNumber.test(operand))) return undefined;
      colour = `${operands.join(' ')} ${token}`;
    } else return undefined;
    operands = [];
  }
  if (operands.length !== 0 || font === undefined || size === undefined || !Number.isFinite(size)) return undefined;
  return { font, size, colour: colour ?? '0 g' };
}

/** Where a box is drawn: the drawing's own /BBox corner, and its width and height. */
export type Box = { x: number; y: number; w: number; h: number };

/** How a box places its answer. `q` is the box's /Q: 0 left, 1 centred, 2 right. */
export type Shape = { kind: 'line'; q: 1 | 2; inset?: number } | { kind: 'comb'; q: 0 | 1 | 2; cells: number } | { kind: 'lines'; q: 0 | 1 | 2 };

/** How far a one-line answer stays from the box's edges by default: two widths of a 1 pt border, as Acrobat pads. */
export const defaultInset = 2;

/** One run of codes and where it starts on its baseline. */
export type Run = { x: number; y: number; codes: number[] };

/** An answer placed: its size, its runs, and the characters the layout went over (its work). */
export type Placed = { size: number; runs: Run[]; work: number };

/** Down to hundredths, as decision 4 floors a size; the small allowance keeps 5.6 from becoming 5.59. */
const toHundredths = (value: number) => Math.floor(value * 100 + 1e-9) / 100;

/** The baseline of one line of size `size` in a box `h` high, as qpdf places it: a line of 1.2 × size, centred. */
const lineBaseline = (h: number, size: number) => (h - 1.2 * size) / 2 + 0.2 * size;

/** Sum of the widths of `codes[from..to)`, at 1 pt. */
function widthOf(codes: readonly number[], widths: Widths, from = 0, to = codes.length): number {
  let total = 0;
  for (let at = from; at < to; at++) total += widths[codes[at]!]!;
  return total / 1000;
}

/**
 * Wraps `codes` into lines of at most `room` points at `size` (decision 4): greedy at spaces (U+0020) only, a word
 * wider than a line broken before the character that would pass it, spaces at a line's end dropped. Every line takes
 * at least one character, so there are never more lines than characters. Gives each line's [from, to).
 */
function wrap(codes: readonly number[], widths: Widths, size: number, room: number): [number, number][] {
  const lines: [number, number][] = [];
  const n = codes.length;
  let at = 0;
  while (at < n) {
    while (at < n && codes[at] === 0x20) at++;
    if (at >= n) break;
    const start = at;
    let width = 0;
    let wordEnd = -1;
    let end = n;
    let next = n;
    for (let index = start; index < n; index++) {
      const code = codes[index]!;
      const glyph = (widths[code]! * size) / 1000;
      if (index > start && width + glyph > room) {
        if (code === 0x20) {
          end = index;
          next = index;
        } else if (wordEnd > start) {
          end = wordEnd;
          next = wordEnd;
        } else {
          end = index;
          next = index;
        }
        break;
      }
      if (code === 0x20 && codes[index - 1] !== 0x20) wordEnd = index;
      width += glyph;
    }
    while (end > start && codes[end - 1] === 0x20) end--;
    lines.push([start, end]);
    at = next;
  }
  return lines;
}

/** The sizes a several-line box may take at size 0, largest first: 11, 10.5, …, 4. */
const halfSizes = Array.from({ length: (autoSize - minSize) * 2 + 1 }, (_, at) => autoSize - at / 2);

/**
 * Places an answer in a box (decision 4). One line: qpdf's baseline, centred or two border widths from the right (2 pt
 * by default), from the same inset when wider than the room. Comb: one character centred in each of `cells` cells, moved by whole cells for /Q. Several
 * lines: wrapped in the box less 2 pt a side, from the top, each line placed by /Q; lines below the box are left out.
 * `daSize` 0 sizes the answer to the box. Numbers are in the drawing's own space, from the box's corner.
 */
export function layoutAnswer(box: Box, shape: Shape, codes: readonly number[], widths: Widths, daSize: number): Placed {
  const { w, h } = box;
  let work = codes.length;
  const runs: Run[] = [];
  if (shape.kind === 'line') {
    const at1 = widthOf(codes, widths);
    const inset = shape.inset ?? defaultInset;
    const size = daSize > 0 ? daSize : Math.max(minSize, toHundredths(Math.min(autoSize, (h - 2) / 1.2, at1 > 0 ? (w - 2 * inset) / at1 : Infinity)));
    const tw = at1 * size;
    // Two border widths in from the right; an answer wider than the room starts at the inset (stage 2, UX).
    const x = tw > w - 2 * inset ? inset : shape.q === 1 ? (w - tw) / 2 : w - inset - tw;
    if (codes.length > 0) runs.push({ x: box.x + x, y: box.y + lineBaseline(h, size), codes: [...codes] });
    return { size, runs, work };
  }
  if (shape.kind === 'comb') {
    const cell = w / shape.cells;
    let widest = 0;
    for (const code of codes) widest = Math.max(widest, widths[code]! / 1000);
    const size = daSize > 0 ? daSize : Math.max(minSize, toHundredths(Math.min(autoSize, (h - 2) / 1.2, widest > 0 ? cell / widest : Infinity)));
    const n = Math.min(codes.length, shape.cells);
    const start = shape.q === 0 ? 0 : shape.q === 1 ? Math.floor((shape.cells - n) / 2) : shape.cells - n;
    const y = box.y + lineBaseline(h, size);
    for (let at = 0; at < n; at++) {
      const glyph = (widths[codes[at]!]! * size) / 1000;
      runs.push({ x: box.x + (start + at) * cell + (cell - glyph) / 2, y, codes: [codes[at]!] });
    }
    return { size, runs, work };
  }
  // Several lines: the work is each wrapping pass, at most four to size the answer and one to draw it.
  work = 0;
  const room = w - 4;
  let size = daSize;
  if (daSize <= 0) {
    size = minSize;
    if (room > 0) {
      // The largest half point at which the wrapped lines fit, by halving the 15 sizes: at most four passes.
      let low = 0;
      let high = halfSizes.length - 1;
      let found = -1;
      while (low <= high) {
        const middle = (low + high) >> 1;
        const each = halfSizes[middle]!;
        work += codes.length;
        if (wrap(codes, widths, each, room).length * 1.2 * each <= h - 4) {
          found = middle;
          high = middle - 1;
        } else low = middle + 1;
      }
      if (found >= 0) size = halfSizes[found]!;
    }
  }
  work += codes.length;
  const first = h - 2 - 0.8 * size;
  const lines = wrap(codes, widths, size, room);
  for (let line = 0; line < lines.length; line++) {
    const y = first - line * 1.2 * size;
    if (y + 0.8 * size <= 0) break;
    const [from, to] = lines[line]!;
    const lw = widthOf(codes, widths, from, to) * size;
    const x = lw > room || shape.q === 0 ? 2 : shape.q === 1 ? 2 + (room - lw) / 2 : w - 2 - lw;
    runs.push({ x: box.x + x, y: box.y + y, codes: codes.slice(from, to) });
  }
  return { size, runs, work };
}

const notFinite = 'A drawing held a number it cannot write.';

/**
 * A number as drawing instructions write it: at most three decimals, never an exponent, no minus zero. Throws a fixed
 * sentence for anything not finite, or too large to write without an exponent, so neither can be written.
 */
export function writeNumber(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e15) throw new Error(notFinite);
  const rounded = Math.round(value * 1000) / 1000;
  if (rounded === 0) return '0';
  const text = rounded.toFixed(3).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
}

/** A run of codes as a literal string: printable ASCII as itself, `(`, `)` and `\` escaped, every other byte as \ddd. */
export function escapeCodes(codes: readonly number[]): string {
  let text = '(';
  for (const code of codes) {
    if (code === 0x28 || code === 0x29 || code === 0x5c) text += `\\${String.fromCharCode(code)}`;
    else if (code >= 0x20 && code <= 0x7e) text += String.fromCharCode(code);
    else text += `\\${code.toString(8).padStart(3, '0')}`;
  }
  return `${text})`;
}

/**
 * The /Tx part's drawing instructions (decision 4): the full text state set inside BT, so nothing the old drawing set
 * reaches the answer; the /DA's colour (or `0 g`); the font at the placed size; one Tm and Tj a run. An answer with no
 * runs gives an empty part.
 */
export function textPart(da: DaParts, placed: Placed): string {
  if (placed.runs.length === 0) return '/Tx BMC EMC';
  let text = `/Tx BMC q BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts ${da.colour} /${da.font} ${writeNumber(placed.size)} Tf`;
  for (const run of placed.runs) text += ` 1 0 0 1 ${writeNumber(run.x)} ${writeNumber(run.y)} Tm ${escapeCodes(run.codes)} Tj`;
  return `${text} ET Q EMC`;
}
