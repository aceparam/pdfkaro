// Setting words out on pages for the Office and web page converters (add-office-to-pdf, design decision 6): a
// paragraph's runs become lines (`layLines`), and a document's blocks (paragraphs, tables, pictures, breaks) become
// slabs placed one under another, page after page (`Flow`). The writer measures and draws; nothing here reads a file.
//
// Every step moves on: a line holds at least one letter, a slab taller than a page is split or drawn on a page of its
// own, and nothing is laid out twice to be measured.

import { cleanText, rightToLeft, standard, type PdfWriter, type PlacedPicture, type TextStyle } from './pdf-draw';

export type Inline =
  | { kind: 'text'; text: string; style: TextStyle }
  | { kind: 'picture'; picture: PlacedPicture; width: number; height: number }
  | { kind: 'break' }
  | { kind: 'tab'; style: TextStyle };

export type TabStop = { at: number; kind: 'left' | 'right' | 'centre'; dots?: boolean };
export type Align = 'left' | 'right' | 'centre' | 'justify';
export type LineOptions = { first?: number; tabs?: readonly TabStop[]; align?: Align; rtl?: boolean };

export type Piece = { x: number; width: number; text?: string; style?: TextStyle; picture?: PlacedPicture; height?: number };
/** One line: its pieces at places from the line's left, its natural height, and how far its base line is from its top. */
export type Line = { pieces: Piece[]; width: number; height: number; base: number; empty: boolean };

/** The natural height of a line of text, and how much of it is above the base line, as parts of the size. */
export const lineHeight = 1.17;
const aboveBase = 0.92;
const defaultTab = 36;
/** The most tab stops read for one paragraph. */
export const maxTabStops = 64;

type Atom = { width: number; space: boolean; text?: string; style?: TextStyle; picture?: PlacedPicture; height?: number };

// Chinese and Japanese break between letters, never before closing marks.
const wide = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60\u{20000}-\u{3FFFF}]/u;
const closing = /^[\u3001\u3002\uFF0C\uFF0E\uFF01\uFF1F\uFF1A\uFF1B\uFF09\u300D\u300F\u3011\u3009\u300B\u2019\u201D)\].,!?:;]/;

/** A word cut into stretches the standard fonts write and stretches the browser draws. Letters that join stay together. */
function stretches(word: string): string[] {
  if (standard(word)) return [word];
  if (/\p{M}/u.test(word) || rightToLeft.test(word)) return [word];
  const parts: string[] = [];
  let kind: boolean | undefined;
  for (const letter of word) {
    const is = standard(letter);
    if (is === kind) parts[parts.length - 1] += letter;
    else parts.push(letter);
    kind = is;
  }
  return parts;
}

/** A text's letters, each with the marks that belong to it. */
function* letters(text: string): Generator<string> {
  let held = '';
  for (const letter of text) {
    if (held !== '' && !/[\p{M}\u200C\u200D]/u.test(letter) && !held.endsWith('\u200D')) {
      yield held;
      held = '';
    }
    held += letter;
  }
  if (held !== '') yield held;
}

/** Adds a list to a list: a spread of a crafted one would pass what one call can take. */
const pushAll = (to: Atom[], from: readonly Atom[]): void => {
  for (const atom of from) to.push(atom);
};

/** Breaks a paragraph into lines at most `width` wide. Always gives at least one line. */
/** What a line counts for, in letters. */
const lineCost = 8;

