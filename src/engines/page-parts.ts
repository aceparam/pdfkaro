// What a PDF page is made of (add-pdf-to-office, design decision 3): its words with their places, fonts and colours, the
// straight lines and filled boxes on it, and where its pictures and drawings are. Read from PDF.js's own text and
// drawing steps, in points from the page's top left corner as the page is shown. Shared by PDF to Word, Excel and
// PowerPoint; page-layout.ts puts the parts in order.
//
// A page's words and drawing steps are counted against one job's budget, so a crafted file stops the job in good time.

import type { OpenDocument, PdfjsGuard } from './thumbnail';
import { markUnnamed } from '../widget/marks';
import { OutputTooLarge } from '../widget/zip-limits';

export type Box = { x: number; y: number; width: number; height: number };
export type Word = {
  text: string;
  x: number;
  /** Its base line. */
  y: number;
  width: number;
  size: number;
  font: string;
  family: 'sans' | 'serif' | 'mono';
  bold: boolean;
  italic: boolean;
  /** Six hexadecimal digits. */
  colour: string;
  /** The colour of the box right behind it, where there is one that is not white. */
  behind: string | undefined;
  /** Whether that box is a bar across much of the page. */
  bar: boolean;
  /** Drawn with no ink, as the words under a scan are. */
  unseen: boolean;
  /** Under a box drawn after it. */
  covered: boolean;
  /** How far it is turned clockwise, in whole degrees. */
  turn: number;
  /** An item that holds nothing but spaces is not a word; this says one stood before. */
  spaced: boolean;
  rtl: boolean;
  underline: boolean;
  strike: boolean;
  /** In a form field or a note, not among the page's own words. */
  note: boolean;
};
export type Rule = { across: boolean; at: number; from: number; to: number };
export type Fill = Box & { colour: string; index: number; /** Drawn with something of what is under it showing through, as a highlight is. */ clear?: true };
export type Parts = { width: number; height: number; words: Word[]; rules: Rule[]; fills: Fill[]; pictures: Box[]; drawings: Box[]; /** Whether letters cut the shape of what is drawn after them. */ cuts: boolean };
/** Words in a form field or a note, which PDF.js gives with the drawing and not with the text. */
type Note = { text: string; x: number; y: number; width: number; size: number; font: string; colour: string };

/** The most words and drawing steps one job reads, and the most rules, boxes and drawings kept of one page. */
export const maxWords = 5_000_000;
export const maxSteps = 50_000_000;
/** The most words on one page: no page a person reads has as many. */
export const maxPageWords = 100_000;
const maxKept = 20_000;

/** Counts a whole job's words and steps. */
export class PartsBudget {
  private words = 0;
  private steps = 0;
  constructor(private readonly most: { words?: number; steps?: number } = {}) {}
  spend(words: number, steps: number): void {
    this.words += words;
    this.steps += steps;
    if (this.words > (this.most.words ?? maxWords) || this.steps > (this.most.steps ?? maxSteps)) throw new OutputTooLarge();
  }
}

type Matrix = [number, number, number, number, number, number];
const times = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const at = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as const;
const matrixFrom = (value: unknown): Matrix | undefined => {
  const list = value && typeof value === 'object' ? Array.from(value as ArrayLike<number>).slice(0, 6) : [];
  return list.length === 6 && list.every((each) => Number.isFinite(each)) ? (list as Matrix) : undefined;
};

// PDF.js's numbers for its drawing steps (its OPS), for the version this site pins; a test holds them to it.
export const steps = { lineWidth: 2, gState: 9, save: 10, restore: 11, transform: 12, charSpacing: 33, wordSpacing: 34, hScale: 35, leading: 36, font: 37, renderingMode: 38, rise: 39, moveText: 40, leadingMoveText: 41, textMatrix: 42, nextLine: 43, showText: 44, showSpacedText: 45, nextLineShowText: 46, nextLineSetSpacingShowText: 47, beginText: 31, fillColorN: 55, strokeColorN: 53, strokeRGB: 58, fillRGB: 59, shadingFill: 62, formBegin: 74, formEnd: 75, beginGroup: 76, endGroup: 77, beginAnnotation: 80, endAnnotation: 81, maskImage: 83, maskImageGroup: 84, image: 85, inlineImage: 86, inlineImageGroup: 87, imageRepeat: 88, maskImageRepeat: 89, solidMask: 90, path: 91, strokeTransparent: 92, fillTransparent: 93 } as const;
/** The steps that end a path by filling it, by drawing its line, or both. */
const fillSteps = new Set([22, 23, 24, 25, 26, 27, 94]);
const strokeSteps = new Set([20, 21, 24, 25, 26, 27]);
/** The steps that put words on the page, left out of a picture of what is behind them. */
const textSteps: ReadonlySet<number> = new Set([steps.showText, steps.showSpacedText, steps.nextLineShowText, steps.nextLineSetSpacingShowText]);

