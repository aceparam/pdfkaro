// Web page to PDF (/html-to-pdf): one saved web page in (.html or the single file .mhtml), one plain PDF out
// (add-office-to-pdf, design decisions 5 and 15). A browser does not let this site open another site's address, so the page must
// be saved first, and the tool says so. It writes the page's words, headings, lists, tables and links, and the pictures
// inside the file; the page's own look is not kept. Nothing named in the page is fetched.
//
// What a page hides in its own markup (`hidden`, `display:none`, templates, scripts, comments, what was typed into its
// forms) is left out.

import type { DeclaredOutcome, Engine, EngineModule, Inspector } from '../types';
import { addressOf, dataPicture, htmlText, isSingleFile, isWebArchive, maxHtmlBytes, readHtml, readSingleFile, type SavedPage } from '../html';
import { reading } from '../ooxml';
import { PdfWriter, safeLink, type PlacedPicture, type TextStyle } from '../pdf-draw';
import { Flow, maxColumns, maxNested, type Align, type Block, type Cell, type Inline, type Row, type Table } from '../text-flow';
import { XmlTooLarge, type XmlNode } from '../xml';
import { acceptedValue } from '../../widget/option-values';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: [], job: ['fflate', 'pdflib'] };
export const outcomes: readonly DeclaredOutcome[] = ['office'];
/** A saved page has no pages to draw before the job. */
export const thumbnails = 'none';

const papers = { a4: [595.28, 841.89], letter: [612, 792] } as const;
const margin = 56.69;
const size = 10.5;
const headings: Readonly<Record<string, number>> = { h1: 21, h2: 16.5, h3: 13.5, h4: 12, h5: 11, h6: 10.5 };
const maxPictures = 2_000;

/** Elements never shown, with all inside them: code, prompts, controls and what was typed into them, and other documents. */
const unseen = new Set('head script style template noscript title textarea select input button object embed iframe audio video canvas map svg datalist noembed noframes dialog progress meter'.split(' '));
const blockNames = new Set('address article aside blockquote body center dd details dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup html li main menu nav ol p pre section summary ul legend'.split(' '));

type Base = { style: TextStyle; left: number; align: Align; rtl: boolean; pre: boolean; list: { ordered: boolean; next: number; step: number; type: string } | undefined; depth: number };

const hides = (node: XmlNode) => 'hidden' in node.attributes || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test((node.attributes.style ?? '').slice(0, 4096)) || (node.name === 'dialog' && !('open' in node.attributes));
const isUnseen = (node: XmlNode) => (unseen.has(node.name) && !(node.name === 'dialog' && 'open' in node.attributes)) || hides(node);