export function layLines(writer: PdfWriter, inlines: readonly Inline[], width: number, options: LineOptions = {}): Line[] {
  const room = Math.max(6, width);
  const stops = [...(options.tabs ?? [])].sort((a, b) => a.at - b.at).slice(0, maxTabStops);
  const lines: Line[] = [];
  /** The line in parts, one after each tab, each with where it starts or ends. */
  type Part = { atoms: Atom[]; width: number; stop: TabStop | undefined; from: number };
  let parts: Part[] = [];
  let word: Atom[] = [];
  let wordWidth = 0;
  let size = 0;
  const start = () => {
    parts = [{ atoms: [], width: 0, stop: undefined, from: lines.length === 0 ? (options.first ?? 0) : 0 }];
  };
  /** Where a part ends, with `more` still to come in it. */
  const endOf = (part: Part, more = 0): number => {
    const width = part.width + more;
    if (!part.stop || part.stop.kind === 'left') return part.from + width;
    // Words set against a stop past the line's end are moved back to end there.
    const stop = Math.min(room, part.stop.at);
    return Math.max(part.from, part.stop.kind === 'right' ? stop - width : stop - width / 2) + width;
  };
  start();
  const lastPart = () => parts.at(-1)!;
  const endLine = (last: boolean) => {
    // A line costs its making, whatever is on it.
    writer.charge(lineCost);
    lines.push(finish(writer, parts, room, size, options, last));
    start();
  };
  const endWord = () => {
    if (word.length === 0) return;
    let part = lastPart();
    const holds = parts.length > 1 || part.atoms.some((atom) => !atom.space);
    if (holds && endOf(part, wordWidth) > room + 0.01) {
      endLine(false);
      part = lastPart();
    }
    pushAll(part.atoms, word);
    part.width += wordWidth;
    word = [];
    wordWidth = 0;
  };
  const add = (atom: Atom) => {
    word.push(atom);
    wordWidth += atom.width;
  };
  for (const inline of inlines) {
    if (inline.kind === 'break') {
      endWord();
      endLine(true);
      continue;
    }
    if (inline.kind === 'tab') {
      endWord();
      size ||= inline.style.size;
      const from = endOf(lastPart());
      const stop = stops.find((each) => each.at > from + 0.5) ?? { at: (Math.floor(from / defaultTab + 0.01) + 1) * defaultTab, kind: 'left' as const };
      if (stop.at > room + 1 && from > 0 && !stops.includes(stop)) {
        // No stop left on this line: the tab is a space.
        lastPart().atoms.push({ width: inline.style.size * 0.5, space: true });
        lastPart().width += inline.style.size * 0.5;
      } else parts.push({ atoms: [], width: 0, stop, from: stop.kind === 'left' ? stop.at : from });
      continue;
    }
    if (inline.kind === 'picture') {
      // A picture wider than the line is made to fit it.
      const shrink = Math.min(1, room / inline.width);
      endWord();
      add({ width: inline.width * shrink, height: inline.height * shrink, space: false, picture: inline.picture });
      endWord();
      continue;
    }
    const { style } = inline;
    size ||= style.size;
    // Counted as it is read: signs taken out are read too.
    writer.charge(inline.text.length);
    const text = cleanText(inline.text);
    for (const token of text.split(/( +)/)) {
      if (token === '') continue;
      if (token[0] === ' ') {
        endWord();
        const spaces = writer.width(token, style);
        lastPart().atoms.push({ text: token, style, width: spaces, space: true });
        lastPart().width += spaces;
        continue;
      }
      if (wide.test(token)) {
        let held = '';
        for (const letter of letters(token)) {
          // A break is allowed beside a wide letter, unless a closing mark comes next.
          if (held !== '' && (wide.test(held.at(-1)!) || wide.test(letter)) && !closing.test(letter)) {
            for (const part of stretches(held)) add({ text: part, style, width: writer.width(part, style), space: false });
            endWord();
            held = '';
          }
          held += letter;
        }
        for (const part of stretches(held)) add({ text: part, style, width: writer.width(part, style), space: false });
        continue;
      }
      for (const part of stretches(token)) {
        const wideness = writer.width(part, style);
        if (wordWidth + wideness <= room) {
          add({ text: part, style, width: wideness, space: false });
          continue;
        }
        // A word wider than a whole line: as many letters as fit, then the rest on the next.
        let held = '';
        let heldWidth = 0;
        for (const letter of letters(part)) {
          const each = writer.width(letter, style);
          if (wordWidth + heldWidth + each > room && (held !== '' || word.length > 0)) {
            if (held !== '') add({ text: held, style, width: heldWidth, space: false });
            endWord();
            held = '';
            heldWidth = 0;
          }
          held += letter;
          heldWidth += each;
        }
        if (held !== '') add({ text: held, style, width: heldWidth, space: false });
      }
    }
  }
  endWord();
  const open = parts.length > 1 || lastPart().atoms.length > 0;
  if (open || lines.length === 0) endLine(true);
  return lines;
}