/**
 * Leaves out the steps that write a page's own words, for a picture of what is behind them (thumbnail.ts's `paint`). Words
 * in form fields and notes stay: they are not among the page's own. Made afresh for each drawing.
 */
export function withoutWords(): (index: number, steps: unknown) => boolean {
  // PDF.js hands the same list over as it grows, and asks for its steps in order: each is looked at once.
  const inNotes: boolean[] = [];
  let depth = 0;
  return (index, list) => {
    const { fnArray } = list as { fnArray: ArrayLike<number> };
    for (let at = inNotes.length; at <= index; at++) {
      if (fnArray[at] === steps.beginAnnotation) depth++;
      else if (fnArray[at] === steps.endAnnotation) depth = Math.max(0, depth - 1);
      inNotes.push(depth > 0);
    }
    return inNotes[index]! || !textSteps.has(fnArray[index] ?? -1);
  };
}

type State = { matrix: Matrix; fill: string | undefined; stroke: string | undefined; clear: number; blends: boolean; line: number; fontSize: number; charSpacing: number; wordSpacing: number; hScale: number; leading: number; mode: number; rise: number; font: string };
type Run = { x: number; end: number; y: number; colour: string | undefined; unseen: boolean; index: number; /** How many letters it holds, spaces not counted. */ letters: number };

const hex = (value: unknown): string | undefined => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1).toUpperCase() : undefined);

type Steps = { fnArray: ArrayLike<number>; argsArray: ArrayLike<ArrayLike<unknown> | null> };
type Item = { str?: unknown; transform?: unknown; width?: unknown; fontName?: unknown; dir?: unknown; hasEOL?: unknown };
type PdfPage = {
  getViewport(options: { scale: number }): { width: number; height: number; transform?: unknown };
  getOperatorList(options?: object): Promise<Steps>;
  streamTextContent(): ReadableStream<{ items?: unknown; styles?: unknown }>;
  commonObjs: { has(name: string): boolean; get(name: string): unknown };
};

const boxOf = (points: readonly (readonly [number, number])[]): Box => {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
};
/** What of a box is on the page, or nothing. */
function onPage(box: Box, width: number, height: number): Box | undefined {
  const [x, y] = [Math.max(0, box.x), Math.max(0, box.y)];
  const made = { x, y, width: Math.min(width, box.x + box.width) - x, height: Math.min(height, box.y + box.height) - y };
  return made.width >= 0 && made.height >= 0 ? made : undefined;
}

/** Reads one page's parts. */
export function readParts(doc: OpenDocument, page: number, budget: PartsBudget): Promise<Parts> {
  return doc.study(page, (pdfPage, guard) => partsOf(pdfPage as PdfPage, guard, budget));
}

