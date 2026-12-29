// Markdown read into blocks of styled words, for Text and Markdown to PDF (add-text-tools, design decision 5). Our own
// small reader: headings, paragraphs, lists inside lists, quotes, code (fenced, indented and inline), rules, bold,
// italic, links, line breaks, backslash escapes and the common entities. Raw HTML is words like any other. A picture is
// its description: its address is never fetched, and neither is a link's. A table is kept as typed, in fixed-width
// letters. Footnotes, reference links and strikethrough are shown as typed.
//
// Built for hostile text: every step looks at each character a fixed number of times. No recursion, no backtracking
// pattern over text of any length, brackets and code marks matched in one pass, lists and quotes only `deepest` deep.

/** How a run of words is written; `link` is an http, https or mailto address. */
export type Run = { text: string; bold: boolean; italic: boolean; code: boolean; link?: string };

/** Where a block sits: how many lists and quotes it is inside, and, for a list item's first block, its mark. */
export type Place = { list: number; quote: number; mark?: string };

export type Block = Place &
  (
    | { kind: 'heading'; rank: number; runs: Run[] }
    /** `close`: directly under the block before it, with no blank space (an item of a tight list). */
    | { kind: 'paragraph'; runs: Run[]; close: boolean }
    | { kind: 'code'; lines: string[] }
    | { kind: 'rule' }
  );

/** The most lists or quotes inside each other that are drawn; deeper ones are drawn at this depth. */
export const deepest = 8;
const longestAddress = 2_000;