/** Puts a line's parts in their places, in the order they are read, and gives its height. */
function finish(writer: PdfWriter, parts: { atoms: Atom[]; width: number; stop: TabStop | undefined; from: number }[], room: number, size: number, options: LineOptions, last: boolean): Line {
  let tall = 0;
  let pictures = 0;
  let empty = true;
  for (const part of parts) {
    while (part.atoms.at(-1)?.space) part.width -= part.atoms.pop()!.width;
    for (const atom of part.atoms) {
      if (atom.style) tall = Math.max(tall, atom.style.size + Math.abs(atom.style.rise ?? 0) * 0.8);
      if (atom.height) pictures = Math.max(pictures, atom.height);
      if (!atom.space) empty = false;
    }
  }
  tall ||= pictures > 0 ? 0 : size || 11;
  const base = Math.max(tall * aboveBase, pictures);
  const line: Line = { pieces: [], width: 0, height: base + tall * (lineHeight - aboveBase), base, empty };
  let reached = 0;
  /** Whether the last piece's letters are all a standard font's. */
  let plainly = false;
  const single = parts.length === 1;
  for (const part of parts) {
    const align = options.align ?? 'left';
    let at = part.from;
    let extra = 0;
    const spaces = part.atoms.filter((atom) => atom.space).length;
    const turns = part.atoms.some((atom) => atom.text !== undefined && rightToLeft.test(atom.text));
    if (single) {
      const left = room - part.from - part.width;
      if (align === 'right') at += left;
      else if (align === 'centre') at += left / 2;
      else if (align === 'justify' && !last && spaces > 0 && left > 0 && !turns) extra = left / spaces;
      else if (options.rtl && align === 'justify') at += left;
    } else if (part.stop && part.stop.kind !== 'left') {
      at = Math.max(part.from, part.stop.at - (part.stop.kind === 'right' ? part.width : part.width / 2));
      // The last part, set against a stop past the line's end, ends at the line's end.
      if (at + part.width > room) at = Math.max(part.from, room - part.width);
    }
    if (part.stop?.dots && at - reached > 8) {
      const style = part.atoms.find((atom) => atom.style)?.style ?? parts[0]!.atoms.find((atom) => atom.style)?.style;
      if (style) {
        const plain: TextStyle = { ...style, underline: false, link: undefined, marked: undefined } as TextStyle;
        const dot = writer.width('.', plain);
        const count = Math.min(400, Math.floor((at - reached - 4) / dot));
        if (count > 0) line.pieces.push({ x: at - 2 - count * dot, width: count * dot, text: '.'.repeat(count), style: plain });
      }
    }
    for (const atom of turns ? ordered(writer, part.atoms, options.rtl === true) : part.atoms) {
      const before = line.pieces.at(-1);
      const width = atom.width + (atom.space ? extra : 0);
      const own = atom.text !== undefined && standard(atom.text);
      const joins = own && plainly && extra === 0 && before?.style && before.style === atom.style && before.text !== undefined && atom.text !== undefined && Math.abs(before.x + before.width - at) < 0.01;
      if (joins) {
        before.text! += atom.text!;
        before.width += atom.width;
      } else if (!atom.space || atom.style?.underline || atom.style?.marked || atom.style?.strike) {
        line.pieces.push({ x: at, width, ...(atom.text !== undefined ? { text: atom.text } : {}), ...(atom.style ? { style: atom.style } : {}), ...(atom.picture ? { picture: atom.picture, height: atom.height! } : {}) });
      } else if (atom.text !== undefined && extra === 0) line.pieces.push({ x: at, width, text: atom.text, style: atom.style! });
      plainly = own && line.pieces.length > 0;
      at += width;
    }
    reached = at;
  }
  line.width = reached;
  return line;
}