const said = (node: XmlNode, name: string) => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]{1,40})`, 'i').exec((node.attributes.style ?? '').slice(0, 4096))?.[1]?.trim().toLowerCase();

class Page {
  private inlines: Inline[] = [];
  /** Whether the last thing written is a space, or nothing is: another space there is not written. */
  private spaced = true;
  private lead: { text: string; at: number } | undefined;
  private first = { before: 0 };
  constructor(
    private readonly writer: PdfWriter,
    private readonly saved: SavedPage,
    private readonly base: string | undefined,
    private readonly pictures: ReadonlyMap<string, PlacedPicture>,
    private readonly width: number,
  ) {}

  *blocks(node: XmlNode, base: Base): Generator<Block> {
    for (const each of node.children) {
      if (each.name === '#text') this.say(each.text, base);
      else if (!isUnseen(each)) yield* this.element(each, base);
    }
  }

  private say(text: string, base: Base): void {
    if (base.pre) {
      const lines = text.replace(/\r\n?/g, '\n');
      for (let from = 0; from <= lines.length; ) {
        const end = lines.indexOf('\n', from);
        const line = lines.slice(from, end < 0 ? lines.length : end);
        // Counted before they are kept: a file of nothing but line ends would hold millions.
        this.writer.charge(4);
        if (from > 0) this.inlines.push({ kind: 'break' });
        from += line.length + 1;
        if (line !== '') this.inlines.push({ kind: 'text', text: line.replace(/\t/g, '    ').replace(/ /g, '\u00A0'), style: base.style });
      }
      this.spaced = false;
      return;
    }
    let words = text.replace(/[ \t\r\n\f]+/g, ' ');
    if (this.spaced && words.startsWith(' ')) words = words.slice(1);
    if (words === '') return;
    this.spaced = words.endsWith(' ');
    this.inlines.push({ kind: 'text', text: words, style: base.style });
  }

  /** Ends the paragraph being written. */
  *end(base: Base, before = 0, after = 0): Generator<Block> {
    const { inlines } = this;
    const shown = inlines.some((inline) => inline.kind === 'picture' || (inline.kind === 'text' && inline.text.trim() !== ''));
    this.inlines = [];
    this.spaced = true;
    if (!shown) return;
    while (inlines.at(-1)?.kind === 'break') inlines.pop();
    const { lead } = this;
    this.lead = undefined;
    yield {
      kind: 'paragraph',
      inlines,
      left: base.rtl ? 0 : base.left,
      right: base.rtl ? base.left : 0,
      before: Math.max(before, this.first.before),
      after,
      align: base.align === 'left' && base.rtl ? 'right' : base.align,
      rtl: base.rtl,
      spacing: { rule: 'times', value: 1.12 },
      ...(lead ? { mark: { text: lead.text, at: base.rtl ? 0 : lead.at, style: { ...base.style, bold: false, italic: false, link: undefined, underline: false } as unknown as TextStyle } } : {}),
    };
    this.first.before = 0;
  }

  private *element(node: XmlNode, base: Base): Generator<Block> {
    const { name, attributes } = node;
    if (name === 'br') {
      this.inlines.push({ kind: 'break' });
      this.spaced = true;
      return;
    }
    if (name === 'hr') {
      yield* this.end(base);
      yield { kind: 'rule', before: 6, after: 6, left: base.left };
      return;
    }
    if (name === 'img') {
      const picture = attributes.src === undefined ? undefined : this.pictures.get(this.keyOf(attributes.src));
      if (!picture) return;
      const turned = picture.orientation >= 5;
      const [wide, tall] = turned ? [picture.height, picture.width] : [picture.width, picture.height];
      // Dots that only count visits are not pictures.
      if (wide <= 2 || tall <= 2) return;
      const given = (value: string | undefined) => (/^\d{1,5}(?:\.\d+)?(?:px)?$/.test(value ?? '') ? parseFloat(value!) * 0.75 : undefined);
      let width = given(attributes.width ?? said(node, 'width'));
      let height = given(attributes.height ?? said(node, 'height'));
      if (!width && !height) width = wide * 0.75;
      width ||= (height! * wide) / tall;
      height ||= (width * tall) / wide;
      const shrink = Math.min(1, Math.max(20, this.width - base.left) / width, 640 / height);
      this.inlines.push({ kind: 'picture', picture, width: width * shrink, height: height * shrink });
      this.spaced = false;
      return;
    }
    if (name === 'table' && base.depth < maxNested - 1) {
      const rows = rowsOf(node);
      // A table that only sets out the page, holding other tables or one column of things, is read as what it holds.
      if (/^(?:presentation|none)$/i.test(attributes.role ?? '') || rows.every((row) => row.cells.length <= 1) || holdsTable(node)) {
        yield* this.end(base);
        for (const row of rows) for (const cell of row.cells) {
          yield* this.blocks(cell, base);
          yield* this.end(base, 2, 2);
        }
        return;
      }
      yield* this.end(base);
      for (const each of node.children) if (each.name === 'caption' && !isUnseen(each)) {
        yield* this.blocks(each, { ...base, style: { ...base.style, bold: true } });
        yield* this.end(base, 6, 3);
      }
      const table = this.table(rows, base);
      if (table) yield table;
      return;
    }
    const style = this.styleOf(node, base.style);
    const inside: Base = style === base.style ? base : { ...base, style };
    if (!blockNames.has(name)) {
      yield* this.blocks(node, inside);
      return;
    }
    const next: Base = { ...inside };
    const align = said(node, 'text-align') ?? attributes.align?.toLowerCase();
    if (name === 'center' || align === 'center' || align === '-webkit-center') next.align = 'centre';
    else if (align === 'right' || align === 'end') next.align = 'right';
    else if (align === 'left' || align === 'start') next.align = 'left';
    else if (align === 'justify') next.align = 'justify';
    const dir = attributes.dir?.toLowerCase();
    if (dir === 'rtl' || dir === 'ltr') next.rtl = dir === 'rtl';
    let [before, after] = [0, 0];
    if (Object.hasOwn(headings, name)) {
      next.style = { ...style, size: headings[name]!, bold: true };
      [before, after] = [headings[name]! * 0.8, headings[name]! * 0.35];
    } else if (name === 'p' || name === 'figure' || name === 'address') [before, after] = [5, 5];
    else if (name === 'blockquote' || name === 'dd') next.left = Math.min(200, base.left + 18);
    else if (name === 'pre') {
      next.pre = true;
      next.style = { ...style, family: 'mono', size: size * 0.9 };
      [before, after] = [5, 5];
    } else if (name === 'ul' || name === 'ol' || name === 'menu' || name === 'dir') {
      const start = Math.trunc(Number(attributes.start ?? 1)) || 0;
      next.left = Math.min(200, base.left + 18);
      const reversed = 'reversed' in attributes;
      next.list = { ordered: name === 'ol', next: attributes.start === undefined ? (reversed ? node.children.filter((each) => each.name === 'li').length : 1) : start, step: reversed ? -1 : 1, type: attributes.type ?? '1' };
    } else if (name === 'dt' || name === 'legend' || name === 'summary') next.style = { ...style, bold: true };
    // What was being written before this element is its own paragraph.
    yield* this.end(base);
    this.first.before = Math.max(this.first.before, before);
    if (name === 'li') {
      const list = base.list;
      if (list?.ordered) {
        if (attributes.value !== undefined) list.next = Math.trunc(Number(attributes.value)) || 0;
        this.lead = { text: `${ordinal(list.next, list.type)}.`, at: Math.max(0, base.left - 16) };
        list.next += list.step;
      } else this.lead = { text: '\u2022', at: Math.max(0, base.left - 11) };
    }
    if (next.pre && node.children[0]?.name === '#text') node.children[0].text = node.children[0].text.replace(/^\r?\n/, '');
    let last: Block | undefined;
    for (const made of this.blocks(node, next)) {
      if (last) yield last;
      last = made;
    }
    for (const made of this.end(next)) {
      if (last) yield last;
      last = made;
    }
    // An element with nothing to show leaves no bullet and no room behind it.
    this.lead = undefined;
    if (!last) this.first.before = 0;
    else {
      if (after > 0 && last.kind !== 'page') last = { ...last, after: Math.max(last.after ?? 0, after) };
      yield last;
    }
  }

  keyOf(src: string): string {
    return src.startsWith('data:') ? src : src.startsWith('cid:') ? src : (addressOf(src, this.base) ?? src);
  }

  private styleOf(node: XmlNode, style: TextStyle): TextStyle {
    switch (node.name) {
      case 'b':
      case 'strong':
      case 'th':
        return { ...style, bold: true };
      case 'i':
      case 'em':
      case 'cite':
      case 'dfn':
      case 'var':
        return { ...style, italic: true };
      case 'u':
      case 'ins':
        return { ...style, underline: true };
      case 's':
      case 'strike':
      case 'del':
        return { ...style, strike: true };
      case 'code':
      case 'kbd':
      case 'samp':
      case 'tt':
        return { ...style, family: 'mono', size: style.size * 0.92 };
      case 'mark':
        return { ...style, marked: 'FFF3A3' };
      case 'small':
        return { ...style, size: Math.max(6, style.size * 0.85) };
      case 'sub':
        return { ...style, size: Math.max(5, style.size * 0.7), rise: -style.size * 0.12 };
      case 'sup':
        return { ...style, size: Math.max(5, style.size * 0.7), rise: style.size * 0.33 };
      case 'a': {
        const { href } = node.attributes;
        // A link within the page, or to one part of it, goes nowhere in a PDF: its words are plain.
        const link = href === undefined || href.startsWith('#') ? undefined : safeLink(addressOf(href, this.base));
        return link ? { ...style, link, colour: '0B4FA8', underline: true } : style;
      }
      default: {
        const weight = said(node, 'font-weight');
        const slant = said(node, 'font-style');
        const bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
        return bold || slant === 'italic' ? { ...style, bold: bold || style.bold, italic: slant === 'italic' || style.italic } : style;
      }
    }
  }

  private table(rows: readonly { cells: XmlNode[]; head: boolean }[], base: Base): Table | undefined {
    const inner = { ...base, left: 0, list: undefined, align: 'left' as Align, depth: base.depth + 1, style: { ...base.style, size: Math.max(6, base.style.size * 0.9) } };
    /** For each column, the row before which a cell from above still covers it. */
    const until: number[] = [];
    const least: number[] = [];
    const most: number[] = [];
    const made = rows.map((row, index): Row => {
      let column = 0;
      const cells: Cell[] = [];
      for (const node of row.cells) {
        while ((until[column] ?? 0) > index) column++;
        if (column >= maxColumns) break;
        const whole = (value: string | undefined) => Math.trunc(Number(value ?? 1));
        const span = Math.max(1, Math.min(maxColumns - column, whole(node.attributes.colspan) || 1));
        const asked = whole(node.attributes.rowspan);
        const down = Math.max(1, Math.min(rows.length - index, asked === 0 ? rows.length : asked || 1));
        this.writer.charge(span);
        for (let each = column; each < column + span; each++) until[each] = index + down;
        const held = [this.inlines, this.spaced, this.lead] as const;
        [this.inlines, this.spaced, this.lead] = [[], true, undefined];
        const head = node.name === 'th';
        const align = said(node, 'text-align') ?? node.attributes.align?.toLowerCase();
        const look = { ...inner, style: head ? { ...inner.style, bold: true } : inner.style, align: (align === 'center' ? 'centre' : align === 'right' || align === 'end' ? 'right' : 'left') as Align };
        const blocks = [...this.blocks(node, look), ...this.end(look)];
        [this.inlines, this.spaced, this.lead] = held;
        this.first.before = 0;
        const [word, line] = this.widths(blocks);
        for (let each = column; each < column + span; each++) {
          least[each] = Math.max(least[each] ?? 0, word / span);
          most[each] = Math.max(most[each] ?? 0, line / span);
        }
        const edge = { width: 0.5, colour: 'B9BEC7' };
        cells.push({ column, span, rows: down, blocks, edges: { top: edge, right: edge, bottom: edge, left: edge }, pad: { top: 3, right: 4, bottom: 3, left: 4 }, ...(head ? { shade: 'F1F3F6' } : {}) });
        column += span;
      }
      return { cells, ...(row.head ? { header: true } : {}) };
    });
    const count = until.length;
    if (count === 0 || made.every((row) => row.cells.every((cell) => cell.blocks.length === 0))) return undefined;
    const room = Math.max(40, this.width - base.left);
    const words = Array.from({ length: count }, (_, each) => (least[each] ?? 0) + 9);
    const lines = Array.from({ length: count }, (_, each) => Math.max(words[each]!, (most[each] ?? 0) + 9));
    const [allWords, allLines] = [words, lines].map((list) => list.reduce((sum, each) => sum + each, 0)) as [number, number];
    // Each column as wide as its longest line where all fit; else its longest word, and a share of what is left.
    const columns = allLines <= room ? lines : allWords >= room ? words.map((each) => (each * room) / allWords) : words.map((each, index) => each + ((lines[index]! - each) * (room - allWords)) / (allLines - allWords));
    // Head rows are repeated on later pages only from the top of the table.
    let heads = 0;
    while (made[heads]?.header) heads++;
    for (const [index, row] of made.entries()) if (row.header && (index >= heads || heads > 3)) delete row.header;
    return { kind: 'table', columns, rows: made, left: base.left, before: 6, after: 6 };
  }

  /** The widest word and the widest line of a cell, from its first few thousand letters. */
  private widths(blocks: readonly Block[]): [number, number] {
    let [word, line, read] = [0, 0, 0];
    for (const block of blocks) {
      if (block.kind !== 'paragraph') {
        word = Math.max(word, 60);
        line = Math.max(line, 200);
        continue;
      }
      let now = block.left ?? 0;
      for (const inline of block.inlines) {
        if (inline.kind === 'break') {
          line = Math.max(line, now);
          now = block.left ?? 0;
        } else if (inline.kind === 'picture') {
          word = Math.max(word, Math.min(60, inline.width));
          now += inline.width;
        } else if (inline.kind === 'text' && read < 4000) {
          const text = inline.text.slice(0, 4000);
          read += text.length;
          this.writer.charge(text.length);
          for (const [index, each] of text.split(' ').entries()) {
            const wide = this.writer.width(each.replace(/[\n\r\t]/g, ''), inline.style);
            word = Math.max(word, Math.min(160, wide));
            now += wide + (index > 0 ? inline.style.size * 0.28 : 0);
          }
        }
      }
      line = Math.max(line, now);
    }
    return [word, line];
  }
}

const ordinal = (value: number, type: string): string => {
  if (!/^[aAiI]$/.test(type) || value < 1) return String(value);
  let text = '';
  if (/a/i.test(type)) for (let rest = value; rest > 0; rest = Math.floor((rest - 1) / 26)) text = String.fromCharCode(97 + ((rest - 1) % 26)) + text;
  else if (value > 3999) return String(value);
  else {
    let rest = value;
    for (const [amount, letters] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) for (; rest >= amount; rest -= amount) text += letters;
  }
  return type === type.toUpperCase() ? text.toUpperCase() : text;
};

function rowsOf(table: XmlNode): { cells: XmlNode[]; head: boolean }[] {
  const rows: { cells: XmlNode[]; head: boolean }[] = [];
  const take = (holder: XmlNode, head: boolean) => {
    for (const each of holder.children) {
      if (isUnseen(each)) continue;
      if (each.name === 'tr') {
        const cells = each.children.filter((cell) => (cell.name === 'td' || cell.name === 'th') && !isUnseen(cell));
        if (cells.length > 0) rows.push({ cells, head: head || cells.every((cell) => cell.name === 'th') });
      } else if (each.name === 'thead' || each.name === 'tbody' || each.name === 'tfoot') take(each, each.name === 'thead');
    }
  };
  take(table, false);
  return rows;
}

/** Whether a table holds another, asked once for each table. */
const holding = new WeakMap<XmlNode, boolean>();
function holdsTable(table: XmlNode): boolean {
  const known = holding.get(table);
  if (known !== undefined) return known;
  let found = false;
  const waiting = [...table.children];
  while (waiting.length > 0 && !found) {
    const each = waiting.pop()!;
    if (each.name === 'table') found = true;
    else for (const inside of each.children) waiting.push(inside);
  }
  holding.set(table, found);
  return found;
}

const isBinary = (bytes: Uint8Array) => !(bytes[0] === 0xff && bytes[1] === 0xfe) && !(bytes[0] === 0xfe && bytes[1] === 0xff) && bytes.subarray(0, 4096).includes(0);

function open(file: Uint8Array): SavedPage | undefined {
  if (isBinary(file)) return undefined;
  return isSingleFile(file) ? readSingleFile(file) : { text: htmlText(file), base: undefined, inside: new Map() };
}

type Options = { paper?: unknown };
/** The longest address a page's links and pictures are read from. */
const maxBase = 2_048;

export function makeRun(most?: number): Engine<Options> {
  return (files, options, onProgress, tools) =>
    reading(async () => {
      const file = files[0];
      if (!file || files.length !== 1) throw new Error('This tool takes one file.');
      const paper = papers[acceptedValue('web-page-to-pdf', 'paper', options.paper) as keyof typeof papers];
      if (!paper) throw new Error('The paper size is not one this tool takes.');
      if (file.length > maxHtmlBytes) throw new XmlTooLarge();
      onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
      const saved = open(file);
      if (!saved) throw new Error('The file is not a saved web page.');
      const root = readHtml(saved.text);
      const images: string[] = [];
      // A base is read again with every link and picture, so a long one is none; the page's first is the one that counts.
      const short = (address: string | undefined) => (address !== undefined && address.length <= maxBase ? address : undefined);
      let based = false;
      let base = short(saved.base) ?? /<!--\s*saved from url=\(\d+\)(\S{1,2048})\s*-->/i.exec(saved.text.slice(0, 4096))?.[1];
      const waiting = [root];
      while (waiting.length > 0) {
        const node = waiting.pop()!;
        if (node.name === 'base' && node.attributes.href && !based) {
          based = true;
          base = short(addressOf(node.attributes.href.slice(0, maxBase + 1), base)) ?? base;
        }
        if (node.name === 'img' && node.attributes.src && images.length < maxPictures) images.push(node.attributes.src);
        if (node.name === 'head' || !isUnseen(node)) for (let index = node.children.length - 1; index >= 0; index--) waiting.push(node.children[index]!);
      }
      onProgress({ stage: 'writing', percent: 10 });
      const writer = await PdfWriter.open(tools, file.length, most);
      const pictures = new Map<string, PlacedPicture>();
      const width = paper[0] - 2 * margin;
      const page = new Page(writer, saved, base, pictures, width);
      for (const src of images) {
        const key = page.keyOf(src);
        if (pictures.has(key)) continue;
        const inside = src.startsWith('data:') ? undefined : saved.inside.get(key);
        if (!inside && !src.startsWith('data:image/')) {
          writer.leftOut += 1;
          continue;
        }
        const picture = await writer.picture(key, () => inside?.bytes ?? dataPicture(src));
        if (picture) pictures.set(key, picture);
      }
      onProgress({ stage: 'writing', percent: 30 });
      const flow = new Flow(
        writer,
        () => {
          writer.page(paper[0], paper[1]);
          return { x: margin, width, top: margin, bottom: paper[1] - margin };
        },
        true,
      );
      const style: TextStyle = { family: 'sans', size, bold: false, italic: false, colour: '16181D' };
      const rtl = root.children.some((each) => each.name === 'html' && each.attributes.dir?.toLowerCase() === 'rtl');
      const whole: Base = { style, left: 0, align: 'left', rtl, pre: false, list: undefined, depth: 0 };
      flow.add(
        (function* () {
          yield* page.blocks(root, whole);
          yield* page.end(whole);
        })(),
      );
      flow.end();
      if (writer.pages === 0) return [];
      const bytes = await writer.save();
      onProgress({ stage: 'writing', percent: 100 });
      return [bytes];
    });
}

export const run: Engine<Options> = makeRun();
export const inspect: Inspector = (file) =>
  Promise.resolve(isWebArchive(file) ? { kind: 'unsupported', reason: 'web-archive' } : isBinary(file) ? { kind: 'damaged' } : file.length > maxHtmlBytes ? { kind: 'unsupported', reason: 'large-office' } : { kind: 'ready', pages: 1 });
