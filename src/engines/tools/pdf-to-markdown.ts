// PDF to Markdown: one PDF in, one Markdown file out (add-text-tools, design decision 4). The text is read by the steps
// PDF to text uses (page-text.ts), so letters come out the same way; this engine follows each line's letter height and
// place as it is written, and then, in one pass over the lines, writes headings, paragraphs and lists:
//
// - the height most of the file's letters have is the body's; a short run of clearly taller lines is a heading, the
//   tallest kind `#`, the next `##`, every other `###`;
// - lines of one height that follow each other at the file's usual distance are one paragraph, on one page;
// - a line that starts with a bullet, or a number and `.` or `)`, starts a list item;
// - every character Markdown would read as a mark is escaped, so the words show as they were.
//
// It guesses from size and place only: columns, tables, bold, links and repeated page headers are not recognised, and
// the page says so. Bounded: the text file's own budgets, at most `maxLines` lines (24 bytes each), one pass, no recursion.

import { inspectPdf } from '../inspect';
import { pageStep, passwordAt, readText, TextFile, type TextLimits } from '../page-text';
import type { TextPiece } from '../thumbnail';
import type { Engine, EngineModule, Inspector } from '../types';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'pdfjs'] };

type Options = { passwords?: unknown };

/** The most bytes the text read, and the Markdown written, may each take: over 10,000 dense pages. */
export const maxMarkdownBytes = 64 * 1024 * 1024;
/** The most lines kept: over 30,000 full pages. */
export const maxLines = 2_000_000;

/** Letters at least this much taller than the body's make a heading. */
const headingRatio = 1.15;
/** A longer line, or a run of more lines, is not a heading however tall. */
const headingLetters = 200;
const headingLines = 3;

/** The lines' records: where each one's bytes are, its letters' height, its place across the lines, and its page. */
class Lines {
  count = 0;
  from = new Uint32Array(1024);
  to = new Uint32Array(1024);
  size = new Float32Array(1024);
  y = new Float32Array(1024);
  page = new Uint32Array(1024);

  constructor(private readonly most: number) {}

  add(from: number, to: number, size: number, y: number, page: number): void {
    if (this.count >= this.most) throw new OutputTooLarge();
    if (this.count === this.from.length) {
      const room = Math.min(this.most, this.count * 2);
      const grow = <T extends Uint32Array | Float32Array>(old: T, made: T): T => {
        made.set(old);
        return made;
      };
      this.from = grow(this.from, new Uint32Array(room));
      this.to = grow(this.to, new Uint32Array(room));
      this.size = grow(this.size, new Float32Array(room));
      this.y = grow(this.y, new Float32Array(room));
      this.page = grow(this.page, new Uint32Array(room));
    }
    const at = this.count++;
    this.from[at] = from;
    this.to[at] = to;
    this.size[at] = size;
    this.y[at] = y;
    this.page[at] = page;
  }
}

/** The key with the largest count, or `otherwise`; the smaller key when two are equal. */
function commonest(counts: ReadonlyMap<number, number>, otherwise: number): number {
  let [best, most] = [otherwise, 0];
  for (const [key, count] of counts) if (count > most || (count === most && key < best)) [best, most] = [key, count];
  return best;
}
const add = (counts: Map<number, number>, key: number, count: number) => counts.set(key, (counts.get(key) ?? 0) + count);

const bullet = /^[\u2022\u2023\u25AA\u25CF\u25CB\u25E6\u25A0\u2043\u2219\u00B7\uF0B7\uF0A7]\s*(?=\S)|^[-*\u2013\u2014]\s+(?=\S)/;
const numbered = /^(\d{1,3})([.)])\s+(?=\S)/;
const wordCharacter = /[\p{L}\p{N}]/u;
/** Scripts written with no spaces between words: Chinese, Japanese, and their full-width marks. */
const unspaced = /[\u3000-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uFF00-\uFF60]/;

