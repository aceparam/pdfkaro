// Compare two PDFs: two files in, one text report out, which the page shows too (add-text-tools, design decision 3).
// Each file's text is read as PDF to text reads it (page-text.ts), line by line, one file after the other; the two
// lists of lines are compared as wholes, not page by page, so a page put in or taken out is reported once and what
// follows it still matches (line-diff.ts). Each line is compared with its spaces made single; a run of lines that
// holds the same letters broken into lines differently is not reported.
//
// Only text is compared: pictures, layout, fonts and drawings are not, and the page says so. The report names pages
// and holds words from both files, never a file's name, which this engine is not given.

import { diffLines, type DiffLimits } from '../line-diff';
import { inspectPdf } from '../inspect';
import { passwordAt, readText, TextFile, type TextLimits } from '../page-text';
import type { Engine, EngineModule, EngineTools, Inspector } from '../types';
import { number } from '../../widget/format';
import { ReportWriter } from '../../widget/report';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'pdfjs'] };

type Options = { passwords?: unknown };

/** The most bytes of text, and the most lines, read from one file: about 5,000 dense pages. */
export const maxCompareBytes = 32 * 1024 * 1024;
export const maxCompareLines = 400_000;

/** One file's text as lines: each one's words and page, how many pages, and the first page that may miss text. */
type Lines = { words: string[]; pages: number[]; pageCount: number; missingFrom: number | undefined };

async function readLines(
  file: Uint8Array,
  password: string | undefined,
  limits: Partial<TextLimits>,
  mostLines: number,
  onPage: (page: number, pages: number) => void,
  tools: EngineTools,
): Promise<Lines> {
  const places: number[] = [];
  const pages: number[] = [];
  let [page, pageCount, missingFrom] = [0, 0, undefined as number | undefined];
  const text = new TextFile(
    { maxBytes: maxCompareBytes, ...limits },
    {
      line(from, to) {
        if (pages.length >= mostLines) throw new OutputTooLarge();
        places.push(from, to);
        pages.push(page);
      },
    },
  );
  await readText(
    file,
    password,
    {
      startPage(at) {
        page = at;
        text.startPage(at);
      },
      add: (pieces) => text.add(pieces),
      endPage(refused) {
        if (refused) missingFrom ??= page;
        text.endPage(false);
      },
    },
    (done, total) => {
      pageCount = total;
      onPage(done, total);
    },
    tools,
  );
  const bytes = text.finish();
  const decoder = new TextDecoder();
  const words: string[] = [];
  const kept: number[] = [];
  for (let line = 0; line < pages.length; line++) {
    const each = decoder.decode(bytes.subarray(places[line * 2]!, places[line * 2 + 1]!)).replace(/\s+/g, ' ').trim();
    if (each === '') continue;
    words.push(each);
    kept.push(pages[line]!);
  }
  return { words, pages: kept, pageCount, missingFrom };
}

/**
 * The lines of a run that the change touches. The two sides' letters are lined up with no spaces: a side's lines that
 * lie wholly inside what both start or end with are only broken differently, and are left out. Undefined when the
 * sides hold the same letters.
 */
