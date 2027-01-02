// Putting a page's parts in order (add-pdf-to-office, design decision 4): words into lines, lines into columns and
// paragraphs, ruled lines into tables, lines of words that stand under each other into tables with no rules, and
// drawings into pictures. All of it is worked out from where things stand, so some of it can be wrong, and the pages say
// so. Plain functions over page-parts.ts's parts; no PDF.js here.

import type { Box, Fill, Parts, Rule, Word } from './page-parts';

export type Look = { size: number; font: string; family: Word['family']; bold: boolean; italic: boolean; colour: string; behind: string | undefined; bar: boolean; up: 'up' | 'down' | undefined; underline: boolean; strike: boolean };
export type Run = Look & { text: string };
/** Words that stand together on one line. */
export type Line = { runs: Run[]; x: number; right: number; y: number; size: number; rtl: boolean; words: number; /** Where the words after each tab stand. */ tabs: { at: number; kind: 'left' | 'right' | 'centre' }[] };
/** Where a run of lines stands: `part` when it is one of two or more columns side by side. */
export type Column = { x: number; right: number; part: boolean };
export type Paragraph = { kind: 'paragraph'; runs: Run[]; x: number; right: number; top: number; bottom: number; first: number; lines: number; pitch: number; size: number; align: 'left' | 'right' | 'centre' | 'justify'; rtl: boolean; tabs: Line['tabs']; /** Its lines, as they stand. */ own: Line[]; /** The column it stands in. */ column: Column };
/** A line drawn across the page. */
export type Stroke = { kind: 'stroke'; box: Box };
export type TableCell = { row: number; column: number; rows: number; columns: number; lines: Line[]; fill: string | undefined; ruled: boolean };
export type Table = { kind: 'table'; box: Box; columns: number[]; rows: number[]; cells: TableCell[]; ruled: boolean; /** For a table with no grid: whether a line stands above its first row and below each row. */ lines: boolean[] };
export type Picture = { kind: 'picture'; box: Box; /** Whether words drawn on it are part of it. */ words: boolean };
export type Item = Paragraph | Table | Picture | Stroke;

const maxTableRules = 2_000;
const maxTablePlaces = 100_000;
/** The most pictures one page gives. */
const maxPagePictures = 500;

/** The most looks at a page's boxes and lines one table takes: past it, only the last drawn are looked at. */
const maxLooks = 20_000_000;
const lastOf = <T,>(list: readonly T[], times: number): readonly T[] => (list.length * times <= maxLooks ? list : list.slice(-Math.floor(maxLooks / times)));

const wordsFit = (word: Word) => word.turn === 0;
const middleOf = (word: Word) => ({ x: word.x + word.width / 2, y: word.y - word.size * 0.3 });
const inside = (box: Box, x: number, y: number, room = 0) => x >= box.x - room && x <= box.x + box.width + room && y >= box.y - room && y <= box.y + box.height + room;

/** Words into lines: those whose base lines are level, split where there is a wide gap when `split`. */
export function linesOf(words: readonly Word[], split = true): Line[] {
  const sorted = words.map((word, index) => ({ word, index })).sort((a, b) => a.word.y - b.word.y || a.word.x - b.word.x || a.index - b.index);
  const rows: { y: number; size: number; words: Word[] }[] = [];
  for (const { word } of sorted) {
    const row = rows.at(-1);
    // A smaller word a little above or below is raised or lowered text of the same line.
    if (row && Math.abs(word.y - row.y) < 0.42 * Math.max(row.size, word.size) && (Math.abs(word.y - row.y) < 0.2 * Math.min(row.size, word.size) || Math.min(row.size, word.size) < 0.85 * Math.max(row.size, word.size))) {
      row.words.push(word);
      if (word.size > row.size) [row.size, row.y] = [word.size, word.y];
    } else rows.push({ y: word.y, size: word.size, words: [word] });
  }
  return rows.flatMap((row) => {
    row.words.sort((a, b) => a.x - b.x);
    const rtl = row.words.filter((word) => word.rtl).length * 2 > row.words.length;
    // Split where there is a wide gap first: what stands in another column says nothing of this line's height or size.
    const groups: { words: Word[]; right: number }[] = [];
    for (const word of row.words) {
      const group = groups.at(-1);
      const last = group?.words.at(-1);
      const gap = group ? word.x - group.right : 0;
      const marked = group?.words.length === 1 && gap < 4 * word.size && mark.test(last!.text);
      const limit = Math.max(1.6 * Math.min(last?.size ?? word.size, word.size), 7);
      if (group && (!split || marked || gap <= limit)) {
        group.words.push(word);
        group.right = Math.max(group.right, word.x + word.width);
      } else groups.push({ words: [word], right: word.x + word.width });
    }
    const lines = groups.map(({ words: own }) => lineOf(own, rtl));
    // Pieces of a mostly right-to-left line stand from the right: put back in reading order.
    if (rtl) for (const each of lines) each.runs.reverse();
    return rtl ? lines.reverse() : lines;
  });
}

/** The left-most and right-most edges of lines, however many there are. */
const leftOf = (lines: readonly Line[]) => lines.reduce((least, line) => Math.min(least, line.x), Infinity);
const rightOf = (lines: readonly Line[]) => lines.reduce((most, line) => Math.max(most, line.right), -Infinity);

