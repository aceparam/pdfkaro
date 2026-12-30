import { describe, expect, it } from 'vitest';
import { blocks, inline, safeAddress, type Block } from '../../src/engines/markdown';
import { inspect, makeRun, plainText, run, unwritable, wrapTyped } from '../../src/engines/tools/text-to-pdf';
import { hasFirstBytesCheck, looksAccepted } from '../../src/widget/accept';
import { decodeText, startsAsText } from '../../src/widget/text-file';
import { convert } from './text-helpers';
import { makeQpdf } from './stamp-helpers';
import { fixture, tools } from './thumbnail-helpers';

const bytes = (text: string) => new TextEncoder().encode(text);
const make = async (text: string | Uint8Array, format: 'text' | 'markdown', paper = 'a4', engine = run) => (await engine([typeof text === 'string' ? bytes(text) : text], { format, paper }, () => {}, tools))[0];

/** The made file, checked by qpdf, its text read back by PDF.js with its page lines, and its drawing instructions. */
async function read(file: Uint8Array | undefined) {
  expect(file).toBeDefined();
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file!);
  const checked = qpdf.call(['--check', '/in.pdf']);
  expect(checked.printed).toContain('No syntax or stream encoding errors found');
  expect(checked.code).toBe(0);
  expect(qpdf.call(['--json=2', '--json-key=qpdf', '/in.pdf', '/out.json']).code).toBe(0);
  const json = new TextDecoder().decode(qpdf.read('/out.json'));
  return { text: (await convert(file!.slice())).text ?? '', json };
}

const every = () => true;
const read1 = (text: string) => [...blocks(text, every)];
const words = (block: Block) => ('runs' in block ? block.runs.map((run) => run.text).join('') : 'lines' in block ? block.lines.join('|') : '');

describe('reading Markdown', () => {
  it('reads headings, paragraphs, rules, code and tables', () => {
    const found = read1('# One #\nWords\ngo on\n\nTwo\n===\n\nThree\n---\n\n***\n\n```js\n# not a heading\n```\n\n    typed\n\n    more\n\na | b\n--|--\n1 | 2\n\n####### seven');
    expect(found.map((block) => [block.kind, 'rank' in block ? block.rank : 0, words(block)])).toEqual([
      ['heading', 1, 'One'],
      ['paragraph', 0, 'Words go on'],
      ['heading', 1, 'Two'],
      ['heading', 2, 'Three'],
      ['rule', 0, ''],
      ['code', 0, '# not a heading'],
      ['code', 0, 'typed||more'],
      ['code', 0, 'a | b|--|--|1 | 2'],
      ['paragraph', 0, '####### seven'],
    ]);
  });

  it('reads lists inside lists, their numbers, tight and loose items, and quotes', () => {
    const found = read1('- a\n- b\n  1. c\n  1. d\n\n     more of d\n- e\n\n> q\ngoes on\n> > deeper\n\n7) seven\n8) eight');
    expect(found.map((block) => [block.mark ?? '', block.list, block.quote, 'close' in block && block.close, words(block)])).toEqual([
      ['\u2022', 1, 0, false, 'a'],
      ['\u2022', 1, 0, true, 'b'],
      ['1.', 2, 0, true, 'c'],
      ['2.', 2, 0, true, 'd'],
      ['', 2, 0, false, 'more of d'],
      ['\u2022', 1, 0, false, 'e'],
      ['', 0, 1, false, 'q goes on'],
      ['', 0, 2, false, 'deeper'],
      ['7)', 1, 0, false, 'seven'],
      ['8)', 1, 0, true, 'eight'],
    ]);
  });

  it('reads bold, italic, code, links, escapes and entities, and leaves the rest as typed', () => {
    const plain = { bold: false, italic: false, code: false };
    expect(inline('a **b _c_** `d*e*` f', every)).toEqual([
      { ...plain, text: 'a ' },
      { ...plain, text: 'b ', bold: true },
      { ...plain, text: 'c', bold: true, italic: true },
      { ...plain, text: ' ' },
      { ...plain, text: 'd*e*', code: true },
      { ...plain, text: ' f' },
    ]);
    const text = (source: string) => inline(source, every).map((run) => run.text).join('');
    expect(['5 * 3 * 2', 'snake_case_word', '\\*no\\*', '[a] (b)', 'a `b', '<b>x</b>', '&nope; & &amp;', '**open', '![alt](x.png)', '![](x.png)', '[a][b]'].map(text)).toEqual(['5 * 3 * 2', 'snake_case_word', '*no*', '[a] (b)', 'a `b', '<b>x</b>', '&nope; & &', '**open', 'alt', '', '[a][b]']);
    // An entity naming a character that cannot be written stays as typed.
    expect(inline('&#x4E2D; &eacute; &euro;', (point) => point < 0x2100).map((run) => run.text).join('')).toBe('&#x4E2D; &eacute; \u20ac');
  });

  it('links only web and mail addresses, two on a line, never one inside another', () => {
    const links = (source: string) => inline(source, every).map((run) => [run.text, run.link]);
    expect(links('[a](https://a.example/) [b](<https://b.example/x y>) [c](javascript:alert(1)) <mailto:d@e.example>')).toEqual([
      ['a', 'https://a.example/'],
      [' ', undefined],
      ['b', 'https://b.example/x%20y'],
      [' c ', undefined],
      ['d@e.example', 'mailto:d@e.example'],
    ]);
    expect(links('[x [y](https://y.example/) z](https://x.example/)')).toEqual([['[x ', undefined], ['y', 'https://y.example/'], [' z](https://x.example/)', undefined]]);
    expect(links('[![badge](b.svg)](https://x.example/)')).toEqual([['badge', 'https://x.example/']]);
    expect([safeAddress('file:///etc/passwd'), safeAddress('https://\ud800.example'), safeAddress(`https://${'a'.repeat(3_000)}`), safeAddress('https://a/%20b c')]).toEqual([undefined, undefined, undefined, 'https://a/%20b%20c']);
  });

  it('takes time in line with crafted text, not with its square', () => {
    const shapes: [string, (size: number) => string][] = [
      ['backticks of growing length', (size) => Array.from({ length: Math.floor(Math.sqrt(size * 2)) }, (_, at) => '`'.repeat(at + 1)).join(' ')],
      ['open brackets', (size) => '['.repeat(size)],
      ['brackets and targets', (size) => '[](('.repeat(size / 4)],
      ['stars', (size) => 'a**b*'.repeat(size / 5)],
      ['opening marks', (size) => '*a _b '.repeat(size / 6)],
      ['list marks on one line', (size) => '- '.repeat(size / 2) + 'x'],
      ['quote marks', (size) => '>'.repeat(size)],
      ['angle brackets', (size) => '<http://'.repeat(size / 8)],
      ['heading marks', (size) => `# ${'#'.repeat(size)}x`],
      ['spaces and a letter', (size) => `a${' '.repeat(size)}b${' '.repeat(size)}`],
      ['deep lists', (size) => Array.from({ length: Math.floor(Math.sqrt(size)) }, (_, at) => `${' '.repeat(at * 2)}- x`).join('\n')],
      ['empty lines', (size) => `x${'\n'.repeat(size)}x`],
      ['entities', (size) => '&#'.repeat(size / 2)],
    ];
    for (const [name, shape] of shapes) {
      const time = (size: number) => {
        const text = shape(size);
        let best = Number.POSITIVE_INFINITY;
        for (let round = 0; round < 3; round++) {
          const from = performance.now();
          for (const block of blocks(text, every)) void block;
          best = Math.min(best, performance.now() - from);
        }
        return best;
      };
      time(20_000);
      // Eight times the text: a square would take sixty-four times as long.
      expect(time(400_000), name).toBeLessThan(time(50_000) * 24 + 100);
    }
  }, 120_000);
});