/**
 * The atoms of a line that holds right-to-left words, from left to right as they are shown. Neighbouring right-to-left
 * words of one style are joined, so the browser puts their words in order; runs of the two directions swap places when
 * the paragraph itself runs from right to left.
 */
function ordered(writer: PdfWriter, atoms: readonly Atom[], rtl: boolean): Atom[] {
  const way = (atom: Atom) => (atom.text === undefined ? undefined : rightToLeft.test(atom.text) ? true : /[\p{L}\p{N}]/u.test(atom.text) ? false : undefined);
  const runs: { right: boolean; atoms: Atom[] }[] = [];
  let waiting: Atom[] = [];
  for (const atom of atoms) {
    const right = way(atom);
    if (right === undefined) {
      waiting.push(atom);
      continue;
    }
    const before = runs.at(-1);
    if (before && before.right === right) {
      pushAll(before.atoms, waiting);
      before.atoms.push(atom);
    } else {
      // Spaces and marks between the two directions go with the paragraph's own.
      if (before && before.right === rtl) pushAll(before.atoms, waiting);
      else if (waiting.length > 0 && right !== rtl) runs.push({ right: rtl, atoms: waiting });
      runs.push({ right, atoms: right === rtl && !(before && before.right === rtl) ? [...waiting, atom] : [atom] });
    }
    waiting = [];
  }
  if (waiting.length > 0) runs.push({ right: rtl, atoms: waiting });
  const shown = runs.flatMap((run) => {
    if (!run.right) return [run.atoms];
    const joined: Atom[] = [];
    for (const atom of run.atoms) {
      const before = joined.at(-1);
      if (before?.style && before.style === atom.style && before.text !== undefined && atom.text !== undefined) before.text += atom.text;
      else joined.push({ ...atom });
    }
    for (const atom of joined) if (atom.text !== undefined && atom.style) Object.assign(atom, { width: writer.width(atom.text, atom.style), space: false });
    return [joined.reverse()];
  });
  return (rtl ? shown.reverse() : shown).flat();
}

/** Draws a line with its top left corner at a place. */
export function drawLine(writer: PdfWriter, line: Line, x: number, y: number, height = line.height): void {
  // Room added to a line goes above its words, as word processors do.
  const base = y + height - (line.height - line.base);
  for (const piece of line.pieces) {
    if (piece.picture) writer.image(piece.picture, x + piece.x, base - piece.height!, piece.width, piece.height!);
    else if (piece.text !== undefined && piece.style) writer.text(piece.text, x + piece.x, base, piece.style);
  }
}

export type Edge = { width: number; colour: string; dashed?: boolean };
export type Edges = { top?: Edge; right?: Edge; bottom?: Edge; left?: Edge };

export type Paragraph = {
  kind: 'paragraph';
  inlines: readonly Inline[];
  /** Distances from the column's edges, and of the first line from the left one. */
  left?: number;
  right?: number;
  first?: number;
  before?: number;
  after?: number;
  /** The distance between lines: a part of the natural height, an exact height, or at least a height. */
  spacing?: { rule: 'times' | 'exact' | 'least'; value: number };
  align?: Align;
  rtl?: boolean;
  tabs?: readonly TabStop[];
  /** A bullet or number, hung before the first line: its text ends before the words or starts at `at`. */
  mark?: { text: string; style: TextStyle; at: number };
  shade?: string;
  edges?: Edges;
  /** Kept on the page of what follows it. */
  keepNext?: boolean;
  newPage?: boolean;
};
export type Cell = { column: number; span: number; rows: number; blocks: readonly Block[]; shade?: string; edges?: Edges; pad?: { top: number; right: number; bottom: number; left: number }; across?: 'top' | 'middle' | 'bottom' };
export type Row = { cells: readonly Cell[]; least?: number; header?: boolean };
export type Table = { kind: 'table'; columns: readonly number[]; rows: readonly Row[]; left?: number; align?: 'centre' | 'right'; before?: number; after?: number };
export type Rule = { kind: 'rule'; before?: number; after?: number; left?: number };
export type PageEnd = { kind: 'page' };
export type Block = Paragraph | Table | Rule | PageEnd;