async function partsOf(page: PdfPage, guard: PdfjsGuard, budget: PartsBudget): Promise<Parts> {
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const view = matrixFrom(viewport.transform);
  if (!view || !(width > 0) || !(height > 0)) throw new Error('The page has no size.');
  const list = await guard(page.getOperatorList());
  const parts: Parts = { width, height, words: [], rules: [], fills: [], pictures: [], drawings: [], cuts: false };
  const notes: Note[] = [];
  const runs = walk(list, view, parts, budget, notes);

  const fonts = new Map<string, Pick<Word, 'font' | 'family' | 'bold' | 'italic'>>();
  const fontOf = (key: string, styles: Record<string, { fontFamily?: unknown } | undefined>) => {
    let font = fonts.get(key);
    if (font) return font;
    const held = (page.commonObjs.has(key) ? page.commonObjs.get(key) : undefined) as { name?: unknown; bold?: unknown; black?: unknown; italic?: unknown } | undefined;
    const name = typeof held?.name === 'string' ? held.name.slice(0, 200).replace(/^[A-Z]{6}\+/, '') : '';
    const plain = styles[key]?.fontFamily;
    const family = plain === 'monospace' || /cour|mono|consol/i.test(name) ? 'mono' : /arial|helvet|calibri|verdana|sans|tahoma|segoe|carlito|aptos|roboto|open ?sans|lato|inter/i.test(name) ? 'sans' : plain === 'serif' || /times|serif|georgia|garamond|cambria|roman|palat|book/i.test(name) ? 'serif' : 'sans';
    font = { font: nameOf(name, family), family, bold: held?.bold === true || held?.black === true || /bold|black|heavy|semibold|demi/i.test(name), italic: held?.italic === true || /italic|oblique/i.test(name) };
    fonts.set(key, font);
    return font;
  };

  const down = parts.rules.filter((rule) => !rule.across).sort((a, b) => a.at - b.at);
  /** Whether a line stands down the page between two places on a line of words: they are in two cells of a table. */
  const parted = (from: number, to: number, y: number): boolean => {
    let [low, high] = [0, down.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (down[middle]!.at < from) low = middle + 1;
      else high = middle;
    }
    for (let place = low; place < down.length && down[place]!.at <= to; place++) {
      budget.spend(0, 1);
      if (down[place]!.from <= y && down[place]!.to >= y - 2) return true;
    }
    return false;
  };
  /** An item's words, cut where their colour changes or a table's line stands between them: PDF.js joins words of one font whatever is between. */
  const pieces = (text: string, x: number, wide: number, y: number, size: number): { text: string; x: number; y: number; width: number; run: Run | undefined }[] => {
    const whole = [{ text, x, y, width: wide, run: runs.at(x, y) }];
    const own = runs.between(x, x + wide, y, size * 0.35, 2_000, budget);
    if (own.length < 2 || own.length > 2_000) return whole;
    const cut = own.map((run, place) => place > 0 && (run.colour !== own[place - 1]!.colour || run.unseen !== own[place - 1]!.unseen || (down.length > 0 && parted(own[place - 1]!.end - 1, run.x + 1, y))));
    if (!cut.includes(true)) return whole;
    budget.spend(0, own.length + text.length);
    // Only when the runs hold just the item's letters can a cut be placed with certainty.
    if (own.reduce((sum, run) => sum + run.letters, 0) !== lettersOf(text)) return whole;
    const out: typeof whole = [];
    let [from, at] = [0, 0];
    for (let place = 0; place < own.length; ) {
      const first = own[place]!;
      let letters = 0;
      do letters += own[place++]!.letters;
      while (place < own.length && !cut[place]);
      while (at < text.length && (letters > 0 || /\s/.test(text[at]!))) if (!/\s/.test(text[at++]!)) letters--;
      const end = Math.min(own[place]?.x ?? x + wide, own[place - 1]!.end);
      if (at > from) out.push({ text: text.slice(from, at), x: first.x, y: first.y, width: Math.max(0, end - first.x), run: first });
      from = at;
    }
    return out;
  };

  const reader = page.streamTextContent().getReader();
  let spaced = false;
  const styles: Record<string, { fontFamily?: unknown } | undefined> = {};
  try {
    for (;;) {
      const { value, done } = await guard(reader.read());
      if (done) break;
      if (value?.styles && typeof value.styles === 'object') Object.assign(styles, value.styles);
      const items = Array.isArray(value?.items) ? (value.items as Item[]) : [];
      budget.spend(items.length, 0);
      for (const item of items) {
        if (typeof item?.str !== 'string') continue;
        const own = matrixFrom(item.transform);
        if (item.str.trim() === '' || !own) {
          spaced ||= item.str !== '' || item.hasEOL === true;
          continue;
        }
        const placed = times(view, own);
        const size = Math.hypot(placed[2], placed[3]);
        let wide = typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0;
        const [x, y] = [placed[4], placed[5]];
        // Words with no height, or that start off the page, are not ones a reader shows.
        if (!(size >= 1 && size < 2000) || x < -size || x > width + 1 || y < -1 || y > height + size) {
          spaced = true;
          continue;
        }
        if (parts.words.length >= maxPageWords) throw new OutputTooLarge();
        // A space at the end is not part of the word's width, so lines set flush right are seen to be.
        const trailing = item.str.length - item.str.trimEnd().length;
        wide = Math.max(wide * 0.5, wide - trailing * size * 0.26);
        const turn = (Math.round((Math.atan2(placed[1], placed[0]) * 180) / Math.PI) + 360) % 360;
        // The bullets of Symbol and Wingdings, which PDF.js gives by their places in those fonts.
        const text = markUnnamed(item.str).replace(/\uF0B7/g, '\u2022').replace(/\uF0A7/g, '\u25AA');
        const font = fontOf(typeof item.fontName === 'string' ? item.fontName : '', styles);
        const rtl = item.dir === 'rtl';
        for (const piece of turn === 0 && !rtl ? pieces(text, x, wide, y, size) : [{ text, x, y, width: wide, run: runs.at(x, y) }]) {
          const { run } = piece;
          const middle = turn === 0 ? [piece.x + piece.width / 2, y - size * 0.3] : [x, y];
          const under = run ? parts.fills.findLast((fill) => fill.index < run.index && holds(fill, middle[0]!, middle[1]!)) : undefined;
          parts.words.push({ text: piece.text, x: piece.x, y: piece.y, width: piece.width, size, ...font, colour: run?.colour ?? '000000', behind: under && under.colour !== 'FFFFFF' ? under.colour : undefined, bar: (under?.width ?? 0) > width * 0.4, unseen: run?.unseen ?? false, covered: run ? covers(parts.fills, run.index, turn === 0 ? [piece.x + size * 0.1, piece.x + piece.width - size * 0.1] : [x, x], middle[1]!) : false, turn, spaced, rtl, underline: false, strike: false, note: false });
          spaced = false;
        }
        // Looking through the page's boxes for each word is quick work, but on a page full of both it is not nothing.
        budget.spend(0, Math.ceil(parts.fills.length / 16));
        spaced = item.hasEOL === true;
      }
    }
  } catch (error) {
    void reader.cancel(new Error('The text is no longer read.')).catch(() => {});
    throw error;
  }
  for (const { font, text, ...note } of notes) {
    if (parts.words.length >= maxPageWords) throw new OutputTooLarge();
    parts.words.push({ ...note, text: markUnnamed(text), ...fontOf(font, styles), behind: undefined, bar: false, unseen: false, covered: false, turn: 0, spaced: true, rtl: false, underline: false, strike: false, note: true });
  }
  markLines(parts, budget);
  return parts;
}