describe('Text and Markdown to PDF', () => {
  it('writes plain text line for line, in fixed-width letters, that reads back the same', async () => {
    const source = 'Notes caf\u00e9 \u20ac5 \u201cquoted\u201d (a\\b)\n\n  - indented\nname\tvalue\n';
    const { text, json } = await read(await make(source, 'text'));
    expect(text).toBe('--- Page 1 ---\nNotes caf\u00e9 \u20ac5 \u201cquoted\u201d (a\\b)\n- indented\nname value\n');
    expect(json).toContain('/Courier');
    expect(json).not.toContain('/Helvetica');
    expect(json).toMatch(/595\.28,\s*841\.89/);
    expect((await read(await make(source, 'text', 'letter'))).json).toMatch(/612,\s*792/);
    // No details are written, and nothing is embedded.
    expect(json).not.toMatch(/"\/(Info|Title|Author|Producer|CreationDate|FontFile\d?|Metadata)"/);
  });

  it('breaks long lines at spaces, and a word with none where it must be', () => {
    expect(wrapTyped('one two three', 8)).toEqual(['one two', 'three']);
    expect(wrapTyped('abcdefghijkl', 5)).toEqual(['abcde', 'fghij', 'kl']);
    expect(wrapTyped('      abcdefghijkl', 8)).toEqual(['      ab', 'cdefghij', 'kl']);
    expect(wrapTyped('', 5)).toEqual(['']);
  });

  it('writes Markdown with headings, lists and working links', async () => {
    const { text, json } = await read(await make('# Title\n\nSome **bold** words and [a link](https://example.org/a_(b)?q=1).\n\n1. first\n2. second\n\n```\ncode here\n```\n', 'markdown'));
    expect(text).toBe('--- Page 1 ---\nTitle\nSome bold words and a link.\n1. first\n2. second\ncode here\n');
    expect(json).toContain('u:https://example.org/a_(b)?q=1');
    for (const font of ['/Helvetica-Bold', '/Helvetica"', '/Courier']) expect(json).toContain(font);
    expect(json).not.toContain('Helvetica-Oblique');
  });

  it('keeps every word of a long text over many pages, in order, in both kinds', async () => {
    const many = Array.from({ length: 3_000 }, (_, at) => `w${at}`);
    for (const format of ['text', 'markdown'] as const) {
      const { text } = await read(await make(many.join(' '), format));
      expect(text.match(/w\d+/g)).toEqual(many);
      expect(text).toContain('--- Page 3 ---');
    }
    // A form feed starts a page in plain text.
    expect((await read(await make('one\ftwo\f\n', 'text'))).text).toBe('--- Page 1 ---\none\n\n--- Page 2 ---\ntwo\n');
  });

  it('reads UTF-8 and UTF-16 with their marks, and turns away what is not text', async () => {
    const utf16 = (text: string, big: boolean) => {
      const out = new Uint8Array(2 + text.length * 2);
      const view = new DataView(out.buffer);
      view.setUint16(0, 0xfeff, !big);
      for (let at = 0; at < text.length; at++) view.setUint16(2 + at * 2, text.charCodeAt(at), !big);
      return out;
    };
    for (const file of [utf16('caf\u00e9', false), utf16('caf\u00e9', true), bytes('\ufeffcaf\u00e9'), bytes('caf\u00e9')]) {
      expect(decodeText(file)).toBe('caf\u00e9');
      expect(startsAsText(file)).toBe(true);
      expect(await inspect(file, undefined, tools)).toEqual({ kind: 'ready', pages: 1 });
    }
    // Latin-1 bytes are not UTF-8: taken by the picker, so that the reading can say what to do, and refused there.
    expect(startsAsText(Uint8Array.from([0x63, 0xe9, 0x20]))).toBe(true);
    expect(await inspect(Uint8Array.from([0x63, 0xe9, 0x20]), undefined, tools)).toEqual({ kind: 'damaged' });
    await expect(make(Uint8Array.from([0x63, 0xe9, 0x20]), 'text')).rejects.toThrow('not text');
  });

  it('takes text by its first bytes, and no other file the site knows', () => {
    expect(hasFirstBytesCheck('text/plain') && hasFirstBytesCheck('text/markdown')).toBe(true);
    const taken = (file: Uint8Array) => looksAccepted(file.subarray(0, 1024), ['text/plain', 'text/markdown']);
    expect(taken(bytes('hello'))).toBe(true);
    expect(taken(new Uint8Array(0))).toBe(true);
    // The first bytes may end inside a character.
    expect(taken(bytes(`${'x'.repeat(1023)}\u4e2d`))).toBe(true);
    expect(taken(fixture('text.pdf'))).toBe(false);
    expect(taken(bytes('%PDF-1.4\nall plain letters'))).toBe(false);
    expect(taken(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(false);
    expect(taken(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0]))).toBe(false);
    expect(taken(bytes('a\u0000b'))).toBe(false);
  });

  it('names characters it cannot write when the file is read, and never writes "?" for one', async () => {
    expect(await inspect(bytes('ok \u0928\u092e ok \u0928'), undefined, tools)).toEqual({ kind: 'unsupported', reason: 'characters', characters: [0x928, 0x92e], more: 0 });
    expect(await inspect(bytes('\u4e00\u4e01\u4e02\u4e03\u4e04\u4e05\u{1f600}'), undefined, tools)).toEqual({ kind: 'unsupported', reason: 'characters', characters: [0x4e00, 0x4e01, 0x4e02, 0x4e03, 0x4e04], more: 2 });
    await expect(make('\u0928', 'markdown')).rejects.toThrow('cannot be written');
    // Shapeless characters are dropped, and look-alike spaces and hyphens become plain ones.
    expect(plainText('a\u200bb\u00adc\u2009d\u2011e\r\nf\u2028g\te\u0301')).toBe('abc d-e\nf\ng   \u00e9');
    expect(unwritable('a\nb\fc')).toBeUndefined();
  });

  it('gives no file for a file with no words, and refuses options it does not know', async () => {
    expect(await make(' \n\t\n', 'text')).toBeUndefined();
    expect(await make('![](x.png)\n', 'markdown')).toBeUndefined();
    await expect(make('x', 'text', 'a3')).rejects.toThrow('paper');
    await expect(run([bytes('x')], { paper: 'a4', format: 'html' }, () => {}, tools)).rejects.toThrow('kind of text');
  });

  it('stops at its most pages', async () => {
    await expect(make('x\n'.repeat(5_000), 'text', 'a4', makeRun(5))).rejects.toMatchObject({ name: 'OutputTooLarge' });
    await expect(make('x\n\n'.repeat(5_000), 'markdown', 'a4', makeRun(5))).rejects.toMatchObject({ name: 'OutputTooLarge' });
    expect(await make('x\n'.repeat(100), 'text', 'a4', makeRun(5))).toBeDefined();
  });

  it('writes a line of a million letters with no space in it in a moment', async () => {
    for (const format of ['text', 'markdown'] as const) {
      const from = performance.now();
      expect(await make('x'.repeat(1_000_000), format)).toBeDefined();
      expect(performance.now() - from).toBeLessThan(15_000);
    }
  }, 60_000);
});