/** The deepest tables may be nested; deeper ones are set as their paragraphs. The widest and largest a table may be. */
export const maxNested = 8;
export const maxColumns = 1_000;

/** Something placed whole: its height, how it is drawn from its top left corner, and how it can be split. */
type Slab = {
  before: number;
  height: number;
  after: number;
  keep: boolean;
  newPage?: boolean;
  draw(x: number, y: number): void;
  /** Cuts it at a height; nothing when no part of it fits there. */
  split?(room: number): [Slab, Slab] | undefined;
  /** Whether drawing it puts nothing on the page. */
  blank?: boolean;
  /** What is drawn again at the top of a page this slab starts. */
  header?: Slab | undefined;
};

/** A cell of a row, and which of its slabs this piece of the row holds: a piece cut off before them, those from one place to another, and a piece cut off after. */
type RowPart = { cell: Cell; x: number; width: number; slabs: readonly Slab[]; from: number; to: number; first?: Slab | undefined; last?: Slab | undefined; height: number; pad: typeof noPad };

const noPad = { top: 1, right: 5.4, bottom: 1, left: 5.4 };

export class Flow {
  private y = 0;
  private after = 0;
  private held: Slab[] = [];
  private region: { x: number; width: number; top: number; bottom: number } | undefined;
  constructor(
    private readonly writer: PdfWriter,
    /** Starts a page and says where its column is. */
    private readonly nextPage: () => { x: number; width: number; top: number; bottom: number },
    private readonly collapse = false,
  ) {}

  private get column() {
    return (this.region ??= this.open());
  }
  private open() {
    const region = this.nextPage();
    this.y = region.top;
    this.after = 0;
    return region;
  }

  /** Places blocks one after another. */
  add(blocks: Iterable<Block>): void {
    for (const block of blocks) {
      if (block.kind === 'page') {
        this.settle();
        void this.column;
        this.region = undefined;
        continue;
      }
      for (const slab of this.slabs(block, this.column.width, 0)) {
        this.held.push(slab);
        // Headings wait for what follows them, but never pile up past a page.
        if (!slab.keep || this.held.length > 40) this.settle();
      }
    }
  }

  /** Places what waits, and ends the page: what comes next starts a new one, perhaps of another size. */
  end(): void {
    this.settle();
    this.region = undefined;
  }

  private settle(): void {
    const slabs = this.held;
    this.held = [];
    const { bottom, top } = slabs.length > 0 ? this.column : { bottom: 0, top: 0 };
    const all = slabs.reduce((sum, slab, index) => sum + slab.height + (index > 0 ? slab.before : 0), 0);
    if (slabs.length > 1 && this.y > top && this.y + this.gapOf(slabs[0]!) + all > bottom && all < bottom - top) this.region = undefined;
    for (const slab of slabs) this.place(slab);
  }

  private gapOf = (slab: Slab) => (this.collapse ? Math.max(this.after, slab.before) : this.after + slab.before);

  private place(first: Slab): void {
    let slab = first;
    /** Whether the last page was started for this slab and took none of it: then it is drawn whatever its height. */
    let stuck = false;
    for (let turn = 0; ; turn++) {
      if (slab.newPage && turn === 0 && this.region && this.y > this.region.top) this.region = undefined;
      let { x, top, bottom } = this.column;
      const fresh = this.y <= top;
      const gap = fresh ? 0 : this.gapOf(slab);
      if (this.y + gap + slab.height <= bottom + 0.5) {
        slab.draw(x, this.y + gap);
        this.y += gap + slab.height;
        this.after = slab.after;
        return;
      }
      const parts = slab.split?.(bottom - this.y - gap);
      if (parts) {
        parts[0].draw(x, this.y + gap);
        slab = { ...parts[1], header: slab.header, after: slab.after };
        stuck = false;
      } else if (fresh || stuck) {
        // Taller than a page and not to be cut: drawn where it is, and the page is full.
        slab.draw(x, this.y);
        this.y = bottom;
        this.after = 0;
        return;
      } else stuck = true;
      this.region = undefined;
      ({ x, top, bottom } = this.column);
      if (slab.header && slab.header.height < (bottom - top) / 3) {
        slab.header.draw(x, this.y);
        this.y += slab.header.height + 0.001;
      }
    }
  }