/** Words on one line, in order from the left, as a line. */
function lineOf(words: readonly Word[], rtl: boolean): Line {
  const tallest = words.reduce((most, word) => (word.size > most.size ? word : most));
  const { size, y } = tallest;
  const line: Line = { runs: [], x: words[0]!.x, right: words[0]!.x, y, size, rtl, words: 0, tabs: [] };
  // Only the word before is looked at, never the run so far: a line can hold a page's every word.
  let before = '';
  const spaceEnds = (text: string) => text === '' || /\s/.test(text.at(-1)!);
  for (const word of words) {
    const gap = word.x - line.right;
    const last = line.runs.at(-1);
    // The same words drawn twice, for a heavier look or a shadow, are written once.
    if (last && gap < -0.6 * word.width && word.width > 0 && before.trim() === word.text.trim()) continue;
    const small = word.size < size * 0.85;
    const up = small && word.y < y - size * 0.15 ? 'up' : small && word.y > y + size * 0.08 ? 'down' : undefined;
    const look: Look = { size: up ? size : word.size, font: word.font, family: word.family, bold: word.bold, italic: word.italic, colour: word.colour, behind: word.behind, bar: word.bar, up, underline: word.underline, strike: word.strike };
    if (last && line.words === 1 && gap > 0.5 * word.size && mark.test(last.text)) {
      last.text += '\t';
      before = '\t';
      line.tabs.push({ at: word.x, kind: 'left' });
    }
    const between = last && gap > 0.12 * word.size && !spaceEnds(before) && !/^\s/.test(word.text) ? ' ' : '';
    if (last && sameLook(last, look)) last.text += between + word.text;
    else {
      if (last && between) last.text += between;
      line.runs.push({ ...look, text: word.text });
    }
    before = word.text;
    line.words += 1;
    line.right = Math.max(line.right, word.x + word.width);
  }
  return line;
}

const sameLook = (a: Look, b: Look) => Math.abs(a.size - b.size) < 0.6 && a.font === b.font && a.bold === b.bold && a.italic === b.italic && a.colour === b.colour && a.behind === b.behind && a.up === b.up && a.underline === b.underline && a.strike === b.strike;
export const textOf = (line: { runs: readonly Run[] }) => line.runs.map((run) => run.text).join('');

/** Close numbers as one: their middles, in order. */
function gathered(values: readonly number[], near = 3): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: { sum: number; count: number; last: number }[] = [];
  for (const value of sorted) {
    const last = out.at(-1);
    if (last && value - last.last <= near) {
      last.sum += value;
      last.count++;
      last.last = value;
    } else out.push({ sum: value, count: 1, last: value });
  }
  return out.map((each) => each.sum / each.count);
}
const nearest = (values: readonly number[], value: number) => {
  let best = 0;
  for (let index = 1; index < values.length; index++) if (Math.abs(values[index]! - value) < Math.abs(values[best]! - value)) best = index;
  return best;
};

/** Lines across that meet end to end, as one line each. */
function acrossJoined(rules: readonly Rule[]): Rule[] {
  const out: Rule[] = [];
  for (const rule of rules.filter((each) => each.across).sort((a, b) => Math.round(a.at) - Math.round(b.at) || a.from - b.from)) {
    const last = out.at(-1);
    if (last && Math.abs(last.at - rule.at) < 1 && rule.from <= last.to + 2) last.to = Math.max(last.to, rule.to);
    else out.push({ ...rule });
  }
  return out;
}

/** The tables a page's ruled lines make. */
export function ruledTables(parts: Parts): { box: Box; xs: number[]; ys: number[]; across: Rule[]; down: Rule[] }[] {
  const across = parts.rules.filter((rule) => rule.across);
  const down = parts.rules.filter((rule) => !rule.across);
  // A page with this many rules is a drawing or a grid of dots, not a table.
  if (across.length === 0 || down.length === 0 || across.length > maxTableRules || down.length > maxTableRules) return [];
  const group = Array.from({ length: across.length + down.length }, (_, index) => index);
  const find = (index: number): number => {
    while (group[index] !== index) index = group[index] = group[group[index]!]!;
    return index;
  };
  for (const [a, rule] of across.entries()) for (const [b, other] of down.entries()) {
    if (other.at >= rule.from - 3 && other.at <= rule.to + 3 && rule.at >= other.from - 3 && rule.at <= other.to + 3) group[find(a)] = find(across.length + b);
  }
  const sets = new Map<number, { across: Rule[]; down: Rule[] }>();
  for (let index = 0; index < group.length; index++) {
    const key = find(index);
    let set = sets.get(key);
    if (!set) sets.set(key, (set = { across: [], down: [] }));
    if (index < across.length) set.across.push(across[index]!);
    else set.down.push(down[index - across.length]!);
  }
  const tables = [];
  for (const set of sets.values()) {
    if (set.across.length < 2 || set.down.length < 2) continue;
    const ys = gathered(set.across.map((rule) => rule.at));
    const xs = gathered(set.down.map((rule) => rule.at));
    if (ys.length < 2 || xs.length < 2 || (ys.length - 1) * (xs.length - 1) < 2 || ys.length * xs.length > maxTablePlaces) continue;
    tables.push({ xs, ys, ...set, box: { x: xs[0]!, y: ys[0]!, width: xs.at(-1)! - xs[0]!, height: ys.at(-1)! - ys[0]! } });
  }
  return tables.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}