export function touched(first: readonly string[], second: readonly string[]): { first: [number, number]; second: [number, number] } | undefined {
  const [a, b] = [first.join('').replaceAll(' ', ''), second.join('').replaceAll(' ', '')];
  if (a === b) return undefined;
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let end = 0;
  while (end < most - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
  const range = (lines: readonly string[], length: number): [number, number] => {
    let [from, to, at] = [lines.length, 0, 0];
    lines.forEach((line, index) => {
      const next = at + line.replaceAll(' ', '').length;
      if (next > start && at < length - end) {
        from = Math.min(from, index);
        to = index + 1;
      }
      at = next;
    });
    return from < to ? [from, to] : [0, 0];
  };
  return { first: range(first, a.length), second: range(second, b.length) };
}

export type CompareLimits = { text?: Partial<TextLimits>; lines?: number; diff?: Partial<DiffLimits> };

/** The engine, with the limits given; tests pass small ones. */
export function makeRun(limits: CompareLimits = {}): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const [first, second] = files;
    if (!first || !second || files.length !== 2) throw new Error('Compare two PDFs takes two files.');
    const mostLines = limits.lines ?? maxCompareLines;
    // The first file's pages fill the first fifth of the bar, the second file's most of the rest.
    const a = await readLines(first, passwordAt(options, 0), limits.text ?? {}, mostLines, (done, total) => onProgress({ stage: 'reading', unit: 'page', done, total }), tools);
    const b = await readLines(second, passwordAt(options, 1), limits.text ?? {}, mostLines, (done, total) => onProgress({ stage: 'working', unit: 'page', done, total, writesAfter: true }), tools);
    onProgress({ stage: 'writing', percent: 80 });

    // Each different line gets a number, so lines are compared as numbers.
    const kinds = new Map<string, number>();
    const numbered = (lines: readonly string[]) =>
      Uint32Array.from(lines, (line) => {
        const known = kinds.get(line);
        if (known !== undefined) return known;
        kinds.set(line, kinds.size);
        return kinds.size - 1;
      });
    const [aKinds, bKinds] = [numbered(a.words), numbered(b.words)];
    const { hunks, rough } = diffLines(aKinds, bKinds, kinds.size, limits.diff);
    onProgress({ stage: 'writing', percent: 90 });

    let [onlyFirst, onlySecond] = [0, 0];
    const shown: { first: [number, number]; second: [number, number]; place: [number, number] }[] = [];
    for (const hunk of hunks) {
      const lines = touched(a.words.slice(hunk.aFrom, hunk.aTo), b.words.slice(hunk.bFrom, hunk.bTo));
      if (!lines) continue;
      const one: [number, number] = [hunk.aFrom + lines.first[0], hunk.aFrom + lines.first[1]];
      const other: [number, number] = [hunk.bFrom + lines.second[0], hunk.bFrom + lines.second[1]];
      onlyFirst += one[1] - one[0];
      onlySecond += other[1] - other[0];
      // The page of each side: its first line shown, or where the other side's lines would go.
      const pageAt = (pages: readonly number[], at: number) => pages[Math.min(at, pages.length - 1)] ?? 1;
      shown.push({ first: one, second: other, place: [pageAt(a.pages, one[0]), pageAt(b.pages, other[0])] });
    }

    const report = new ReportWriter();
    report.entry('Pages in the first file', number(a.pageCount)).entry('Pages in the second file', number(b.pageCount));
    if (a.words.length > 0 || b.words.length > 0) report.entry('Lines only in the first file', number(onlyFirst)).entry('Lines only in the second file', number(onlySecond));
    report.gap();
    if (a.words.length === 0 && b.words.length === 0) report.sentence('No text was found in either file, so there was nothing to compare.');
    else if (a.words.length === 0) report.sentence('No text was found in the first file.');
    else if (b.words.length === 0) report.sentence('No text was found in the second file.');
    else if (shown.length === 0) report.sentence('The text of the two files is the same.');
    if (a.missingFrom !== undefined) report.sentence(`From page ${a.missingFrom} of the first file on, some text may be missing, because its letters could not be read.`);
    if (b.missingFrom !== undefined) report.sentence(`From page ${b.missingFrom} of the second file on, some text may be missing, because its letters could not be read.`);
    if (rough) report.sentence('Some parts of the two files are so different that they are listed whole, with lines both files have among them.');
    let place: [number, number] | undefined;
    for (const each of shown) {
      if (!place || place[0] !== each.place[0] || place[1] !== each.place[1]) report.heading(`Page ${each.place[0]} of the first file, page ${each.place[1]} of the second file`);
      place = each.place;
      for (let line = each.first[0]; line < each.first[1]; line++) report.entry('Removed', a.words[line]!);
      for (let line = each.second[0]; line < each.second[1]; line++) report.entry('Added', b.words[line]!);
    }
    const output = report.finish();
    onProgress({ stage: 'writing', percent: 100 });
    return [output];
  };
}

export const run: Engine<Options> = makeRun();

export const inspect: Inspector = inspectPdf;
