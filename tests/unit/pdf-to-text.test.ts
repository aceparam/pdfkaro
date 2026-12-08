// PDF to text's engine (add-pdf-to-text). Group 1: the plain steps, without PDF.js (task 3.1). Group 2: the engine
// through the real PDF.js and the fixed helper data on every fixture and on crafted files (task 3.2). Hostile files
// are in pdf-to-text-hostile.test.ts (task 3.3).

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createQpdf } from '../../src/engines/qpdf';
import type { TextPiece } from '../../src/engines/thumbnail';
import type { EngineTools } from '../../src/engines/types';
import { leastBytes, plainArabic, TextFile, type TextLimits } from '../../src/engines/tools/pdf-to-text';
import { markUnnamed } from '../../src/widget/marks';
import { chunkWork, maxTextBytes, OutputTooLarge, pieceWork } from '../../src/widget/text-limits';
import { PDFName, PDFString } from '@cantoo/pdf-lib';
import { inspect, run } from '../../src/engines/tools/pdf-to-text';
import { splitWalked } from '../../src/workers/worker-core';
import { fixture, tools } from './thumbnail-helpers';
import { checkFile, chinese, convert, craft, decode, lines } from './text-helpers';

const require = createRequire(import.meta.url);
const qpdfTools: EngineTools = {
  ...tools,
  qpdf: () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm')),
};

const piece = (str: string, eol = false, x = 0): TextPiece => ({ str, eol, x });

/** Writes pages of pieces through a TextFile, `refused` naming pages read after a refusal, and gives the file and the TextFile. */
function write(pages: TextPiece[][], options: { refused?: number[]; limits?: Partial<TextLimits> } = {}) {
  const out = new TextFile(options.limits);
  pages.forEach((pieces, index) => {
    out.startPage(index + 1);
    out.add(pieces);
    out.endPage(options.refused?.includes(index + 1) ?? false);
  });
  return { out, bytes: out.hasText ? out.finish() : null };
}

const text = (pages: TextPiece[][], options?: Parameters<typeof write>[1]) => {
  const { bytes } = write(pages, options);
  return bytes ? decode(bytes) : null;
};

describe('lines (decision 5)', () => {
  it('joins pieces with nothing between them and ends a line after a piece with eol', () => {
    expect(text([[piece('Hello'), piece(' '), piece('world', true), piece('Next')]])).toBe('--- Page 1 ---\nHello world\nNext\n');
  });

  it('splits CR LF, CR and LF inside a piece into lines, so the file holds no CR', () => {
    expect(text([[piece('one\r\ntwo\rthree\nfour')]])).toBe('--- Page 1 ---\none\ntwo\nthree\nfour\n');
  });

  it('keeps a left-to-right line in the order PDF.js gives, whatever its places', () => {
    expect(text([[piece('first ', false, 300), piece('second', true, 10)]])).toBe('--- Page 1 ---\nfirst second\n');
  });
});

describe('right-to-left lines (decision 5)', () => {
  const salaam = '\u0633\u0644\u0627\u0645'; // four Arabic letters
  const kitab = '\u0643\u062a\u0627\u0628';

  it('puts a line mostly of Arabic in order from the rightmost piece to the leftmost', () => {
    expect(text([[piece(kitab, false, 100), piece(' ', false, 140), piece(salaam, true, 150)]])).toBe(`--- Page 1 ---\n${salaam} ${kitab}\n`);
  });

  it('puts Arabic with digits and a Latin word in order when Arabic letters are more', () => {
    const line = [piece('\u0665', false, 10), piece(' ', false, 20), piece('PDF', false, 30), piece(' ', false, 60), piece(`${salaam} ${kitab}`, true, 70)];
    expect(text([line])).toBe(`--- Page 1 ---\n${salaam} ${kitab} PDF \u0665\n`);
  });

  it('keeps a line mixing both directions in equal measure, and a mostly English line, in PDF.js order', () => {
    expect(text([[piece('abcd', false, 10), piece(salaam, true, 100)]])).toBe(`--- Page 1 ---\nabcd${salaam}\n`);
    expect(text([[piece('Arabic: ', false, 10), piece(salaam, true, 100)]])).toBe(`--- Page 1 ---\nArabic: ${salaam}\n`);
  });

  it('keeps pieces at the same place in their order', () => {
    expect(text([[piece(kitab, false, 50), piece(salaam, false, 50), piece('\u0628', true, 10)]])).toBe(`--- Page 1 ---\n${kitab}${salaam}\u0628\n`);
  });

  it('reads Hebrew as right to left too', () => {
    expect(text([[piece('\u05e9\u05dc\u05d5\u05dd', false, 10), piece(' ', false, 40), piece('\u05e2\u05d5\u05dc\u05dd', true, 50)]])).toBe(
      '--- Page 1 ---\n\u05e2\u05d5\u05dc\u05dd \u05e9\u05dc\u05d5\u05dd\n',
    );
  });
});