/** A ruled table's cells, joined where no line stands between two places. */
function cellsOf({ xs, ys, across, down, box }: ReturnType<typeof ruledTables>[number], words: readonly Word[], fills: readonly Fill[]): Table {
  const [columns, rows] = [xs.length - 1, ys.length - 1];
  /** Whether a line stands on the right of, and below, each place. */
  const right = new Uint8Array(columns * rows);
  const below = new Uint8Array(columns * rows);
  const spans = (values: readonly number[], rule: Rule, take: (index: number) => void) => {
    for (let index = 0; index + 1 < values.length; index++) {
      const middle = (values[index]! + values[index + 1]!) / 2;
      if (middle >= rule.from && middle <= rule.to) take(index);
    }
  };
  for (const rule of down) {
    const line = nearest(xs, rule.at) - 1;
    if (line >= 0 && line < columns) spans(ys, rule, (row) => (right[row * columns + line] = 1));
  }
  for (const rule of across) {
    const line = nearest(ys, rule.at) - 1;
    if (line >= 0 && line < rows) spans(xs, rule, (column) => (below[line * columns + column] = 1));
  }
  const taken = new Int32Array(columns * rows).fill(-1);
  const near = lastOf(fills, columns * rows);
  const cells: (TableCell & { words: Word[] })[] = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    if (taken[row * columns + column] !== -1) continue;
    let wide = 1;
    while (column + wide < columns && !right[row * columns + column + wide - 1] && taken[row * columns + column + wide] === -1) wide++;
    let tall = 1;
    const open = (at: number) => {
      for (let each = column; each < column + wide; each++) {
        if (below[(at - 1) * columns + each] || taken[at * columns + each] !== -1) return false;
        if (each > column && right[at * columns + each - 1]) return false;
      }
      return true;
    };
    while (row + tall < rows && open(row + tall)) tall++;
    for (let y = row; y < row + tall; y++) for (let x = column; x < column + wide; x++) taken[y * columns + x] = cells.length;
    const middle = { x: (xs[column]! + xs[column + wide]!) / 2, y: (ys[row]! + ys[row + tall]!) / 2 };
    const fill = near.findLast((each) => inside(each, middle.x, middle.y) && each.width < box.width * 1.5 && each.height < box.height * 1.5)?.colour;
    cells.push({ row, column, rows: tall, columns: wide, lines: [], fill: fill === 'FFFFFF' ? undefined : fill, ruled: true, words: [] });
  }
  const place = (values: readonly number[], value: number) => {
    let index = 0;
    while (index < values.length - 2 && value > values[index + 1]!) index++;
    return index;
  };
  for (const word of words) {
    const { x, y } = middleOf(word);
    cells[taken[place(ys, y) * columns + place(xs, x)]!]!.words.push(word);
  }
  return { kind: 'table', box, columns: xs, rows: ys, ruled: true, lines: [], cells: cells.map(({ words: own, ...cell }) => ({ ...cell, lines: linesOf(own, false) })) };
}

type Row = { y: number; size: number; lines: Line[] };
const rowsOf = (lines: readonly Line[]): Row[] => {
  const rows: Row[] = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - line.y) < 0.5 * Math.min(row.size, line.size)) row.lines.push(line);
    else rows.push({ y: line.y, size: line.size, lines: [line] });
  }
  for (const row of rows) row.lines.sort((a, b) => a.x - b.x);
  return rows;
};

/** The columns lines stand in, where a gap runs down between them: stretches from left to right that words cover. */
function stretches(rows: readonly Row[]): { from: number; to: number }[] {
  const marks = rows.flatMap((row) => row.lines.map((line) => ({ from: line.x, to: line.right }))).sort((a, b) => a.from - b.from);
  const out: { from: number; to: number }[] = [];
  for (const mark of marks) {
    const last = out.at(-1);
    if (last && mark.from < last.to + 2) last.to = Math.max(last.to, mark.to);
    else out.push({ ...mark });
  }
  return out;
}

/**
 * Lines one under another that make a table with no rules: at least three rows, two or more pieces on most of them, and
 * pieces that keep to the same columns. Two columns of running text look alike but for how full they are, and are not.
 */