const punctuation = /[!-/:-@[-`{-~]/;
const isSpace = (character: string | undefined) => character === undefined || character === ' ' || character === '\n';
const isMark = (character: string | undefined) => character !== undefined && (punctuation.test(character) || /[\u2010-\u2027\u2030-\u205E\u00A1\u00A7\u00AB\u00B6\u00B7\u00BB\u00BF]/.test(character));

const entities: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', hellip: '\u2026', ndash: '\u2013', mdash: '\u2014', bull: '\u2022', middot: '\u00b7', euro: '\u20ac', pound: '\u00a3', deg: '\u00b0', times: '\u00d7', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', laquo: '\u00ab', raquo: '\u00bb' };

const entity = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-z]{2,6}));/y;
const autolink = /<((?:https?:\/\/|mailto:)[^\s<>]{1,2000})>/y;
const target = /\(\s{0,10}(?:<([^<>\n]{0,2000})>|([^\s()<>]{0,2000}(?:\([^\s()<>]{0,2000}\)[^\s()<>]{0,2000}){0,4}))(?:\s{1,10}(?:"[^"\n]{0,1000}"|'[^'\n]{0,1000}'))?\s{0,10}\)/y;

/** An address a reader may open: http, https or mailto, in plain characters; anything else is no link. */
export function safeAddress(address: string): string | undefined {
  if (address.length === 0 || address.length > longestAddress || !/^(https?:\/\/|mailto:)/i.test(address)) return undefined;
  try {
    return encodeURI(address).replace(/%25([0-9A-Fa-f]{2})/g, '%$1');
  } catch {
    // Half of a pair of code units: no address.
    return undefined;
  }
}

type Token =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  /** `*` or `_`, as many as are left after pairing, and the changes of style that go before and after them. */
  | { kind: 'marks'; mark: string; left: number; opens: ('bold' | 'italic')[]; closes: ('bold' | 'italic')[]; canOpen: boolean; canClose: boolean }
  | { kind: 'open'; picture: boolean; matched: boolean; address?: string }
  | { kind: 'close'; matched: boolean };

/** Reads one block's words into styled runs. `drawable` says whether a character an entity names can be written. */
export function inline(text: string, drawable: (point: number) => boolean): Run[] {
  const tokens: Token[] = [];
  const say = (words: string) => {
    const last = tokens.at(-1);
    if (last?.kind === 'text') last.text += words;
    else tokens.push({ kind: 'text', text: words });
  };
  // For each run of backticks, where the next run of the same length starts: found once, from the end.
  const codeEnd = new Map<number, number>();
  const nextRun = new Map<number, number>();
  for (let at = text.length - 1; at >= 0; at--) {
    if (text[at] !== '`') continue;
    const end = at + 1;
    while (at > 0 && text[at - 1] === '`') at--;
    const next = nextRun.get(end - at);
    if (next !== undefined) codeEnd.set(at, next);
    nextRun.set(end - at, at);
  }

  const brackets: number[] = [];
  // Marks waiting to be closed, by kind. A closed pair drops what was opened inside it.
  const waiting: Record<string, number[]> = { '*': [], _: [] };
  // No link starts inside a link: brackets opened before one that closed as a link are plain.
  let plainBelow = 0;

  for (let at = 0; at < text.length; ) {
    const character = text[at]!;
    if (character === '\\') {
      const next = text[at + 1];
      if (next !== undefined && punctuation.test(next)) {
        say(next);
        at += 2;
      } else {
        say('\\');
        at += 1;
      }
      continue;
    }
    if (character === '`') {
      let end = at + 1;
      while (text[end] === '`') end++;
      const close = codeEnd.get(at);
      if (close === undefined) {
        say(text.slice(at, end));
        at = end;
        continue;
      }
      let words = text.slice(end, close).replaceAll('\n', ' ');
      if (words.length > 2 && words.startsWith(' ') && words.endsWith(' ') && /[^ ]/.test(words)) words = words.slice(1, -1);
      tokens.push({ kind: 'code', text: words });
      at = close + (end - at);
      continue;
    }
    if (character === '&') {
      entity.lastIndex = at;
      const found = entity.exec(text);
      const point = found ? (found[1] ? Number(found[1]) : found[2] ? Number.parseInt(found[2], 16) : entities[found[3]!]?.codePointAt(0)) : undefined;
      if (found && point !== undefined && point <= 0x10ffff && drawable(point)) {
        say(String.fromCodePoint(point));
        at = entity.lastIndex;
      } else {
        say('&');
        at += 1;
      }
      continue;
    }
    if (character === '<') {
      autolink.lastIndex = at;
      const found = autolink.exec(text);
      const address = found ? safeAddress(found[1]!) : undefined;
      if (found && address) {
        tokens.push({ kind: 'open', picture: false, matched: true, address }, { kind: 'text', text: found[1]!.replace(/^mailto:/, '') }, { kind: 'close', matched: true });
        at = autolink.lastIndex;
      } else {
        say('<');
        at += 1;
      }
      continue;
    }
    if (character === '[' || (character === '!' && text[at + 1] === '[')) {
      brackets.push(tokens.length);
      tokens.push({ kind: 'open', picture: character === '!', matched: false });
      at += character === '!' ? 2 : 1;
      continue;
    }
    if (character === ']') {
      const place = brackets.pop();
      const open = place === undefined ? undefined : (tokens[place] as Extract<Token, { kind: 'open' }>);
      target.lastIndex = at + 1;
      const found = open && (open.picture || brackets.length >= plainBelow) ? target.exec(text) : null;
      if (open && found) {
        open.matched = true;
        const address = safeAddress(found[1] ?? found[2] ?? '');
        if (!open.picture) {
          if (address) open.address = address;
          plainBelow = brackets.length;
        }
        tokens.push({ kind: 'close', matched: true });
        at = target.lastIndex;
      } else {
        tokens.push({ kind: 'close', matched: false });
        at += 1;
      }
      plainBelow = Math.min(plainBelow, brackets.length);
      continue;
    }
    if (character === '*' || character === '_') {
      let end = at + 1;
      while (text[end] === character) end++;
      const [before, after] = [at > 0 ? text[at - 1] : undefined, text[end]];
      const leftOpen = !isSpace(after) && (!isMark(after) || isSpace(before) || isMark(before));
      const rightClose = !isSpace(before) && (!isMark(before) || isSpace(after) || isMark(after));
      const token: Token = {
        kind: 'marks',
        mark: character,
        left: end - at,
        opens: [],
        closes: [],
        canOpen: leftOpen && (character === '*' || !rightClose || isMark(before)),
        canClose: rightClose && (character === '*' || !leftOpen || isMark(after)),
      };
      const place = tokens.length;
      tokens.push(token);
      const stack = waiting[character]!;
      while (token.canClose && token.left > 0 && stack.length > 0) {
        const opener = tokens[stack.at(-1)!] as Extract<Token, { kind: 'marks' }>;
        const many = opener.left >= 2 && token.left >= 2 ? 2 : 1;
        const style = many === 2 ? 'bold' : 'italic';
        opener.left -= many;
        token.left -= many;
        opener.opens.push(style);
        token.closes.push(style);
        if (opener.left === 0) stack.pop();
      }
      if (token.canOpen && token.left > 0) stack.push(place);
      at = end;
      continue;
    }
    // Everything up to the next character that could be a mark.
    let end = at + 1;
    while (end < text.length && !'\\`&<[]!*_'.includes(text[end]!)) end++;
    say(text.slice(at, end));
    at = end;
  }

  const runs: Run[] = [];
  let [bold, italic] = [0, 0];
  let link: string | undefined;
  // Each open bracket's address before it, given back when it closes.
  const links: (string | undefined)[] = [];
  const write = (words: string, code = false) => {
    if (words === '') return;
    const run: Run = { text: words, bold: bold > 0, italic: italic > 0, code, ...(link ? { link } : {}) };
    const last = runs.at(-1);
    if (last && last.bold === run.bold && last.italic === run.italic && last.code === code && last.link === link) last.text += words;
    else runs.push(run);
  };
  for (const token of tokens) {
    if (token.kind === 'text') write(token.text);
    else if (token.kind === 'code') write(token.text, true);
    else if (token.kind === 'open') {
      if (!token.matched) write(token.picture ? '![' : '[');
      else {
        links.push(link);
        link = token.address ?? link;
      }
    } else if (token.kind === 'close') {
      if (!token.matched) write(']');
      else link = links.pop();
    } else {
      for (const style of token.closes) {
        if (style === 'bold') bold -= 1;
        else italic -= 1;
      }
      write(token.mark.repeat(token.left));
      for (const style of token.opens) {
        if (style === 'bold') bold += 1;
        else italic += 1;
      }
    }
  }
  return runs;
}