describe('Arabic presentation forms (decision 5)', () => {
  it('become plain letters, lam-alef as two, and no presentation form is left', () => {
    expect(plainArabic('\ufefb')).toBe('\u0644\u0627');
    expect(plainArabic('\ufe8e\ufedf')).toBe('\u0627\u0644');
    const file = text([[piece('\ufecb\ufeae\ufe91\ufef2', true, 10)]])!;
    expect(file).not.toMatch(/[\ufb50-\ufdff\ufe70-\ufeff]/);
  });

  it('leave Chinese full-width punctuation and other text as it is', () => {
    expect(plainArabic('\u6807\u70b9\uff1a\uff0c\u3002\u3001\uff1b\uff1f')).toBe('\u6807\u70b9\uff1a\uff0c\u3002\u3001\uff1b\uff1f');
    expect(plainArabic('Hello')).toBe('Hello');
  });

  it('are counted at the bytes they grow into, before any copy: U+FDFA is 33 bytes, U+FDF2 8', () => {
    expect(leastBytes('\ufdfa')).toBe(33);
    expect(leastBytes('\ufdf2')).toBe(8);
    expect(leastBytes('abc')).toBe(3);
    // No form in either range grows past U+FDFA's 18 letters.
    let most = 0;
    for (let unit = 0xfb50; unit <= 0xfeff; unit++) most = Math.max(most, String.fromCharCode(unit).normalize('NFKC').length);
    expect(most).toBe(18);
  });
});

describe('marking letters the tool cannot name (decision 5)', () => {
  it('writes U+0000, other C0 controls, DEL, C1, U+FFFE, U+FFFF and lone surrogates as U+FFFD, keeping tab', () => {
    expect(markUnnamed('a\u0000b')).toBe('a\ufffdb');
    expect(markUnnamed('\u0001\u001b[31m\u007f\u0080\u0085\u009f')).toBe('\ufffd\ufffd[31m\ufffd\ufffd\ufffd\ufffd');
    expect(markUnnamed('\ufffe\uffff')).toBe('\ufffd\ufffd');
    expect(markUnnamed('x\ud800y\udc00z')).toBe('x\ufffdy\ufffdz');
    expect(markUnnamed('\ud83d\ude00')).toBe('\ud83d\ude00');
    expect(markUnnamed('a\tb')).toBe('a\tb');
    expect(text([[piece('\u0000\u0939\u0928\u094d', true)]])).toBe('--- Page 1 ---\n\ufffd\u0939\u0928\u094d\n');
  });

  it('writes the direction controls and the line and paragraph separators as U+FFFD (stage 2)', () => {
    const controls = ['202a', '202b', '202c', '202d', '202e', '2066', '2067', '2068', '2069', '2028', '2029'];
    for (const code of controls) expect(markUnnamed(`a${String.fromCharCode(parseInt(code, 16))}b`), code).toBe('a\ufffdb');
    // Their neighbours are left as they are: a zero-width joiner and a left-to-right mark.
    expect(markUnnamed('\u200d\u200e')).toBe('\u200d\u200e');
    expect(text([[piece('evil\u202etxt.exe', true)]])).toBe('--- Page 1 ---\nevil\ufffdtxt.exe\n');
  });

  it('leaves no control character in the file but LF and tab', () => {
    const all = Array.from({ length: 0xa0 }, (_, unit) => String.fromCharCode(unit)).join('');
    // The tab inside `all` is followed by LF, so it ends a line and is dropped there; a tab between letters is kept.
    const bytes = write([[piece(`x${all}\ud800`, true), piece('a\tb', true)]]).bytes!;
    expect(checkFile(bytes, 1)).toEqual([]);
    expect(decode(bytes)).toContain('a\tb\n');
  });
});