function openTables(rows: readonly Row[]): { from: number; to: number; columns: { from: number; to: number }[] }[] {
  const tables: { from: number; to: number; columns: { from: number; to: number }[] }[] = [];
  let at = 0;
  while (at < rows.length) {
    if (rows[at]!.lines.length < 2) {
      at++;
      continue;
    }
    let end = at + 1;
    let columns = stretches(rows.slice(at, end));
    // Grown a row at a time, by joining the row's pieces to the columns so far.
    for (; end < rows.length; end++) {
      const row = rows[end]!;
      if (row.y - rows[end - 1]!.y > 3.2 * Math.max(row.size, rows[end - 1]!.size)) break;
      if (row.lines.length < 2) {
        // A row with one piece goes on with the table only inside one column, as words that wrap do.
        const line = row.lines[0]!;
        if (!columns.some((each) => line.x >= each.from - 3 && line.right <= each.to + 3)) break;
        if (rows[end + 1] && rows[end + 1]!.lines.length < 2 && rows[end + 2]?.lines.length !== undefined && rows[end + 2]!.lines.length < 2) break;
        continue;
      }
      const joined: { from: number; to: number }[] = [];
      for (const mark of [...columns, ...row.lines.map((line) => ({ from: line.x, to: line.right }))].sort((a, b) => a.from - b.from)) {
        const last = joined.at(-1);
        if (last && mark.from < last.to + 2) last.to = Math.max(last.to, mark.to);
        else joined.push({ ...mark });
      }
      if (joined.length < 2 || joined.length < columns.length - 1) break;
      columns = joined;
    }
    while (end > at + 1 && rows[end - 1]!.lines.length < 2 && rows[end - 1]!.y - rows[end - 2]!.y > 1.7 * rows[end - 1]!.size) end--;
    const held = rows.slice(at, end);
    const many = held.filter((row) => row.lines.length >= 2).length;
    if (held.length >= 3 && many >= 3 && columns.length >= 2 && !isProse(held, columns)) tables.push({ from: at, to: end, columns });
    at = Math.max(end, at + 1);
  }
  return tables;
}

/** Whether columns are full of running text: most lines reach across most of their column. */
function isProse(rows: readonly Row[], columns: readonly { from: number; to: number }[]): boolean {
  if (columns.length > 3 || rows.length < 4) return false;
  const full = columns.map((column) => {
    const lines = rows.flatMap((row) => row.lines.filter((line) => line.x >= column.from - 1 && line.right <= column.to + 1));
    const wide = lines.filter((line) => line.right - line.x > 0.75 * (column.to - column.from) && line.words >= 1 && textOf(line).split(/\s+/).length >= 4);
    return lines.length > 0 && wide.length / lines.length > 0.5;
  });
  return full.filter(Boolean).length >= 2;
}

/**
 * Whether two sides of a gap are columns to read one after the other: one at least runs on as text does, and neither is a
 * list of numbers, as amounts beside their labels are. Anything else keeps its rows.
 */
function readApart(sides: readonly (readonly Row[])[]): boolean {
  let running = 0;
  for (const side of sides) {
    const lines = side.flatMap((row) => row.lines);
    const [x, right] = [leftOf(lines), rightOf(lines)];
    const texts = lines.map(textOf);
    if (texts.filter((text) => /\d/.test(text) && !/\p{L}/u.test(text)).length > lines.length * 0.4) return false;
    if (lines.filter((line, index) => line.right - line.x > 0.7 * (right - x) && texts[index]!.trim().split(/\s+/, 4).length >= 4).length >= lines.length * 0.4) running++;
  }
  return running > 0;
}

/** Splits rows into bands of the same columns of running text, each column read whole before the next. */
function readingOrder(rows: readonly Row[], depth = 0): (Column & { lines: Line[] })[] {
  const whole = () => {
    const lines = rows.flatMap((row) => row.lines);
    return lines.length === 0 ? [] : [{ lines, x: leftOf(lines), right: rightOf(lines), part: depth > 0 }];
  };
  const several = rows.filter((row) => row.lines.length >= 2);
  if (several.length < 4 || depth >= 3) return whole();
  // The gap most rows share.
  const votes = new Map<number, number>();
  for (const row of several) for (let index = 1; index < row.lines.length; index++) {
    const [from, to] = [Math.ceil(row.lines[index - 1]!.right / 4), Math.floor(row.lines[index]!.x / 4)];
    for (let at = from; at <= Math.min(to, from + 60); at++) votes.set(at, (votes.get(at) ?? 0) + 1);
  }
  const best = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  if (!best || best[1] < 4 || best[1] < several.length * 0.5) return whole();
  const shared = [...votes].filter(([, count]) => count === best[1]).map(([at]) => at);
  const gutter = shared[shared.length >> 1]! * 4;
  const crosses = (row: Row) => row.lines.some((line) => line.x < gutter - 1 && line.right > gutter + 1);
  const out: (Column & { lines: Line[] })[] = [];
  let band: Row[] = [];
  const flush = () => {
    // Rows under the left column only, clear of the last row both had, come after both: a heading for what follows.
    const last = band.findLastIndex((row) => row.lines.some((line) => line.x >= gutter)) + 1;
    const after = last > 0 && last < band.length && band[last]!.y - band[last - 1]!.y > 1.9 * band[last]!.size ? band.splice(last) : [];
    const sides = [(line: Line) => line.x < gutter, (line: Line) => line.x >= gutter].map((side) => band.map((row) => ({ ...row, lines: row.lines.filter(side) })).filter((row) => row.lines.length > 0));
    if (sides[0]!.length >= 2 && sides[1]!.length >= 2 && readApart(sides)) for (const side of sides) out.push(...readingOrder(side, depth + 1));
    else if (band.length > 0) {
      const lines = band.flatMap((row) => row.lines);
      out.push({ lines, x: leftOf(lines), right: rightOf(lines), part: depth > 0 });
    }
    band = [];
    full.push(...after);
  };
  let full: Row[] = [];
  const flushFull = () => {
    const lines = full.flatMap((row) => row.lines);
    if (lines.length > 0) out.push({ lines, x: leftOf(lines), right: rightOf(lines), part: depth > 0 });
    full = [];
  };
  for (const row of rows) {
    if (crosses(row)) {
      flush();
      full.push(row);
    } else {
      flushFull();
      band.push(row);
    }
  }
  flush();
  flushFull();
  return out;
}