/** Words with a line just under them or through them, and those lines taken out of the page's own. */
function markLines(parts: Parts, budget: PartsBudget): void {
  const across = parts.rules.filter((rule) => rule.across).sort((a, b) => a.at - b.at);
  if (across.length === 0) return;
  const used = new Set<Rule>();
  for (const word of parts.words) {
    if (word.turn !== 0) continue;
    const middle = word.x + word.width / 2;
    // Only the lines from just over its middle to just under its foot, however tall it is.
    let [low, high] = [0, across.length];
    while (low < high) {
      const place = (low + high) >> 1;
      if (across[place]!.at < word.y - 0.42 * word.size) low = place + 1;
      else high = place;
    }
    let place = low;
    for (; place < across.length && across[place]!.at < word.y + 0.2 * word.size; place++) {
      const rule = across[place]!;
      // A line far longer than the word is a border, unless it is as long as a run of words.
      if (rule.from > middle || rule.to < middle || rule.from < word.x - 300) continue;
      const below = (rule.at - word.y) / word.size;
      if (below > 0.03 && below < 0.2) word.underline = true;
      else if (below < -0.15 && below > -0.42) word.strike = true;
      else continue;
      used.add(rule);
    }
    budget.spend(0, 1 + place - low);
  }
  if (used.size > 0) parts.rules = parts.rules.filter((rule) => !used.has(rule));
}

const holds = (box: Box, x: number, y: number) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
/** Whether one box drawn later hides words from one end to the other. Words covered in part are kept whole, so no word a reader shows is lost. */
const covers = (fills: readonly Fill[], index: number, [from, to]: readonly [number, number], y: number) => {
  for (let place = fills.length - 1; place >= 0 && fills[place]!.index > index; place--) {
    const fill = fills[place]!;
    if (!fill.clear && holds(fill, Math.min(from, to), y) && holds(fill, Math.max(from, to), y)) return true;
  }
  return false;
};