describe('tidying and page lines (decision 6)', () => {
  it('drops spaces and tabs at line ends, keeps empty lines to one, and none at a page start or end', () => {
    const pieces = [piece('', true), piece('  ', true), piece('one  \t', true), piece('', true), piece(' ', true), piece('', true), piece('two', true), piece('', true), piece('', true)];
    expect(text([pieces])).toBe('--- Page 1 ---\none\n\ntwo\n');
  });

  it('writes a page line for every page, an empty line before each but the first, and keeps an empty page', () => {
    expect(text([[piece('a', true)], [], [piece('c')]])).toBe('--- Page 1 ---\na\n\n--- Page 2 ---\n\n--- Page 3 ---\nc\n');
  });

  it('writes UTF-8 with no byte order mark and no CR, ending in one LF', () => {
    const bytes = write([[piece('\u4e2d\u6587', true)], [piece('caf\u00e9\r\n')]]).bytes!;
    expect([...bytes.slice(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(checkFile(bytes, 2)).toEqual([]);
    expect(decode(bytes)).toBe('--- Page 1 ---\n\u4e2d\u6587\n\n--- Page 2 ---\ncaf\u00e9\n');
  });

  it('adds the "may be missing" line after a page read after a refusal, with an empty line before it when the page has text', () => {
    expect(text([[piece('English', true)], [piece('more')], []], { refused: [2, 3] })).toBe(
      '--- Page 1 ---\nEnglish\n\n--- Page 2 ---\nmore\n\n--- Some text on page 2 may be missing ---\n\n--- Page 3 ---\n--- Some text on page 3 may be missing ---\n',
    );
  });
});

describe('no text found (decision 7)', () => {
  it('is no text with white space only, with only page lines, or with only "may be missing" lines', () => {
    expect(write([[piece('   ', true), piece('\t')], []]).out.hasText).toBe(false);
    expect(write([[], [], []], { refused: [1, 2, 3] }).out.hasText).toBe(false);
  });

  it('is text with a single letter, and with letters the tool could not name (U+FFFD)', () => {
    expect(write([[], [piece('x')]]).out.hasText).toBe(true);
    expect(write([[piece('\u0000\u0000')]]).out.hasText).toBe(true);
  });
});

describe('the budget and the work count (decision 8)', () => {
  it('stops before a line ends once the bytes held pass the budget, naming the limit', () => {
    const out = new TextFile({ maxBytes: 4096 });
    out.startPage(1);
    let error: unknown;
    try {
      for (let index = 0; index < 1000; index++) out.add([piece('0123456789')]);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(OutputTooLarge);
    expect((error as OutputTooLarge).limit).toBe(4096);
    expect(out.counted).toBeLessThanOrEqual(4096);
  });

  it('stops after many lines too, and the counted capacity never passes the budget', () => {
    const out = new TextFile({ maxBytes: 64 * 1024 });
    let pages = 0;
    expect(() => {
      for (;;) {
        out.startPage(++pages);
        for (let line = 0; line < 50; line++) out.add([piece(`Line ${line} of page ${pages}`, true)]);
        out.endPage(false);
        expect(out.counted).toBeLessThanOrEqual(64 * 1024);
      }
    }).toThrow(OutputTooLarge);
    expect(out.counted).toBeLessThanOrEqual(64 * 1024);
    expect(pages).toBeGreaterThan(10);
  });

  it('counts a line of U+FDF2 pieces at its real UTF-8 bytes, 8 a unit, and stops at a small budget', () => {
    const fits = new TextFile({ maxBytes: 8192 });
    fits.startPage(1);
    fits.add(Array.from({ length: 100 }, () => piece('\ufdf2')));
    fits.endPage(false);
    const file = decode(fits.finish());
    // 100 × 8 bytes of letters, the page line and the line end.
    expect(new TextEncoder().encode(file).length).toBe(15 + 800 + 1);
    const out = new TextFile({ maxBytes: 8192 });
    out.startPage(1);
    expect(() => out.add(Array.from({ length: 1100 }, () => piece('\ufdf2')))).toThrow(OutputTooLarge);
    expect(out.counted).toBeLessThanOrEqual(8192);
    // A single piece that would grow past what is left is refused before it is made plain.
    const one = new TextFile({ maxBytes: 8192 });
    one.startPage(1);
    expect(() => one.add([piece('\ufdfa'.repeat(300))])).toThrow(OutputTooLarge);
  });

  it('charges a fixed work cost for every chunk PDF.js hands over, however few its pieces (stage 2)', () => {
    const out = new TextFile();
    out.startPage(1);
    const start = out.work;
    out.add([piece('x')]);
    expect(out.work - start).toBe(1 + pieceWork + chunkWork);
    out.add([]);
    expect(out.work - start).toBe(1 + pieceWork + 2 * chunkWork);
    // A chunk is refused before any copy once it would pass the work limit.
    const small = new TextFile({ maxWork: 1000 });
    small.startPage(1);
    expect(() => {
      for (let index = 0; index < 10; index++) small.add([piece('x')]);
    }).toThrow(OutputTooLarge);
  });

  it('writes 5 million one-letter lines into one buffer and counts them, with no array per line', () => {
    const out = new TextFile();
    out.startPage(1);
    const chunk = Array.from({ length: 100 }, () => piece('x', true));
    for (let index = 0; index < 50_000; index++) out.add(chunk);
    out.endPage(false);
    expect(out.work).toBe(15 + 64 + 5_000_000 * (1 + pieceWork) + 50_000 * chunkWork);
    const bytes = out.finish();
    expect(bytes.byteLength).toBe(15 + 5_000_000 * 2);
    // The final buffer is exactly the file's size.
    expect(bytes.buffer.byteLength).toBe(bytes.byteLength);
  }, 60_000);

  it('stops recording a line past 65,536 pieces, leaving a right-to-left line in PDF.js order', () => {
    const many = Array.from({ length: 65_537 }, (_, index) => piece('\u0628', false, index));
    const kept = text([[...many.slice(0, 65_536), { ...many[65_536]!, eol: true }]])!;
    // Under the cap the line is put in order (rightmost first); here all are the same letter, so check with marks.
    const marked = Array.from({ length: 65_537 }, (_, index) => piece(index === 0 ? '\u0627' : '\u0628', false, index));
    marked[65_536] = { ...marked[65_536]!, eol: true };
    const past = text([marked])!;
    expect(past.split('\n')[1]!.startsWith('\u0627')).toBe(true);
    const under = Array.from({ length: 1000 }, (_, index) => piece(index === 0 ? '\u0627' : '\u0628', false, index));
    under[999] = { ...under[999]!, eol: true };
    expect(text([under])!.split('\n')[1]!.endsWith('\u0627')).toBe(true);
    expect(kept.length).toBeGreaterThan(65_536);
  });

  it('stops recording a line past 1 MiB of its bytes, leaving it in PDF.js order', () => {
    const big = '\u0628'.repeat(300_000);
    const line = [piece('\u0627', false, 0), piece(big, false, 1), piece(big, false, 2), piece(big, true, 3)];
    expect(text([line])!.split('\n')[1]!.startsWith('\u0627')).toBe(true);
    const small = [piece('\u0627', false, 0), piece('\u0628'.repeat(1000), true, 1)];
    expect(text([small])!.split('\n')[1]!.endsWith('\u0627')).toBe(true);
  });

  it('stops a stream of spaces and of empty lines by the work count, which the output budget never would', () => {
    const limits = { maxWork: 1_000_000 };
    for (const make of [() => piece(' '), () => piece('', true), () => piece('   \t', true)]) {
      const out = new TextFile(limits);
      out.startPage(1);
      let error: unknown;
      try {
        for (let index = 0; index < 1_000_000; index++) out.add([make()]);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(OutputTooLarge);
      // The work stop names no limit.
      expect((error as OutputTooLarge).limit).toBeUndefined();
      expect(out.work).toBeLessThanOrEqual(1_000_000);
      // What is held stays small: the buffer, and at most the open line's records, 65,536 × 12 bytes.
      expect(out.counted).toBeLessThanOrEqual(64 * 1024 + 65_536 * 12);
    }
  });

  it('never counts more than the budget it is given, by default 256 MiB', () => {
    const out = new TextFile();
    expect(out.counted).toBeLessThanOrEqual(maxTextBytes);
    expect(out.counted).toBeLessThan(80 * 1024);
  });
});

const fixtures = readdirSync(join(__dirname, '../fixtures'))
  .filter((name) => name.endsWith('.pdf'))
  .sort();

/** What PDF to text does with each file of the shared test set, as recorded in tests/fixtures/README.md. */
const expected: Record<string, { outcome: 'text' | 'none' | 'fails'; pages?: number; password?: string }> = {
  'chinese-unembedded.pdf': { outcome: 'none' },
  'compress-bomb-attachment.pdf': { outcome: 'text', pages: 1 },
  'compress-flate-bomb.pdf': { outcome: 'none' },
  'compress-jpeg-mismatch.pdf': { outcome: 'none' },
  // Its listing passes the cap: the reading turns it away, and the job's own walk of the page tree stops it (fix-page-tree-counts).
  'compress-json-bomb.pdf': { outcome: 'fails' },
  'compress-kinds.pdf': { outcome: 'none' },
  'compress-lossless.pdf': { outcome: 'none' },
  'compress-packed.pdf': { outcome: 'text', pages: 3 },
  'compress-password.pdf': { outcome: 'none', password: 'open-sesame' },
  'compress-scans.pdf': { outcome: 'none' },
  'compress-small-jpg.pdf': { outcome: 'text', pages: 1 },
  'compress-text.pdf': { outcome: 'text', pages: 3 },
  // PDF.js alone repairs it; the page never runs it, as qpdf cannot read it (inspect below), and the job's own walk of the
  // page tree stops it before PDF.js opens it (fix-page-tree-counts).
  'damaged-xref.pdf': { outcome: 'fails' },
  'damaged-cut.pdf': { outcome: 'fails' },
  'extract-kinds.pdf': { outcome: 'none' },
  'fill-kinds.pdf': { outcome: 'text', pages: 2 },
  'fill-xfa.pdf': { outcome: 'none' },
  'flatten-cannot-draw.pdf': { outcome: 'none' },
  'flatten-kinds.pdf': { outcome: 'text', pages: 2 },
  'form.pdf': { outcome: 'text', pages: 1 },
  'grey-only.pdf': { outcome: 'text', pages: 2 },
  'images.pdf': { outcome: 'text', pages: 1 },
  'mixed.pdf': { outcome: 'text', pages: 4 },
  'multilingual.pdf': { outcome: 'text', pages: 5 },
  'not-a-pdf.pdf': { outcome: 'fails' },
  'page-tree-lies.pdf': { outcome: 'fails' },
  'pages-500.pdf': { outcome: 'text', pages: 500 },
  'password.pdf': { outcome: 'text', pages: 3, password: 'open-sesame' },
  'restricted.pdf': { outcome: 'text', pages: 3 },
  'rich.pdf': { outcome: 'text', pages: 2 },
  'scanned.pdf': { outcome: 'none' },
  'tagged.pdf': { outcome: 'text', pages: 2 },
  'text.pdf': { outcome: 'text', pages: 3 },
  'warning.pdf': { outcome: 'text', pages: 3 },
};

/** text.pdf's text as this tool writes it: each page's heading and its 30 lines. */
const textPdf = [1, 2, 3]
  .map((page) => [`--- Page ${page} ---`, `Ordinary document, page ${page}`, ...Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of plain text on page ${page}, so that the page has words to keep.`)].join('\n'))
  .join('\n\n')
  .concat('\n');

describe('the engine on every file of the shared test set (task 3.2)', () => {
  it('has an outcome recorded for every fixture', () => {
    expect(fixtures.filter((name) => !(name in expected))).toEqual([]);
  });

  it.each(fixtures)('%s', async (name) => {
    const { outcome, pages, password } = expected[name]!;
    if (outcome === 'fails') {
      await expect(convert(fixture(name), password)).rejects.toThrow();
      return;
    }
    const { outputs, progress } = await convert(fixture(name), password);
    if (outcome === 'none') {
      expect(outputs).toEqual([]);
      return;
    }
    expect(outputs).toHaveLength(1);
    expect(checkFile(outputs[0]!, pages!)).toEqual([]);
    const steps = progress.filter((step) => step.stage === 'working');
    expect(steps.map((step) => ('done' in step ? step.done : 0))).toEqual(Array.from({ length: pages! }, (_, index) => index + 1));
  }, 60_000);

  it('gives text.pdf and restricted.pdf word for word, and password.pdf with its password', async () => {
    expect((await convert(fixture('text.pdf'))).text).toBe(textPdf);
    expect((await convert(fixture('restricted.pdf'))).text).toBe(textPdf);
    expect((await convert(fixture('password.pdf'), 'open-sesame')).text).toBe(textPdf);
    await expect(convert(fixture('password.pdf'))).rejects.toThrow();
    await expect(convert(fixture('password.pdf'), 'wrong')).rejects.toThrow();
  });

  it('gives pages-500.pdf with 500 page lines, each page its own line', async () => {
    const started = performance.now();
    const { text } = await convert(fixture('pages-500.pdf'));
    const took = performance.now() - started;
    const expectedText = Array.from({ length: 500 }, (_, index) => `--- Page ${index + 1} ---\nPage ${index + 1} of 500`).join('\n\n') + '\n';
    expect(text).toBe(expectedText);
    // Recorded in the fixtures README; well inside a test's time.
    expect(took).toBeLessThan(20_000);
  });

  it('gives multilingual.pdf: Chinese and English word for word, Arabic in plain letters and right to left, U+FFFD where letters are missing', async () => {
    const { text } = await convert(fixture('multilingual.pdf'));
    const pages = text!.split(/\n*--- Page \d+ ---\n/).slice(1);
    const words = JSON.parse(readFileSync(join(__dirname, '../fixtures/multilingual-text.json'), 'utf8')) as { pages: { heading: string; lines: (string | { label: string; text: string })[] }[] };
    const chinese = words.pages[3]!;
    // Split at the page lines, so the empty line before the next page line went with it.
    expect(pages[3]).toBe([chinese.heading, ...(chinese.lines as string[])].join('\n'));
    const mixed = pages[4]!.split('\n');
    expect(mixed[0]).toBe('Four languages');
    for (const [index, line] of (words.pages[4]!.lines as { label: string; text: string }[]).entries()) expect(mixed[index + 1]!.startsWith(line.label)).toBe(true);
    expect(mixed[4]).toBe('Chinese: \u4e2d\u6587\u6587\u5b57');
    // No U+0000 or other control character; no presentation form; missing letters shown.
    // eslint-disable-next-line no-control-regex -- the point of the check
    expect(text).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    expect(text).not.toMatch(/[\ufb50-\ufdff\ufe70-\ufeff]/);
    expect(pages[0]).toContain('\ufffd');
    expect(pages[2]).toContain('\ufffd');
    // The Arabic heading, read right to left, starts with its first letters.
    expect(pages[2]!.startsWith('\u0627\u0644\u0639\u0631')).toBe(true);
    expect(pages[0]).toMatch(/[\u0900-\u097f]/);
    expect(pages[1]).toMatch(/[\u0c00-\u0c7f]/);
  });

  it('gives no file for chinese-unembedded.pdf, with no request outside memory', async () => {
    const asked: string[] = [];
    const { pdfjsData } = await import('../../src/workers/pdfjs-data');
    const given = { ...tools, pdfjsData: async () => ({ font: (name: string) => (asked.push(`font ${name}`), pdfjsData.font(name)), decoder: (name: string) => (asked.push(`decoder ${name}`), pdfjsData.decoder(name)) }) };
    const { outputs } = await convert(fixture('chinese-unembedded.pdf'), undefined, (files, options, onProgress) => run(files, options, onProgress, given));
    expect(outputs).toEqual([]);
    // PDF.js asks only the factory (in memory); fetching is off in its options, which the thumbnail tests check.
    expect(asked.every((each) => !/^https?:/.test(each))).toBe(true);
  });

  it('leaves out form field values, comments, link addresses, attachments and the title', async () => {
    const form = (await convert(fixture('form.pdf'))).text!;
    expect(form).toContain('Name');
    expect(form).not.toContain('Sample text');
    const kinds = (await convert(fixture('flatten-kinds.pdf'))).text!;
    expect(kinds).toContain('SECRET-UNDER the black box');
    expect(kinds).toContain('SECRET-UNDER the redaction mark');
    const tagged = (await convert(fixture('tagged.pdf'))).text!;
    expect(tagged).toContain('SECRET-PAGE-TWO-TEXT');
    for (const secret of ['SECRET-ALT-TEXT', 'SECRET-ACTUAL-TEXT', 'SECRET-TAGGED-VALUE', 'SECRET-TAGGED-FIELD', 'SECRET-NOTE', 'SECRET-LINK', 'SECRET-DEST-NAME', 'SECRET-THREAD-TITLE']) {
      expect(tagged).not.toContain(secret);
    }
    const rich = (await convert(fixture('rich.pdf'))).text!;
    expect(rich).toContain('Visit example.org');
    expect(rich).not.toContain('note.txt');
    expect(rich).not.toContain('A note kept inside the PDF');
    expect(rich).not.toContain('Bookmarks, a link and an attachment');
  });

  it("gives mixed.pdf's four labels, each on its own page, whatever its turn", async () => {
    const { text } = await convert(fixture('mixed.pdf'));
    expect(text).toBe('--- Page 1 ---\nA4 upright\n\n--- Page 2 ---\nLetter on its side\n\n--- Page 3 ---\nA5 turned a quarter\n\n--- Page 4 ---\nA4 upside down\n');
  });

  it('refuses the three damaged files when reading them before the job', async () => {
    for (const name of ['damaged-xref.pdf', 'damaged-cut.pdf', 'not-a-pdf.pdf']) expect((await inspect(fixture(name), undefined, qpdfTools)).kind, name).toBe('damaged');
    expect(await inspect(fixture('password.pdf'), undefined, qpdfTools)).toEqual({ kind: 'needs-password' });
    // The posted outcome, without the walked page ids that stay in the worker (fix-page-tree-counts).
    expect(splitWalked(await inspect(fixture('restricted.pdf'), undefined, qpdfTools)).outcome).toEqual({ kind: 'ready', pages: 3 });
  });
});

describe('which text is included, on crafted files (task 3.2)', () => {
  it('includes invisible text over a picture, as in a scan made searchable', async () => {
    const photo = readFileSync(join(__dirname, '../fixtures/pictures/wide.jpg'));
    const bytes = await craft([
      {
        content: 'q 500 0 0 300 50 400 cm /Im1 Do Q BT 3 Tr /F1 12 Tf 60 500 Td (Invisible words over a scan) Tj ET',
        extra: async (doc, page) => {
          const image = await doc.embedJpg(photo);
          // Embedded now, so its reference exists for the page's /XObject.
          await image.embed();
          page.node.setXObject(PDFName.of('Im1'), image.ref);
        },
      },
    ]);
    expect((await convert(bytes)).text).toBe('--- Page 1 ---\nInvisible words over a scan\n');
  });

  it('includes white text and text clipped away, but not text outside the crop box, which PDF.js leaves out (measured)', async () => {
    const bytes = await craft([
      'BT 1 1 1 rg /F1 12 Tf 60 500 Td (White words) Tj ET',
      { content: 'BT /F1 12 Tf 60 780 Td (Outside the crop box) Tj ET BT /F1 12 Tf 60 100 Td (Inside the crop box) Tj ET', extra: (doc, page) => page.node.set(PDFName.of('CropBox'), doc.context.obj([0, 0, 300, 300])) },
      'q 0 0 10 10 re W n BT /F1 12 Tf 60 500 Td (Clipped away) Tj ET Q',
    ]);
    const { text } = await convert(bytes);
    expect(text).toContain('White words');
    // PDF.js 6.5.438 skips every glyph placed outside the page's shown box (its crop box within its media box), so the
    // text an earlier crop hid does not come out here (stage 3 measurement; the change's words say so).
    expect(text).not.toContain('Outside the crop box');
    expect(text).toContain('Inside the crop box');
    expect(text).toContain('Clipped away');
  });

  it('leaves out most letters placed outside the crop box, but not combining marks: a crop does not remove text (stage 2, recorded)', async () => {
    // A font whose codes a, b and c map to \u0915 (ka), \u0947 (vowel sign e) and \u094d (virama), as a Devanagari font's ToUnicode does.
    const map = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <00> <FF> endcodespacerange 3 beginbfchar <61> <0915> <62> <0947> <63> <094D> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end';
    const bytes = await craft([
      {
        content: 'BT /F7 12 Tf 60 780 Td (abcabc) Tj ET BT /F7 12 Tf 60 100 Td (abcabc) Tj ET',
        extra: (doc, page) => {
          const context = doc.context;
          const font = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding', ToUnicode: context.register(context.stream(map)) }));
          page.node.setFontDictionary(PDFName.of('F7'), font);
          page.node.set(PDFName.of('CropBox'), context.obj([0, 0, 300, 300]));
        },
      },
    ]);
    const { text } = await convert(bytes);
    const body = text!.split('\n').slice(1).join('');
    // Inside the box: both letters with their marks.
    expect(body.split('\u0915').length - 1).toBe(2);
    // Outside: the letters are left out, but the vowel signs and virama, which skip PDF.js's place check, come out.
    expect(body.split('\u0947').length - 1).toBe(4);
    expect(body.split('\u094d').length - 1).toBe(4);
  });

  it('leaves out the document title, author and XMP creator, and comments’ words and authors', async () => {
    const bytes = await craft([
      {
        content: lines('Visible words'),
        extra: (doc) => {
          doc.setTitle('SECRET-DOC-TITLE');
          doc.setAuthor('SECRET-DOC-AUTHOR');
          const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>SECRET-XMP-CREATOR</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>';
          doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' })));
        },
      },
    ]);
    const { text } = await convert(bytes);
    expect(text).toContain('Visible words');
    for (const secret of ['SECRET-DOC-TITLE', 'SECRET-DOC-AUTHOR', 'SECRET-XMP-CREATOR']) expect(text).not.toContain(secret);
    const kinds = (await convert(fixture('flatten-kinds.pdf'))).text!;
    for (const secret of ['SECRET-HIGHLIGHT-COMMENT', 'SECRET-DRAWN-NOTE', 'SECRET-AUTHOR']) expect(kinds).not.toContain(secret);
  });

  it('includes text in a layer that is off', async () => {
    const bytes = await craft([
      {
        content: '/OC /Hidden BDC BT /F1 12 Tf 60 500 Td (Words in a hidden layer) Tj ET EMC BT /F1 12 Tf 60 300 Td (Shown words) Tj ET',
        extra: (doc, page) => {
          const layer = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Hidden') }));
          doc.catalog.set(PDFName.of('OCProperties'), doc.context.obj({ OCGs: [layer], D: { OFF: [layer], Order: [layer] } }));
          const resources = page.node.Resources()!;
          resources.set(PDFName.of('Properties'), doc.context.obj({ Hidden: layer }));
        },
      },
    ]);
    const { text } = await convert(bytes);
    expect(text).toContain('Words in a hidden layer');
    expect(text).toContain('Shown words');
  });

  it('includes text under a redaction mark not yet applied, and not the mark\'s own words', async () => {
    const bytes = await craft([
      {
        content: 'BT /F1 12 Tf 60 500 Td (Words under a redaction mark) Tj ET',
        extra: (doc, page) => {
          const mark = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Redact', Rect: [50, 490, 300, 520], Contents: PDFString.of('Mark note'), OverlayText: PDFString.of('Overlay words') }));
          page.node.set(PDFName.of('Annots'), doc.context.obj([mark]));
        },
      },
    ]);
    const { text } = await convert(bytes);
    expect(text).toBe('--- Page 1 ---\nWords under a redaction mark\n');
  });

  it('keeps the English of a file with a Chinese page whose character map is not shipped, marking that page and every later one', async () => {
    const bytes = await craft([lines('English on page one'), `${chinese} ${lines('English beside the Chinese')}`, lines('English on page three')]);
    const { text } = await convert(bytes);
    expect(text).toBe(
      [
        '--- Page 1 ---\nEnglish on page one\n',
        '--- Page 2 ---\nEnglish beside the Chinese\n\n--- Some text on page 2 may be missing ---\n',
        '--- Page 3 ---\nEnglish on page three\n\n--- Some text on page 3 may be missing ---\n',
      ].join('\n'),
    );
  });
});