/** A line's leading spaces, and the rest. Tabs were made spaces before. */
function indentOf(line: string): number {
  let at = 0;
  while (line[at] === ' ') at++;
  return at;
}

/** A line inside a quote with up to `depth` quote marks taken off. */
function unquoted(line: string, depth: number): string {
  for (let level = 0; level < depth; level++) {
    const lead = indentOf(line);
    if (lead > 3 || line[lead] !== '>') break;
    line = line.slice(lead + 1);
    if (line.startsWith(' ')) line = line.slice(1);
  }
  return line;
}

const rule = /^(?:[-*_] *){3,}$/;
const isRule = (line: string) => rule.test(line) && new Set(line.replaceAll(' ', '')).size === 1;
const itemStart = /^([-*+]|\d{1,9}[.)])( +|$)/;
const headingStart = /^(#{1,6})(?: +|$)/;
const fenceStart = /^(`{3,}|~{3,})/;
/** The line under a table's first row: only bars, dashes, colons and spaces, with a bar and a dash. */
const isTableRule = (line: string) => /^[|:\- ]+$/.test(line) && line.includes('|') && line.includes('-');

type Level = { indent: number; content: number; bullet: boolean; count: number };

/** Reads Markdown into blocks. `text` has line ends of one kind and no tabs. */
export function* blocks(text: string, drawable: (point: number) => boolean): Generator<Block> {
  const lines = text.split('\n');
  const levels: Level[] = [];
  let quote = 0;
  let mark: string | undefined;
  /** The open paragraph's lines, and whether it goes directly under the block before it. */
  let open: string[] = [];
  let openClose = false;
  let blank = true;
  let lastWasItem = false;

  const place = (): Place => {
    const given: Place = { list: Math.min(levels.length, deepest), quote: Math.min(quote, deepest), ...(mark === undefined ? {} : { mark }) };
    mark = undefined;
    return given;
  };
  const paragraphText = () =>
    open
      .map((line, index) => {
        if (index === open.length - 1) return line.trimEnd();
        if (line.endsWith('  ')) return `${line.trimEnd()}\n`;
        // An odd number of backslashes at the end is a line break; a doubled one is a backslash.
        let slashes = 0;
        while (line[line.length - 1 - slashes] === '\\') slashes++;
        return slashes % 2 === 1 ? `${line.slice(0, -1)}\n` : `${line.trimEnd()} `;
      })
      .join('');
  const closed = function* (rank?: number): Generator<Block> {
    if (open.length === 0) {
      // An item with no words still shows its mark.
      if (mark !== undefined) yield { kind: 'paragraph', runs: [], close: openClose, ...place() };
      return;
    }
    const runs = inline(paragraphText(), drawable);
    open = [];
    yield rank === undefined ? { kind: 'paragraph', runs, close: openClose, ...place() } : { kind: 'heading', rank, runs, ...place() };
  };

  for (let at = 0; at < lines.length; at++) {
    let line = lines[at]!;
    // Quote marks, at most one a level, each with one space after it.
    let depth = 0;
    for (;;) {
      const lead = indentOf(line);
      if (lead > 3 || line[lead] !== '>' || depth >= 64) break;
      line = line.slice(lead + 1);
      if (line.startsWith(' ')) line = line.slice(1);
      depth++;
    }
    let lead = indentOf(line);
    let words = line.slice(lead);
    if (words === '') {
      yield* closed();
      if (depth !== quote) {
        levels.length = 0;
        quote = depth;
      }
      blank = true;
      continue;
    }
    const starts = isRule(words) || headingStart.test(words) || fenceStart.test(words) || itemStart.test(words);
    if (depth !== quote) {
      // A paragraph goes on with no quote mark; anything else starts afresh.
      if (!(open.length > 0 && depth < quote && !starts)) {
        yield* closed();
        levels.length = 0;
        quote = depth;
        blank = true;
      }
    }
    // Setext: a line of = or - under a paragraph makes it a heading.
    const base = levels.at(-1)?.content ?? 0;
    if (open.length > 0 && lead >= base && lead <= base + 3 && (/^=+ *$/.test(words) || /^-+ *$/.test(words))) {
      yield* closed(words[0] === '=' ? 1 : 2);
      blank = false;
      lastWasItem = false;
      continue;
    }
    if (open.length > 0 && (!starts || lead - base >= 4)) {
      // The paragraph goes on, unless a table starts here.
      if (open.length === 1 && isTableRule(words) && open[0]!.includes('|')) {
        const table = [open[0]!, words];
        open = [];
        while (at + 1 < lines.length && lines[at + 1]!.includes('|')) table.push(unquoted(lines[++at]!, quote).trim());
        yield { kind: 'code', lines: table, ...place() };
        blank = false;
        lastWasItem = false;
        continue;
      }
      open.push(words);
      continue;
    }
    // A new block: it leaves every list it is not indented into.
    yield* closed();
    let left: Level | undefined;
    while (levels.length > 0 && lead < levels.at(-1)!.content) left = levels.pop();
    const inside = levels.at(-1)?.content ?? 0;
    if (lead - inside >= 4 && !(left && itemStart.test(words) && lead >= left.indent)) {
      // Indented code: every line at least as far in, blank ones between them included.
      const from = inside + 4;
      const code = [line.slice(from)];
      let empty = 0;
      while (at + 1 < lines.length) {
        const next = lines[at + 1]!;
        if (quote > 0) break;
        if (next.trim() === '') empty++;
        else if (indentOf(next) >= from) {
          for (; empty > 0; empty--) code.push('');
          code.push(next.slice(from));
        } else break;
        at++;
      }
      yield { kind: 'code', lines: code, ...place() };
      blank = empty > 0;
      lastWasItem = false;
      continue;
    }
    // List marks, more than one on a line ("- 1. words"), at most `deepest`: the rest are words.
    let marks = 0;
    let item = isRule(words) ? null : itemStart.exec(words);
    let first = true;
    while (item) {
      const bullet = item[1]!.length === 1;
      const count = bullet ? 0 : Number(item[1]!.slice(0, -1));
      const sibling = first && left && left.bullet === bullet ? left : undefined;
      const space = item[2]!.length > 4 || item[2]!.length === 0 ? 1 : item[2]!.length;
      // An item with nothing before its words shows its mark on a line of its own.
      if (mark !== undefined) yield { kind: 'paragraph', runs: [], close: openClose, ...place() };
      openClose = lastWasItem && !blank;
      const level: Level = { indent: lead, content: lead + item[1]!.length + space, bullet, count: sibling ? sibling.count + 1 : count };
      if (levels.length < 64) levels.push(level);
      else levels[levels.length - 1] = level;
      mark = bullet ? '\u2022' : `${level.count}${item[1]!.at(-1)}`;
      lastWasItem = true;
      blank = false;
      first = false;
      lead += item[1]!.length + space;
      words = words.slice(item[1]!.length + space);
      const more = indentOf(words);
      lead += more;
      words = words.slice(more);
      item = words === '' || ++marks >= deepest || isRule(words) ? null : itemStart.exec(words);
    }
    if (first) {
      openClose = false;
      lastWasItem = false;
    }
    if (words === '') continue;
    if (isRule(words)) {
      yield { kind: 'rule', ...place() };
      blank = false;
      continue;
    }
    const heading = headingStart.exec(words);
    if (heading) {
      // Closing marks: spaces, then only # to the end.
      let title = words.slice(heading[0].length).trimEnd();
      let end = title.length;
      while (title[end - 1] === '#') end--;
      if (end === 0 || title[end - 1] === ' ') title = title.slice(0, end).trimEnd();
      yield { kind: 'heading', rank: heading[1]!.length, runs: inline(title, drawable), ...place() };
      blank = false;
      continue;
    }
    const fence = fenceStart.exec(words);
    if (fence && !(fence[1]![0] === '`' && words.slice(fence[1]!.length).includes('`'))) {
      const code: string[] = [];
      const [character, length] = [fence[1]![0]!, fence[1]!.length];
      while (at + 1 < lines.length) {
        const next = unquoted(lines[++at]!, quote);
        const spaces = indentOf(next);
        const rest = next.slice(spaces).trimEnd();
        if (rest.length >= length && rest[0] === character && new Set(rest).size === 1) break;
        code.push(next.slice(Math.min(spaces, lead)));
      }
      yield { kind: 'code', lines: code, ...place() };
      blank = false;
      continue;
    }
    open = [words];
  }
  yield* closed();
}