/** Fonts a computer is likely to have, by their names in a PDF; the ones after `=` are close stand-ins made to the same widths. */
const known = new Map(
  'Aptos,Arial,Arial Black,Arial Narrow,Bahnschrift,Book Antiqua,Bookman Old Style,Calibri,Cambria,Candara,Century,Century Gothic,Comic Sans MS,Consolas,Constantia,Corbel,Courier New,Franklin Gothic,Garamond,Georgia,Gill Sans MT,Helvetica Neue,Impact,Lucida Console,Lucida Sans,Mangal,Microsoft Sans Serif,Nirmala UI,Open Sans,Palatino Linotype,Roboto,Segoe UI,SimSun,Sylfaen,Tahoma,Times New Roman,Trebuchet MS,Verdana,Arimo=Arial,Helvetica=Arial,Liberation Sans=Arial,Nimbus Sans=Arial,Carlito=Calibri,Caladea=Cambria,Courier=Courier New,Cousine=Courier New,Liberation Mono=Courier New,Nimbus Mono PS=Courier New,Times=Times New Roman,Tinos=Times New Roman,Liberation Serif=Times New Roman,Nimbus Roman=Times New Roman,Times New Roman PS=Times New Roman'
    .split(',')
    .map((each) => each.split('='))
    .map(([name, same]) => [name!.replace(/ /g, '').toLowerCase(), same ?? name!]),
);
const usual = { sans: 'Arial', serif: 'Times New Roman', mono: 'Courier New' };
/** The font to ask an Office program for: the PDF's own when it is a common one, else the usual one of its family. */
export function nameOf(name: string, family: Word['family']): string {
  const base = name.replace(/[,-].*$/, '').replace(/ /g, '').toLowerCase();
  return known.get(base) ?? known.get(base.replace(/mt$|ps$/, '')) ?? known.get(base.replace(/(?:bold|italic|oblique|regular|light|medium|semibold)+(?:mt)?$/, '')) ?? usual[family];
}

/** How many letters words hold, spaces not counted. */
const lettersOf = (text: string) => text.replace(/\s+/g, '').length;

/** Runs of words by their height on the page, asked for by where one starts. */
class Runs {
  private readonly rows = new Map<number, Run[]>();
  private sorted = false;
  add(run: Run): void {
    const row = Math.round(run.y);
    const list = this.rows.get(row);
    if (list) list.push(run);
    else this.rows.set(row, [run]);
  }
  private sort(): void {
    if (this.sorted) return;
    for (const list of this.rows.values()) list.sort((a, b) => a.x - b.x || a.index - b.index);
    this.sorted = true;
  }
  /** The runs that start from `x` to `end` on one line, in order, at most `most` of them. */
  between(x: number, end: number, y: number, near: number, most: number, budget: PartsBudget): Run[] {
    this.sort();
    const out: Run[] = [];
    for (let row = Math.round(y - near); row <= Math.round(y + near); row++) {
      const list = this.rows.get(row) ?? [];
      let [low, high] = [0, list.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (list[middle]!.x < x - 0.6) low = middle + 1;
        else high = middle;
      }
      let place = low;
      for (; place < list.length && list[place]!.x < end && out.length <= most; place++) if (Math.abs(list[place]!.y - y) <= near) out.push(list[place]!);
      budget.spend(0, place - low);
    }
    out.sort((a, b) => a.x - b.x || a.index - b.index);
    return out;
  }
  at(x: number, y: number): Run | undefined {
    this.sort();
    let best: Run | undefined;
    for (const row of [Math.round(y), Math.round(y) - 1, Math.round(y) + 1]) {
      const list = this.rows.get(row);
      if (!list) continue;
      let [low, high] = [0, list.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (list[middle]!.x <= x + 0.6) low = middle + 1;
        else high = middle;
      }
      for (let place = low - 1; place >= Math.max(0, low - 8); place--) {
        const run = list[place]!;
        if (run.end < x - 0.6) continue;
        if (!best || Math.abs(run.x - x) < Math.abs(best.x - x) - 0.05 || (Math.abs(run.x - x) < Math.abs(best.x - x) + 0.05 && run.index > best.index)) best = run;
      }
      if (best) return best;
    }
    return best;
  }
}