/** A line that so far is only a bullet or a number, whose words follow after a gap. */
export const mark = /^\s*(?:[\u2022\u25CF\u25AA\u25E6\u2023\u2043\u00B7\u25CB\u25A0\uF0B7\uF0A7*\u2013-]|\(?(?:[0-9]{1,3}|[a-zA-Z]|[ivxIVX]{1,5})[.)])\s*$/;
export const bullet = /^\s*(?:[\u2022\u25CF\u25AA\u25E6\u2023\u2043\u00B7\u25CB\u25A0\uF0B7\uF0A7*\u2013-]\s|(?:\(?[0-9]{1,3}|\(?[a-zA-Z]|\(?[ivxIVX]{1,5})[.)]\s)/;
const firstWord = (line: Line) => {
  const text = textOf(line).trimStart();
  const end = text.search(/\s/);
  return ((end < 0 ? text.length : end) / Math.max(1, text.length)) * (line.right - line.x);
};

/** Pieces of one row as one line, a tab before each after the first: a header's left, middle and right, or a form's gaps. */
function together(row: Row, column: Column): Line {
  const [first, ...rest] = row.lines;
  if (rest.length === 0) return first!;
  const line: Line = { ...first!, runs: [...first!.runs], tabs: [...first!.tabs], right: rightOf(row.lines), size: row.size, words: row.lines.reduce((sum, each) => sum + each.words, 0) };
  const middle = (column.x + column.right) / 2;
  for (const each of rest) {
    const kind = each === rest.at(-1) && column.right - each.right < 3 ? 'right' : Math.abs((each.x + each.right) / 2 - middle) < 6 ? 'centre' : 'left';
    line.tabs.push({ at: kind === 'right' ? each.right : kind === 'centre' ? middle : each.x, kind });
    line.runs.push({ ...each.runs[0]!, text: '\t' }, ...each.runs);
  }
  return line;
}

/** A column's lines as paragraphs. */
export function paragraphsOf(apart: readonly Line[], column: Column): Paragraph[] {
  const lines = rowsOf(apart).map((row) => together(row, column));
  const out: Paragraph[] = [];
  let now: Line[] = [];
  const wide = column.right - column.x;
  const flush = () => {
    if (now.length === 0) return;
    const [first, last] = [now[0]!, now.at(-1)!];
    const rest = now.slice(1);
    const x = rest.length > 0 ? leftOf(rest) : first.x;
    const right = rightOf(now);
    const [lefts, rights] = [now.map((line) => line.x - column.x), now.map((line) => column.right - line.right)];
    const middle = now.every((_, index) => Math.abs(lefts[index]! - rights[index]!) < 0.04 * wide + 2) && lefts.some((each) => each > 0.03 * wide + 3);
    const toRight = !middle && rights.every((each) => each < 2) && lefts.some((each) => each > 0.12 * wide) && (now.length === 1 || lefts.reduce((a, b) => Math.max(a, b)) - lefts.reduce((a, b) => Math.min(a, b)) > 4);
    const even = now.length >= 3 && now.slice(0, -1).every((line) => Math.abs(line.right - right) < 0.3 * line.size) && !middle;
    // Each run's text is put together at the end: a page's every line can be one paragraph, and one run.
    const joined: { look: Run; texts: string[] }[] = [];
    let before = '';
    for (const [index, line] of now.entries()) {
      for (const [place, run] of line.runs.entries()) {
        const text = index > 0 && place === 0 && before !== '' && !/[\s-]/.test(before) && !/^\s/.test(run.text) && !isJoined(before, run.text) ? ` ${run.text}` : run.text;
        const held = joined.at(-1);
        if (held && sameLook(held.look, run)) held.texts.push(text);
        else joined.push({ look: run, texts: [text] });
        before = text.at(-1) ?? before;
      }
    }
    const runs: Run[] = joined.map(({ look, texts }) => ({ ...look, text: texts.join('') }));
    const pitch = now.length > 1 ? (last.y - first.y) / (now.length - 1) : first.size * 1.2;
    const size = now.reduce((most, line) => Math.max(most, line.size), 0);
    out.push({ kind: 'paragraph', runs, x, right, first: first.x - x, top: first.y - first.size * 0.8, bottom: last.y + last.size * 0.22, lines: now.length, pitch, size, align: middle ? 'centre' : first.rtl ? 'left' : toRight ? 'right' : even ? 'justify' : 'left', rtl: first.rtl, tabs: now.length === 1 || bullet.test(textOf(first)) ? first.tabs : [], own: now, column });
    now = [];
  };
  /** How far right the lines around each one reach: where the running text they are part of turns, not where a header ends. */
  const turns: number[] = [];
  for (let from = 0; from < lines.length; ) {
    let to = from + 1;
    while (to < lines.length && lines[to]!.y - lines[to - 1]!.y < 1.95 * lines[to]!.size && Math.abs(lines[to]!.size - lines[to - 1]!.size) < 0.6) to++;
    const reach = rightOf(lines.slice(from, to));
    for (; from < to; from++) turns.push(reach - column.x > 0.6 * wide ? reach : column.right);
  }
  for (const [place, line] of lines.entries()) {
    const last = now.at(-1);
    if (last) {
      const gap = line.y - last.y;
      const pitch = now.length > 1 ? last.y - now.at(-2)!.y : 0;
      const heavy = (each: Line) => each.runs.every((run) => run.bold);
      const centred = (each: Line) => Math.abs(each.x - column.x - (column.right - each.right)) < 0.04 * wide + 2;
      const ends =
        last.tabs.length > 0 && !mark.test(textOf(last).split('\t')[0]!) ||
        (line.tabs.length > 0) ||
        gap <= 0.3 * line.size ||
        gap > 1.95 * Math.max(line.size, last.size) ||
        (pitch > 0 && gap > pitch * 1.25 + 1) ||
        Math.abs(line.size - last.size) > 0.08 * last.size + 0.3 ||
        heavy(line) !== heavy(last) ||
        line.rtl !== last.rtl ||
        bullet.test(textOf(line)) ||
        // The line before had room for this one's first word, so it was the last of its own.
        (!line.rtl && !centred(line) && last.right + firstWord(line) + 0.3 * line.size < turns[place - 1]! - 0.02 * wide - 2) ||
        // So for lines set in the middle: one that ends with room to spare was ended there.
        (!line.rtl && centred(line) && centred(last) && last.right - last.x + firstWord(line) + 0.3 * line.size < 0.9 * wide && last.right - last.x < 0.7 * wide) ||
        // A line set further in than the one above, unless that is the first of its own.
        (now.length > 1 && !centred(line) && line.x - last.x > 0.9 * line.size);
      if (ends) flush();
    }
    now.push(line);
  }
  flush();
  return out;
}
/** Chinese and Japanese run on from line to line with no space. */
const isJoined = (before: string, after: string) => /[\u3000-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(before) && /^[\u3000-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(after);

/** Boxes that touch, as one each. Past `most`, they are all one drawing. */
function clusters(boxes: readonly Box[], near: number, most = 3_000): { box: Box; count: number }[] {
  if (boxes.length === 0) return [];
  const around = (list: readonly Box[]): Box => {
    const [x, y] = [Math.min(...list.map((each) => each.x)), Math.min(...list.map((each) => each.y))];
    return { x, y, width: Math.max(...list.map((each) => each.x + each.width)) - x, height: Math.max(...list.map((each) => each.y + each.height)) - y };
  };
  if (boxes.length > most) {
    let [left, top, right, bottom] = [Infinity, Infinity, 0, 0];
    for (const each of boxes) {
      left = Math.min(left, each.x);
      top = Math.min(top, each.y);
      right = Math.max(right, each.x + each.width);
      bottom = Math.max(bottom, each.y + each.height);
    }
    return [{ box: { x: left, y: top, width: right - left, height: bottom - top }, count: boxes.length }];
  }
  let held = boxes.map((box) => ({ box, count: 1 }));
  for (let changed = true, turn = 0; changed && turn < 20; turn++) {
    changed = false;
    const next: typeof held = [];
    for (const each of held) {
      const met = next.find(({ box }) => each.box.x <= box.x + box.width + near && each.box.x + each.box.width >= box.x - near && each.box.y <= box.y + box.height + near && each.box.y + each.box.height >= box.y - near);
      if (met) {
        met.box = around([met.box, each.box]);
        met.count += each.count;
        changed = true;
      } else next.push({ ...each });
    }
    held = next;
  }
  return held;
}

/** A drawing's box, with the plain box it was drawn on when there is one not much larger. */
function withGround(box: Box, fills: readonly Fill[]): Box {
  const ground = fills.find((fill) => inside(fill, box.x, box.y, 2) && inside(fill, box.x + box.width, box.y + box.height, 2) && fill.width * fill.height < 4 * box.width * box.height);
  return ground ? { x: ground.x, y: ground.y, width: ground.width, height: ground.height } : box;
}

/** Whether too many of a page's letters could not be read for its words to be of use: one in fifty, and three at least. */
function isUnreadable(words: readonly Word[]): boolean {
  let [lost, all] = [0, 0];
  for (const { text } of words) {
    all += text.length;
    for (let at = text.indexOf('\uFFFD'); at >= 0; at = text.indexOf('\uFFFD', at + 1)) lost++;
  }
  return lost >= 3 && lost * 50 >= all;
}

export type Layout = { items: Item[]; words: number; turned: { line: Line; turn: number }[]; unreadable: boolean; scanned: boolean };

/**
 * A page's items from top to bottom. Words a later box covers are left out, as no reader shows them. With `wordsOnly`
 * every word keeps its place in the text, those on a drawing too, and there are no pictures (PDF to PowerPoint and Excel).
 */
export function layoutOf(parts: Parts, wordsOnly = false): Layout {
  const { width, height } = parts;
  const shown = parts.words.filter((word) => !word.covered);
  const straight = shown.filter(wordsFit);
  const isPage = (box: Box) => box.width * box.height > 0.7 * width * height;
  const tables = ruledTables(parts);
  const items: Item[] = [];
  const free = new Set(straight);
  // Drawings that are more than a line or a box become one picture with the words on them; a table is not one.
  const pictures = clusters(parts.pictures.filter((box) => !isPage(box)), 1).map(({ box }) => ({ box, count: 1, words: false }));
  const drawings = clusters(parts.drawings.filter((box) => !isPage(box) && !tables.some((table) => inside(table.box, box.x + box.width / 2, box.y + box.height / 2))), 6)
    .filter(({ box }) => box.width > 24 && box.height > 24)
    .map(({ box, count }) => ({ box: withGround(box, parts.fills), count, words: true }));
  const all: Picture[] = [];
  for (const { box, count, words } of wordsOnly ? [] : [...drawings, ...pictures]) {
    if (all.length >= maxPagePictures) break;
    if (box.width < 6 || box.height < 6 || all.some((other) => inside(other.box, box.x + box.width / 2, box.y + box.height / 2))) continue;
    // A drawing that is mostly words is a page with ornaments, and keeps its words.
    const on = words ? straight.filter((word) => inside(box, middleOf(word).x, middleOf(word).y)) : [];
    const letters = on.reduce((sum, word) => sum + word.text.length, 0);
    if (words && (letters > 400 || (count < 3 && letters > 40))) continue;
    for (const word of on) free.delete(word);
    all.push({ kind: 'picture', box, words });
  }
  items.push(...all);
  for (const table of tables) {
    if (all.some((picture) => picture.words && inside(picture.box, table.box.x + table.box.width / 2, table.box.y + table.box.height / 2))) continue;
    const own = [...free].filter((word) => inside(table.box, middleOf(word).x, middleOf(word).y, 1));
    if (own.length === 0) continue;
    for (const word of own) free.delete(word);
    items.push(cellsOf(table, own, parts.fills));
  }
  const across = acrossJoined(parts.rules);
  const rows = rowsOf(linesOf([...free]));
  const every = rows.flatMap((row) => row.lines);
  const grids = items.filter((item) => item.kind === 'table');
  const body: Column = { x: Math.min(leftOf(every), ...grids.map((item) => item.box.x)), right: Math.max(rightOf(every), ...grids.map((item) => item.box.x + item.box.width)), part: false };
  // Rows are cut at the tables and pictures between them, so nothing is read across one.
  const cuts = items.flatMap((item) => (item.kind === 'table' || (item.kind === 'picture' && item.box.width > width * 0.4) ? [item.box.y] : []));
  const stretchesOf: Row[][] = [[]];
  let before = -1;
  for (const row of rows) {
    if (cuts.some((cut) => cut > before && cut <= row.y - row.size * 0.3)) stretchesOf.push([]);
    stretchesOf.at(-1)!.push(row);
    before = row.y - row.size * 0.3;
  }
  for (const part of stretchesOf) {
    let from = 0;
    const prose = (rows: readonly Row[]) => {
      const columns = readingOrder(rows);
      for (const column of columns) items.push(...paragraphsOf(column.lines, column.part ? column : body));
    };
    for (const table of openTables(part)) {
      prose(part.slice(from, table.from));
      items.push(openTable(part.slice(table.from, table.to), table.columns, across, parts.fills));
      from = table.to;
    }
    prose(part.slice(from));
  }
  for (const rule of across) {
    if (rule.to - rule.from < 40 || items.length > 2_000) continue;
    const middle = (rule.from + rule.to) / 2;
    if (items.some((item) => item.kind !== 'paragraph' && inside(item.box, middle, rule.at, item.kind === 'table' ? 8 : 2))) continue;
    items.push({ kind: 'stroke', box: { x: rule.from, y: rule.at, width: rule.to - rule.from, height: 0 } });
  }
  // Each run of paragraphs stays in its reading order; tables and pictures go in by where they start.
  const flow = items.filter((item) => item.kind === 'paragraph' || (item.kind === 'table' && !item.ruled));
  const placed = items.filter((item) => item.kind === 'picture' || item.kind === 'stroke' || (item.kind === 'table' && item.ruled)).sort((a, b) => topOf(a) - topOf(b));
  const ordered: Item[] = [];
  for (const item of flow) {
    while (placed[0] && topOf(placed[0]) < topOf(item) && !(ordered.at(-1)?.kind === 'paragraph' && topOf(ordered.at(-1)!) > topOf(placed[0]))) ordered.push(placed.shift()!);
    ordered.push(item);
  }
  ordered.push(...placed);
  const words = shown.length;
  // A page that is one picture, with no words but a stamp or a page number on it, is a scan unless it was read before.
  const letters = (unseen: boolean) => shown.reduce((sum, word) => sum + (word.unseen === unseen ? word.text.length : 0), 0);
  const scanned = parts.pictures.some(isPage) && letters(false) < 100 && letters(true) < 20;
  return { items: ordered, words, turned: turnedLines(shown), unreadable: isUnreadable(shown), scanned };
}
/** Words that do not run straight across, each way they run read on its own. */
function turnedLines(words: readonly Word[]): { line: Line; turn: number }[] {
  const ways = new Map<number, Word[]>();
  for (const word of words) {
    if (word.turn === 0) continue;
    const angle = (word.turn * Math.PI) / 180;
    const [across, down] = [Math.cos(angle), Math.sin(angle)];
    const list = ways.get(word.turn) ?? [];
    ways.set(word.turn, list);
    list.push({ ...word, x: word.x * across + word.y * down, y: word.y * across - word.x * down });
  }
  return [...ways].flatMap(([turn, list]) => linesOf(list, false).map((line) => ({ line, turn })));
}
export const topOf = (item: Item) => (item.kind === 'paragraph' ? item.top : item.box.y);

function openTable(rows: readonly Row[], columns: readonly { from: number; to: number }[], across: readonly Rule[], fills: readonly Fill[]): Table {
  const cells: TableCell[] = [];
  const edges = [columns[0]!.from, ...columns.slice(1).map((column, index) => (columns[index]!.to + column.from) / 2), columns.at(-1)!.to];
  const held: Row[][] = [];
  // A row with fewer pieces, close under the last, is more of its words.
  for (const row of rows) {
    const last = held.at(-1)?.at(-1);
    if (last && row.lines.length === 1 && row.y - last.y < 1.35 * row.size && !row.lines.some((line) => line.x < columns[0]!.to)) held.at(-1)!.push(row);
    else held.push([row]);
  }
  for (const [row, group] of held.entries()) {
    const byColumn = new Map<number, Line[]>();
    for (const each of group) for (const line of each.lines) {
      const middle = (line.x + line.right) / 2;
      const column = Math.max(0, columns.findIndex((other) => middle >= other.from - 2 && middle <= other.to + 2));
      const list = byColumn.get(column);
      if (list) list.push(line);
      else byColumn.set(column, [line]);
    }
    for (const [column, lines] of byColumn) cells.push({ row, column, rows: 1, columns: 1, lines, fill: undefined, ruled: false });
  }
  const top = rows[0]!.y - rows[0]!.size;
  const bottom = rows.at(-1)!.y + rows.at(-1)!.size * 0.3;
  const ends = [top, ...held.map((group) => group.at(-1)!.y)];
  const tops = held.map((group) => group[0]!.y - group[0]!.size);
  const [left, right] = [edges[0]!, edges.at(-1)!];
  const level = lastOf(across, ends.length);
  const lines = ends.map((end, index) => level.some((rule) => rule.at > end - (index === 0 ? 9 : 0) && rule.at < (tops[index] ?? bottom + 9) + 3 && Math.min(rule.to, right) - Math.max(rule.from, left) > 0.6 * (right - left)));
  const table: Table = { kind: 'table', box: { x: left, y: top, width: right - left, height: bottom - top }, columns: edges, rows: [...tops, bottom], cells, ruled: false, lines };
  // Each column's edge goes where its words start, or end when they are set to the right, so they stand where they did.
  const aligned = columnsAligned(table);
  for (let index = 1; index < columns.length; index++) {
    if (aligned[index] === 'left') edges[index] = columns[index]!.from;
    else if (aligned[index - 1] === 'right') edges[index] = columns[index - 1]!.to;
  }
  const near = lastOf(fills, cells.length);
  for (const cell of cells) {
    const [x, y] = [(table.columns[cell.column]! + table.columns[cell.column + 1]!) / 2, cell.lines[0]!.y - cell.lines[0]!.size * 0.3];
    const fill = near.findLast((each) => inside(each, x, y) && each.height < table.box.height * 1.5)?.colour;
    cell.fill = fill === 'FFFFFF' ? undefined : fill;
  }
  return table;
}

/** How each column of a table lines its words up: the side on which its cells' words start or end most evenly. */
export function columnsAligned(table: Table): ('left' | 'right' | 'centre')[] {
  const columns = table.columns.length - 1;
  const edges = Array.from({ length: columns }, () => ({ left: [] as number[], right: [] as number[], centre: [] as number[] }));
  const numbers = new Array<number>(columns).fill(0);
  for (const cell of table.cells) {
    if (cell.columns !== 1 || cell.lines.length === 0) continue;
    const edge = edges[cell.column]!;
    if (/^[\s\d.,()%+\u2212\u20B9$\u20AC\u00A3-]*\d[\s\d.,()%-]*$/.test(textOf(cell.lines[0]!).slice(0, 60))) numbers[cell.column]!++;
    const [left, right] = [leftOf(cell.lines), rightOf(cell.lines)];
    edge.left.push(left);
    edge.right.push(right);
    edge.centre.push((left + right) / 2);
  }
  // The middle half of the edges, so one heading set another way does not decide.
  const spread = (values: number[]) => {
    values.sort((a, b) => a - b);
    const few = values.length < 4;
    return values[few ? values.length - 1 : Math.floor((values.length - 1) * 0.8)]! - values[few ? 0 : Math.ceil((values.length - 1) * 0.2)]!;
  };
  return edges.map(({ left, right, centre }, index) => {
    if (left.length < 2) return 'left';
    const [l, r, c] = [spread(left), spread(right), spread(centre)];
    // Numbers of one length line up on both sides: they are set to the right, as numbers are.
    if (l <= r + 1 && l <= c + 1 && !(r <= 1 && numbers[index]! > left.length / 2 && left.at(-1)! - left[0]! > 1.5)) return 'left';
    return r <= c + 1 ? 'right' : 'centre';
  });
}