  /** @internal Also used by `stack`. */
  *slabs(block: Exclude<Block, PageEnd>, width: number, depth: number): Generator<Slab> {
    if (block.kind === 'rule') {
      const left = block.left ?? 0;
      yield { before: block.before ?? 6, height: 1, after: block.after ?? 6, keep: false, draw: (x, y) => this.writer.stroke(x + left, y + 0.5, x + width, y + 0.5, 0.75, '999999') };
    } else if (block.kind === 'table') yield* this.tableSlabs(block, width, depth);
    else yield* this.paragraphSlabs(block, width);
  }

  private *paragraphSlabs(block: Paragraph, width: number): Generator<Slab> {
    const { writer } = this;
    const left = Math.min(block.left ?? 0, width - 12);
    const room = Math.max(12, width - left - (block.right ?? 0));
    const lines = layLines(writer, block.inlines, room, { first: block.first ?? 0, tabs: block.tabs ?? [], align: block.align ?? 'left', rtl: block.rtl ?? false });
    const spacing = block.spacing ?? { rule: 'times', value: 1 };
    const { edges, shade, mark } = block;
    for (const [index, line] of lines.entries()) {
      const hasPicture = line.pieces.some((piece) => piece.picture);
      const height = hasPicture ? line.height : spacing.rule === 'exact' ? spacing.value : spacing.rule === 'least' ? Math.max(spacing.value, line.height) : line.height * spacing.value;
      const [firstLine, lastLine] = [index === 0, index === lines.length - 1];
      yield {
        before: firstLine ? (block.before ?? 0) : 0,
        height,
        after: lastLine ? (block.after ?? 0) : 0,
        // The first line of a paragraph is not left alone at a page's foot, nor its last at a page's head.
        keep: (block.keepNext ?? false) || (!lastLine && lines.length > 1 && (firstLine || index === lines.length - 2)),
        ...(block.newPage && firstLine ? { newPage: true } : {}),
        blank: line.pieces.length === 0 && !shade && !edges && !(mark && firstLine),
        draw: (x, y) => {
          const from = x + left;
          const out = edges ? 4 : 0;
          if (shade) writer.fill(from - out, y, room + 2 * out, height + 0.3, shade);
          if (edges?.left) writer.stroke(from - out, y, from - out, y + height, edges.left.width, edges.left.colour, edges.left.dashed);
          if (edges?.right) writer.stroke(from + room + out, y, from + room + out, y + height, edges.right.width, edges.right.colour, edges.right.dashed);
          if (edges?.top && firstLine) writer.stroke(from - out, y - 1, from + room + out, y - 1, edges.top.width, edges.top.colour, edges.top.dashed);
          if (edges?.bottom && lastLine) writer.stroke(from - out, y + height + 1, from + room + out, y + height + 1, edges.bottom.width, edges.bottom.colour, edges.bottom.dashed);
          if (mark && firstLine) {
            const text = cleanText(mark.text);
            const base = y + height - (line.height - line.base);
            const wideness = writer.width(text, mark.style);
            if (block.rtl) writer.text(text, from + room - (block.first ?? 0) + 4, base, mark.style);
            else writer.text(text, Math.min(x + mark.at, Math.max(x - 30, from + (block.first ?? 0) - wideness - 2)), base, mark.style);
          }
          // Exact spacing smaller than the words still shows them whole.
          drawLine(writer, line, from, y, height);
        },
      };
    }
  }