/** Words as Markdown that shows them as they are: a backslash before every character that would be read as a mark. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*[\]<>|~]|&(?=#?[A-Za-z0-9]{1,32};)|_/g, (mark, at: number) => {
    // An underscore inside a word is never a mark.
    if (mark === '_' && at > 0 && wordCharacter.test(text[at - 1]!) && wordCharacter.test(text[at + 1] ?? '')) return mark;
    return `\\${mark}`;
  });
}

/** As above, and with what would start a heading, a list or a rule at the start of a line escaped too. */
export function escapeLine(text: string): string {
  const words = escapeMarkdown(text);
  if (/^#{1,6}(\s|$)/.test(words) || /^[-+](\s|$)/.test(words) || /^-{2,}\s*$/.test(words) || /^={1,}\s*$/.test(words) || /^(- ?){3,}$/.test(words)) return `\\${words}`;
  return words.replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
}

/** The Markdown written so far, in one buffer that grows by doubling, never past `most`. */
class Written {
  private buffer = new Uint8Array(64 * 1024);
  private length = 0;
  private readonly encoder = new TextEncoder();
  constructor(private readonly most: number) {}

  write(text: string): void {
    // Three bytes a UTF-16 unit at most.
    const need = this.length + text.length * 3;
    if (need > this.buffer.length) {
      const exact = this.length + (need > this.most ? this.encoder.encode(text).length : text.length * 3);
      if (exact > this.most) throw new OutputTooLarge(this.most);
      const grown = new Uint8Array(Math.max(Math.min(this.buffer.length * 2, this.most), exact));
      grown.set(this.buffer.subarray(0, this.length));
      this.buffer = grown;
    }
    this.length += this.encoder.encodeInto(text, this.buffer.subarray(this.length)).written;
  }

  finish(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }
}

/** Writes the recorded lines as Markdown. `missing` holds the pages whose text may be incomplete. */
function markdown(text: Uint8Array, lines: Lines, sizes: ReadonlyMap<number, number>, missing: readonly number[], most: number): Uint8Array {
  const out = new Written(most);
  const decoder = new TextDecoder();
  const wordsOf = (line: number) => decoder.decode(text.subarray(lines.from[line]!, lines.to[line]!)).replace(/\s+/g, ' ').trim();
  const body = commonest(sizes, 0);

  // The usual distance between two lines, as a share of their letters' height, and each page's longest line.
  const gaps = new Map<number, number>();
  const same = (a: number, b: number) => Math.abs(lines.size[a]! - lines.size[b]!) <= 0.12 * lines.size[a]!;
  const gapOf = (line: number) => (lines.y[line - 1]! - lines.y[line]!) / Math.max(lines.size[line]!, 0.01);
  let longest = 0;
  for (let line = 0; line < lines.count; line++) {
    if (Math.abs(lines.size[line]! - body) <= 0.12 * body) longest = Math.max(longest, Math.min(lines.to[line]! - lines.from[line]!, 400));
    if (line === 0 || lines.page[line] !== lines.page[line - 1] || !same(line - 1, line)) continue;
    const gap = gapOf(line);
    if (gap >= 0.5 && gap <= 3) add(gaps, Math.round(gap * 20) / 20, 1);
  }
  const usual = commonest(gaps, 1.2);
  /** Whether a line follows the one before it closely enough to go on with it. */
  const follows = (line: number, share = 1.2) => line > 0 && lines.page[line] === lines.page[line - 1] && same(line - 1, line) && gapOf(line) > 0.3 && gapOf(line) <= Math.max(usual, 1) * share;

  // Headings: which lines, as whole runs, then their levels from the heights found.
  const tall = (line: number) => body > 0 && lines.size[line]! >= body * headingRatio;
  const headingEnd = (line: number): number => {
    if (!tall(line)) return line;
    let end = line + 1;
    while (end < lines.count && follows(end, 1.6)) end++;
    return end;
  };
  const isHeading = (from: number, end: number) => {
    if (end === from || end - from > headingLines) return false;
    if (lines.to[end - 1]! - lines.from[from]! > headingLetters * 4) return false;
    let words = '';
    for (let line = from; line < end; line++) words += wordsOf(line);
    return words.length > 1 && words.length <= headingLetters && /\p{L}/u.test(words) && !bullet.test(words);
  };
  // At most a few thousand heights (they are kept to a quarter of a point, up to 1,000), so sorting them is cheap.
  const headingSizes = new Set<number>();
  const kept = (size: number) => Math.round(size * 2) / 2;
  for (let line = 0; line < lines.count; ) {
    const end = headingEnd(line);
    if (isHeading(line, end)) headingSizes.add(kept(lines.size[line]!));
    line = Math.max(end, line + 1);
  }
  const ranks = [...headingSizes].sort((a, b) => b - a);
  const levelOf = (size: number) => (kept(size) === ranks[0] ? 1 : kept(size) === ranks[1] ? 2 : 3);

  let started = false;
  let inList = false;
  /** Starts a block: a blank line before it, except between two items of a list. */
  const start = (item: boolean) => {
    if (started) out.write(item && inList ? '\n' : '\n\n');
    started = true;
    inList = item;
  };
  let nextMissing = 0;
  /** Notes each page up to `page` whose text may be missing, once its lines are written. */
  const noteMissing = (page: number) => {
    for (; nextMissing < missing.length && missing[nextMissing]! <= page; nextMissing++) {
      start(false);
      out.write(`*Some text on page ${missing[nextMissing]} may be missing.*`);
    }
  };

  // A run of tall lines that is no heading is looked at once, not again from each of its lines.
  let plainUntil = 0;
  for (let line = 0; line < lines.count; ) {
    noteMissing(lines.page[line]! - 1);
    const end = line < plainUntil ? line : headingEnd(line);
    plainUntil = Math.max(plainUntil, end);
    if (isHeading(line, end)) {
      start(false);
      const words: string[] = [];
      for (; line < end; line++) words.push(wordsOf(line));
      // A `#` at the end of a heading would be read as its closing mark.
      out.write(`${'#'.repeat(levelOf(lines.size[line - 1]!))} ${escapeMarkdown(words.join(' ')).replace(/(#+)$/, '\\$1')}`);
      continue;
    }
    // A paragraph or a list item: its first line, then every line that goes on with it.
    let words = wordsOf(line);
    if (words === '') {
      line++;
      continue;
    }
    const mark = bullet.exec(words);
    const number = mark ? null : numbered.exec(words);
    start(mark !== null || number !== null);
    if (mark) out.write(`- ${escapeLine(words.slice(mark[0].length))}`);
    else if (number) out.write(`${number[1]}${number[2]} ${escapeLine(words.slice(number[0].length))}`);
    else out.write(escapeLine(words));
    for (line++; line < lines.count && follows(line); line++) {
      const next = wordsOf(line);
      if (next === '') continue;
      if (bullet.test(next) || numbered.test(next)) break;
      // A line that ends well short of the others, before one that starts a sentence, ends its paragraph.
      const short = lines.to[line - 1]! - lines.from[line - 1]! < longest * 0.6;
      if (short && (/[.!?:;\u0964\u3002]["')\]\u201D\u2019]*$/.test(words) || /^[\p{Lu}\p{N}]/u.test(next))) break;
      const glued = words.endsWith('\u00AD') || /\p{L}-$/u.test(words) || (unspaced.test(words.at(-1) ?? '') && unspaced.test(next[0]!));
      out.write(`${glued ? '' : ' '}${escapeMarkdown(next)}`);
      words = next;
    }
  }
  noteMissing(Number.POSITIVE_INFINITY);
  out.write('\n');
  return out.finish();
}

/** The engine, with the limits given; tests pass small ones. */
export function makeRun(limits: Partial<TextLimits> = {}, most = maxMarkdownBytes, mostLines = maxLines): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('This tool takes one file.');
    const lines = new Lines(mostLines);
    const sizes = new Map<number, number>();
    const missing: number[] = [];
    let page = 0;
    // The open line's height and place are its longest piece's; a line that ends inside a piece leaves that piece's for the next.
    let [size, y, weight] = [0, 0, -1];
    const take = (piece: TextPiece) => {
      const letters = piece.str.trim().length;
      if (letters === 0 || letters <= weight || piece.size === undefined || piece.y === undefined) return;
      [size, y, weight] = [Math.min(Math.round(piece.size * 4) / 4, 1000), piece.y, letters];
    };
    const text = new TextFile(
      { maxBytes: most, ...limits },
      {
        piece: take,
        line(from, to) {
          lines.add(from, to, size, y, page);
          add(sizes, size, to - from);
          weight = 0;
        },
      },
    );
    await readText(
      file,
      passwordAt(options),
      {
        startPage(number) {
          page = number;
          [size, y, weight] = [0, 0, -1];
          text.startPage(number);
        },
        add: (pieces) => text.add(pieces),
        endPage(refused) {
          if (refused) missing.push(page);
          text.endPage(false);
        },
      },
      (done, total) => onProgress(pageStep(done, total)),
      tools,
    );
    if (!text.hasText) return [];
    return [markdown(text.finish(), lines, sizes, missing, limits.maxBytes ?? most)];
  };
}

export const run: Engine<Options> = makeRun();

export const inspect: Inspector = inspectPdf;