/** Follows the drawing steps, keeping where things are. */
function walk(list: Steps, view: Matrix, parts: Parts, budget: PartsBudget, notes: Note[]): Runs {
  const runs = new Runs();
  const { width, height } = parts;
  const fresh = (): State => ({ matrix: view, fill: '000000', stroke: '000000', clear: 0, blends: false, line: 1, fontSize: 0, charSpacing: 0, wordSpacing: 0, hScale: 1, leading: 0, mode: 0, rise: 0, font: '' });
  let state = fresh();
  const kept: State[] = [];
  let text: Matrix = [1, 0, 0, 1, 0, 0];
  let [x, y, lineX, lineY] = [0, 0, 0, 0];
  const count = list.fnArray.length;
  budget.spend(0, count);
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  const show = (glyphs: unknown, index: number) => {
    if (!Array.isArray(glyphs)) return;
    budget.spend(0, glyphs.length);
    const whole = times(state.matrix, text);
    const from = x;
    let [shown, letters] = [false, 0];
    let said = '';
    for (const glyph of glyphs as unknown[]) {
      if (typeof glyph === 'number') x -= (glyph / 1000) * state.fontSize * state.hScale;
      else if (glyph && typeof glyph === 'object') {
        const own = glyph as { width?: unknown; isSpace?: unknown; unicode?: unknown };
        shown = true;
        if (typeof own.unicode === 'string') {
          letters += lettersOf(own.unicode);
          if (inNotes > 0) said += own.unicode;
        }
        x += ((number(own.width) / 1000) * state.fontSize + state.charSpacing + (own.isSpace ? state.wordSpacing : 0)) * state.hScale;
      }
    }
    if (!shown) return;
    if (state.mode >= 4) parts.cuts = true;
    const size = Math.hypot(whole[2], whole[3]) * state.fontSize;
    if (/\S/.test(said) && size >= 1 && size < 2000 && Math.abs(whole[1]) < 0.01 && state.mode !== 3 && notes.length < maxKept) {
      const [nx, ny] = at(whole, from, y + state.rise);
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) notes.push({ text: said, x: nx, y: ny, width: at(whole, x, 0)[0] - nx, size, font: state.font, colour: state.fill ?? '000000' });
    }
    const [x1, y1] = at(whole, from, y + state.rise);
    const [x2] = at(whole, x, y + state.rise);
    runs.add({ x: Math.min(x1, x2), end: Math.max(x1, x2), y: y1, colour: state.fill, unseen: state.mode === 3 || state.mode === 7 || state.clear > 0.95, index, letters });
  };
  let inNotes = 0;
  const pictureAt = (matrix: Matrix) => {
    const box = onPage(boxOf([at(matrix, 0, 0), at(matrix, 1, 0), at(matrix, 0, 1), at(matrix, 1, 1)]), width, height);
    if (box && box.width > 2 && box.height > 2 && parts.pictures.length < maxKept) parts.pictures.push(box);
  };
  for (let index = 0; index < count; index++) {
    const args = list.argsArray[index] ?? [];
    switch (list.fnArray[index]) {
      case steps.save:
      case steps.beginGroup:
        if (kept.length < 10_000) kept.push({ ...state });
        break;
      case steps.restore:
      case steps.endGroup:
      case steps.formEnd:
        state = kept.pop() ?? state;
        break;
      case steps.formBegin: {
        if (kept.length < 10_000) kept.push({ ...state });
        const own = matrixFrom(args[0]);
        if (own) state.matrix = times(state.matrix, own);
        break;
      }
      case steps.beginAnnotation: {
        // Notes and form fields start from the page again, whatever came before.
        inNotes++;
        kept.push({ ...state });
        state = fresh();
        for (const each of [args[2], args[3]]) {
          const own = matrixFrom(each);
          if (own) state.matrix = times(state.matrix, own);
        }
        break;
      }
      case steps.endAnnotation:
        inNotes = Math.max(0, inNotes - 1);
        state = kept.pop() ?? state;
        break;
      case steps.transform: {
        const own = matrixFrom(args);
        if (own) state.matrix = times(state.matrix, own);
        break;
      }
      case steps.lineWidth:
        state.line = number(args[0]);
        break;
      case steps.gState:
        for (const pair of Array.isArray(args[0]) ? (args[0] as unknown[]) : []) {
          if (!Array.isArray(pair)) continue;
          if (pair[0] === 'ca') state.clear = 1 - Math.max(0, Math.min(1, number(pair[1])));
          else if (pair[0] === 'BM') state.blends = pair[1] !== 'source-over' && pair[1] !== 'Normal';
          else if (pair[0] === 'LW') state.line = number(pair[1]);
          else if (pair[0] === 'Font' && Array.isArray(pair[1])) state.fontSize = number(pair[1][1]);
        }
        break;
      case steps.fillRGB:
        state.fill = hex(args[0]);
        break;
      case steps.strokeRGB:
        state.stroke = hex(args[0]);
        break;
      case steps.fillColorN:
      case steps.fillTransparent:
        state.fill = undefined;
        break;
      case steps.strokeColorN:
      case steps.strokeTransparent:
        state.stroke = undefined;
        break;
      case steps.charSpacing:
        state.charSpacing = number(args[0]);
        break;
      case steps.wordSpacing:
        state.wordSpacing = number(args[0]);
        break;
      case steps.hScale:
        state.hScale = number(args[0]) / 100 || 1;
        break;
      case steps.leading:
        state.leading = -number(args[0]);
        break;
      case steps.font:
        state.fontSize = number(args[1]);
        if (typeof args[0] === 'string') state.font = args[0];
        break;
      case steps.renderingMode:
        state.mode = number(args[0]);
        break;
      case steps.rise:
        state.rise = number(args[0]);
        break;
      case steps.beginText:
        text = [1, 0, 0, 1, 0, 0];
        [x, y, lineX, lineY] = [0, 0, 0, 0];
        break;
      case steps.textMatrix:
        text = matrixFrom(args[0]) ?? matrixFrom(args) ?? text;
        [x, y, lineX, lineY] = [0, 0, 0, 0];
        break;
      case steps.leadingMoveText:
        state.leading = number(args[1]);
        x = lineX += number(args[0]);
        y = lineY += number(args[1]);
        break;
      case steps.moveText:
        x = lineX += number(args[0]);
        y = lineY += number(args[1]);
        break;
      case steps.nextLine:
        x = lineX;
        y = lineY += state.leading;
        break;
      case steps.showText:
      case steps.showSpacedText:
        show(args[0], index);
        break;
      case steps.nextLineShowText:
        x = lineX;
        y = lineY += state.leading;
        show(args[0], index);
        break;
      case steps.nextLineSetSpacingShowText:
        state.wordSpacing = number(args[0]);
        state.charSpacing = number(args[1]);
        x = lineX;
        y = lineY += state.leading;
        show(args[2], index);
        break;
      case steps.image:
      case steps.inlineImage:
      case steps.maskImage:
      case steps.solidMask:
        pictureAt(state.matrix);
        break;
      case steps.inlineImageGroup:
      case steps.maskImageGroup: {
        const list = (Array.isArray(args[1]) ? args[1] : Array.isArray(args[0]) ? args[0] : []) as { transform?: unknown }[];
        budget.spend(0, list.length);
        for (const each of list) {
          const own = matrixFrom(each?.transform);
          if (own) pictureAt(times(state.matrix, own));
        }
        break;
      }
      case steps.imageRepeat:
      case steps.maskImageRepeat: {
        const mask = list.fnArray[index] === steps.maskImageRepeat;
        const own: Matrix = mask ? [number(args[1]), number(args[2]), number(args[3]), number(args[4]), 0, 0] : [number(args[1]), 0, 0, number(args[2]), 0, 0];
        const places = args[mask ? 5 : 3] as ArrayLike<number> | undefined;
        budget.spend(0, places?.length ?? 0);
        for (let place = 0; places && place + 1 < places.length; place += 2) pictureAt(times(state.matrix, [own[0], own[1], own[2], own[3], number(places[place]), number(places[place + 1])]));
        break;
      }
      case steps.path:
        path(args, index);
        break;
      default:
    }
  }
  return runs;

  function path(args: ArrayLike<unknown>, index: number): void {
    const end = number(args[0]);
    const data = (args[1] as ArrayLike<unknown> | undefined)?.[0] as ArrayLike<number> | null | undefined;
    const fills = fillSteps.has(end) && state.fill !== undefined && state.clear < 0.95;
    const strokes = strokeSteps.has(end);
    const see = state.clear > 0.05 || state.blends ? { clear: true as const } : {};
    if (!data || typeof data.length !== 'number' || !(fillSteps.has(end) || strokes)) return;
    budget.spend(0, data.length * 2);
    const { matrix } = state;
    const pieces: (readonly [number, number])[][] = [];
    /** The points that bend curves, which a curve itself need not reach. */
    const bends: (readonly [number, number])[] = [];
    const bend = (...points: (readonly [number, number])[]) => {
      const piece = pieces.at(-1);
      const all = piece?.at(-1) ? [piece.at(-1)!, ...points] : points;
      bends.push(...points.slice(0, -1));
      // Eight places along the curve say how far it reaches, by halving between its points.
      for (let step = 1; step <= 8 && piece; step++) {
        let held = all;
        while (held.length > 1) held = held.slice(1).map(([px, py], index) => [held[index]![0] + ((px - held[index]![0]) * step) / 8, held[index]![1] + ((py - held[index]![1]) * step) / 8] as const);
        piece.push(held[0]!);
      }
    };
    let [curved, straights] = [false, 0];
    let start: readonly [number, number] | undefined;
    for (let place = 0; place < data.length; ) {
      const kind = data[place++];
      if (kind === 0) pieces.push([(start = at(matrix, data[place]!, data[place + 1]!))]);
      else if (kind === 1) {
        straights++;
        pieces.at(-1)?.push(at(matrix, data[place]!, data[place + 1]!));
      }
      else if (kind === 2) {
        curved = true;
        bend(at(matrix, data[place]!, data[place + 1]!), at(matrix, data[place + 2]!, data[place + 3]!), at(matrix, data[place + 4]!, data[place + 5]!));
      } else if (kind === 3) {
        curved = true;
        bend(at(matrix, data[place]!, data[place + 1]!), at(matrix, data[place + 2]!, data[place + 3]!));
      } else if (kind === 4) {
        if (start) pieces.at(-1)?.push(start);
      } else return;
      place += kind === 2 ? 6 : kind === 3 ? 4 : kind === 4 ? 0 : 2;
    }
    const keep = (rule: Rule) => {
      if (parts.rules.length < maxKept && rule.to - rule.from > 3) parts.rules.push(rule);
    };
    // A box with round corners: every point, and every point that bends it, is on its edges, and two sides at least are straight.
    if (curved && pieces.length === 1 && straights >= 2) {
      const box = boxOf(pieces[0]!);
      const edge = ([px, py]: readonly [number, number]) => Math.min(Math.abs(px - box.x), Math.abs(px - box.x - box.width), Math.abs(py - box.y), Math.abs(py - box.y - box.height)) < 0.5;
      const shown = bends.every(edge) ? onPage(box, width, height) : undefined;
      if (shown) {
        if (fills && parts.fills.length < maxKept) parts.fills.push({ ...shown, colour: state.fill!, index, ...see });
        return;
      }
    }
    let drawing = curved;
    for (const piece of pieces) {
      const box = boxOf(piece);
      if (!Number.isFinite(box.width) || !Number.isFinite(box.height)) continue;
      const straight = piece.every(([px, py], place) => place === 0 || Math.abs(px - piece[place - 1]![0]) < 0.3 || Math.abs(py - piece[place - 1]![1]) < 0.3);
      if (!straight) drawing = true;
      if (!straight || curved) continue;
      if (fills && piece.length >= 4) {
        if (box.height <= 3 && box.width > box.height * 2) keep({ across: true, at: box.y + box.height / 2, from: box.x, to: box.x + box.width });
        else if (box.width <= 3 && box.height > box.width * 2) keep({ across: false, at: box.x + box.width / 2, from: box.y, to: box.y + box.height });
        else {
          const shown = onPage(box, width, height);
          if (shown && piece.length <= 6 && parts.fills.length < maxKept) parts.fills.push({ ...shown, colour: state.fill!, index, ...see });
          else if (piece.length > 6) drawing = true;
        }
      }
      if (strokes) {
        for (let place = 1; place < piece.length; place++) {
          const [a, b] = [piece[place - 1]!, piece[place]!];
          if (Math.abs(a[1] - b[1]) < 0.3) keep({ across: true, at: a[1], from: Math.min(a[0], b[0]), to: Math.max(a[0], b[0]) });
          else keep({ across: false, at: a[0], from: Math.min(a[1], b[1]), to: Math.max(a[1], b[1]) });
        }
      }
    }
    if (drawing && (state.fill !== undefined || strokes)) {
      const box = onPage(boxOf(pieces.flat()), width, height);
      if (box && parts.drawings.length < maxKept) parts.drawings.push(box);
    }
  }
}