  private *tableSlabs(table: Table, width: number, depth: number): Generator<Slab> {
    if (depth >= maxNested) {
      for (const row of table.rows) for (const cell of row.cells) for (const block of cell.blocks) if (block.kind !== 'page') yield* this.slabs(block.kind === 'table' ? { ...block, rows: [] } : block, width, depth);
      return;
    }
    const full = table.columns.reduce((sum, each) => sum + each, 0);
    const spare = Math.max(0, width - full);
    const left = table.align === 'right' ? spare : table.align === 'centre' ? spare / 2 : (table.left ?? 0);
    // A table wider than its column is made to fit it.
    const shrink = full > width - left + 1 ? Math.max(0.05, (width - Math.max(0, left)) / full) : 1;
    const edges = [0];
    for (const column of table.columns) edges.push(edges.at(-1)! + column * shrink);
    const count = table.columns.length;
    /** Places still covered by a cell from a row above: how many rows, and that cell. */
    const covered = new Map<number, { left: number; cell: Cell }>();
    let header: Slab | undefined;
    for (const [index, row] of table.rows.entries()) {
      this.writer.charge(count);
      const parts: RowPart[] = [];
      for (const cell of row.cells) {
        if (cell.column >= count) continue;
        const x = edges[cell.column]!;
        const wideness = edges[Math.min(count, cell.column + Math.max(1, cell.span))]! - x;
        const pad = cell.pad ?? noPad;
        const slabs: Slab[] = [];
        for (const block of cell.blocks) if (block.kind !== 'page') for (const each of this.slabs(block, Math.max(8, wideness - pad.left - pad.right), depth + 1)) slabs.push(each);
        parts.push({ cell, x, width: wideness, slabs, from: 0, to: slabs.length, height: heightOf(slabs, this.collapse) + pad.top + pad.bottom, pad });
      }
      const last = index === table.rows.length - 1;
      const height = Math.max(row.least ?? 0, 3, ...parts.map((part) => part.height));
      const slab = this.rowSlab(parts, height, left, edges, covered, last);
      slab.before = index === 0 ? (table.before ?? 0) : 0;
      slab.after = last ? (table.after ?? 0) : 0;
      if (row.header && index === 0) header = slab;
      else if (header) slab.header = header;
      yield slab;
      for (const [column, place] of covered) if (--place.left <= 0) covered.delete(column);
      for (const cell of row.cells) if (cell.rows > 1) covered.set(cell.column, { left: cell.rows - 1, cell });
    }
  }

  /** One row: its cells' fills and edges, and what they hold, cut between lines where a page ends. */
  private rowSlab(parts: RowPart[], height: number, left: number, edges: readonly number[], covered: ReadonlyMap<number, { left: number; cell: Cell }>, last: boolean): Slab {
    const { writer, collapse } = this;
    const through = [...covered.entries()].map(([column, { cell, left: rows }]) => ({ x: edges[column]!, width: edges[Math.min(edges.length - 1, column + Math.max(1, cell.span))]! - edges[column]!, cell, ends: rows === 1 || last }));
    const line = (edge: Edge | undefined, x1: number, y1: number, x2: number, y2: number) => edge && writer.stroke(x1, y1, x2, y2, edge.width, edge.colour, edge.dashed);
    const slab = (rest: typeof parts, tall: number, starts: boolean, ends: boolean): Slab => ({
      before: 0,
      height: tall,
      after: 0,
      keep: false,
      draw: (x0, y) => {
        const x = x0 + left;
        for (const { cell, x: at, width } of [...rest, ...through]) if (cell.shade) writer.fill(x + at, y, width, tall, cell.shade);
        for (const part of rest) {
          const spare = Math.max(0, tall - part.height);
          let reached = y + part.pad.top + (starts && ends && part.cell.rows === 1 ? (part.cell.across === 'middle' ? spare / 2 : part.cell.across === 'bottom' ? spare : 0) : 0);
          let after = 0;
          let any = false;
          const draw = (each: Slab) => {
            reached += !any ? 0 : collapse ? Math.max(after, each.before) : after + each.before;
            any = true;
            each.draw(x + part.x + part.pad.left, reached);
            reached += each.height;
            after = each.after;
          };
          if (part.first) draw(part.first);
          for (let index = part.from; index < part.to; index++) draw(part.slabs[index]!);
          if (part.last) draw(part.last);
        }
        for (const { cell, x: at, width } of rest) {
          line(cell.edges?.left, x + at, y, x + at, y + tall);
          line(cell.edges?.right, x + at + width, y, x + at + width, y + tall);
          if (starts) line(cell.edges?.top, x + at, y, x + at + width, y);
          if (ends && cell.rows <= 1) line(cell.edges?.bottom, x + at, y + tall, x + at + width, y + tall);
        }
        for (const { cell, x: at, width, ends: over } of through) {
          line(cell.edges?.left, x + at, y, x + at, y + tall);
          line(cell.edges?.right, x + at + width, y, x + at + width, y + tall);
          if (over && ends) line(cell.edges?.bottom, x + at, y + tall, x + at + width, y + tall);
        }
      },
      split: (room) => {
        if (room < 20) return undefined;
        const [now, later]: [typeof parts, typeof parts] = [[], []];
        let moved = false;
        for (const part of rest) {
          const pad = part.pad.top + part.pad.bottom;
          const held = part.first ? 1 : 0;
          const count = held + part.to - part.from;
          let reached = pad;
          let take = 0;
          let after = 0;
          let cut: [Slab, Slab] | undefined;
          // What is left is worked out from what was there, and the slabs are never copied: a cell of many pages is cut once for each.
          let left = 0;
          for (; take < count; take++) {
            const each = take < held ? part.first! : part.slabs[part.from + take - held]!;
            const gap = take === 0 ? 0 : collapse ? Math.max(after, each.before) : after + each.before;
            if (reached + gap + each.height > room) {
              cut = each.split?.(room - reached - gap);
              left = Math.max(0, part.height - reached - gap - each.height) + (cut ? cut[1].height : each.height);
              break;
            }
            reached += gap + each.height;
            after = each.after;
          }
          if (take > 0 || cut) moved = true;
          const whole = take >= held;
          const middle = part.from + Math.max(0, take - held);
          now.push({ ...part, first: whole ? part.first : cut?.[0], to: middle, last: whole ? cut?.[0] : undefined, height: reached });
          later.push({ ...part, first: cut ? cut[1] : whole ? undefined : part.first, from: middle + (cut && whole ? 1 : 0), height: left + pad });
        }
        if (!moved || later.every((part) => !part.first && part.from >= part.to)) return undefined;
        return [slab(now, room, starts, false), slab(later, Math.max(...later.map((part) => part.height)), false, ends)];
      },
    });
    return slab(parts, height, true, true);
  }
}

function heightOf(slabs: readonly Slab[], collapse: boolean): number {
  let sum = 0;
  let after = 0;
  for (const [index, slab] of slabs.entries()) {
    sum += (index === 0 ? 0 : collapse ? Math.max(after, slab.before) : after + slab.before) + slab.height;
    after = slab.after;
  }
  return sum;
}

/** Blocks set one under another with no pages: their height, and how they are drawn from their top left corner. */
export function stack(writer: PdfWriter, blocks: readonly Block[], width: number, collapse = false): { height: number; draw(x: number, y: number): void } {
  const slabs: Slab[] = [];
  const flow = new Flow(writer, () => ({ x: 0, width, top: 0, bottom: 0 }), collapse);
  for (const block of blocks) if (block.kind !== 'page') for (const slab of flow.slabs(block, width, 0)) slabs.push(slab);
  // A header is drawn on every page: where each slab goes is worked out once, and those that draw nothing are left out.
  const drawn: { slab: Slab; down: number }[] = [];
  let down = 0;
  let after = 0;
  for (const [index, slab] of slabs.entries()) {
    down += index === 0 ? 0 : collapse ? Math.max(after, slab.before) : after + slab.before;
    if (!slab.blank) drawn.push({ slab, down });
    down += slab.height;
    after = slab.after;
  }
  return {
    height: heightOf(slabs, collapse),
    draw(x, y) {
      writer.charge(drawn.length);
      for (const { slab, down } of drawn) slab.draw(x, y + down);
    },
  };
}
