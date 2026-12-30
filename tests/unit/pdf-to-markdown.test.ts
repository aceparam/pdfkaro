import { describe, expect, it } from 'vitest';
import { escapeLine, escapeMarkdown, inspect, makeRun, run } from '../../src/engines/tools/pdf-to-markdown';
import { fixture, tools } from './thumbnail-helpers';
import { chinese, convert, craft, decode, fanOut } from './text-helpers';

/** Text at a size and a place, one string a call: `[size, x, y, words]`. */
const at = (...items: [number, number, number, string][]) =>
  items.map(([size, x, y, words]) => `BT /F1 ${size} Tf ${x} ${y} Td (${words.replace(/[\\()]/g, (mark) => `\\${mark}`)}) Tj ET`).join('\n');
const markdown = async (bytes: Uint8Array, password?: string) => (await convert(bytes, password, run)).text;

describe('PDF to Markdown', () => {
  it('writes headings by the height of their letters, paragraphs by the distance between lines, and lists', async () => {
    const page = at(
      [24, 50, 780, 'The report'],
      [11, 50, 740, 'This first paragraph is written on two lines of the page, the first'],
      [11, 50, 726, 'of them long, and it goes on here until its end.'],
      [11, 50, 700, 'A second paragraph stands apart from the one above it by a wider gap.'],
      [16, 50, 670, 'What we found'],
      [11, 50, 640, '\u00b7 one thing that needs so many words that it takes a second line on'],
      [11, 50, 626, 'the page'],
      [11, 50, 612, '\u00b7 another thing'],
      [11, 50, 598, '1. first'],
      [11, 50, 584, '2. second'],
      [13, 50, 550, 'A smaller heading'],
      [11, 50, 520, 'The end of the page has one more line in it.'],
    ).replace(/\u00b7/g, '\\267');
    expect(await markdown(await craft([page]))).toBe(
      [
        '# The report',
        'This first paragraph is written on two lines of the page, the first of them long, and it goes on here until its end.',
        'A second paragraph stands apart from the one above it by a wider gap.',
        '## What we found',
        '- one thing that needs so many words that it takes a second line on the page\n- another thing\n1. first\n2. second',
        '### A smaller heading',
        'The end of the page has one more line in it.\n',
      ].join('\n\n'),
    );
  });

  it('reads the same structure on a page turned a quarter', async () => {
    const page = 'q 0 1 -1 0 595 0 cm\n' + at([24, 50, 500, 'Turned title'], [11, 50, 460, 'A line of words that is long enough to be the first of two lines'], [11, 50, 446, 'and its second line.']) + '\nQ';
    expect(await markdown(await craft([page]))).toBe('# Turned title\n\nA line of words that is long enough to be the first of two lines and its second line.\n');
  });

  it('keeps a page of nothing but large letters as text, and a long tall run as paragraphs', async () => {
    const all = at(...Array.from({ length: 6 }, (_, line): [number, number, number, string] => [30, 50, 780 - line * 36, `Large words ${line}`]));
    expect(await markdown(await craft([all]))).not.toContain('#');
    const small = at(...Array.from({ length: 30 }, (_, line): [number, number, number, string] => [10, 50, 400 - line * 12, 'small words that make the body of this page plain to see']));
    const text = (await markdown(await craft([`${all}\n${small}`])))!;
    expect(text).not.toMatch(/^#/m);
    expect(text).toContain('Large words 5');
  });

  it('escapes every character Markdown would read as a mark, so the words come back as they were', async () => {
    expect(escapeMarkdown('a*b* _c_ snake_case [x](y) <b> `d` c:\\e &amp; R&D 5 > 4 ~~f~~ |')).toBe('a\\*b\\* \\_c\\_ snake_case \\[x\\](y) \\<b\\> \\`d\\` c:\\\\e \\&amp; R&D 5 \\> 4 \\~\\~f\\~\\~ \\|');
    expect(['# no', '- no', '+ no', '12. no', '1) no', '---', '===', '- - -', '#tag', '-5 degrees', '3.14'].map(escapeLine)).toEqual(['\\# no', '\\- no', '\\+ no', '12\\. no', '1\\) no', '\\---', '\\===', '\\- - -', '#tag', '-5 degrees', '3.14']);
    const text = await markdown(await craft([at([12, 50, 700, '# not *a* heading <script>alert(1)</script>'])]));
    expect(text).toBe('\\# not \\*a\\* heading \\<script\\>alert(1)\\</script\\>\n');
  });

  it('reads every page of a longer file in order, and a protected file with its password', async () => {
    const text = (await markdown(fixture('pages-500.pdf')))!;
    expect([...text.matchAll(/^Page (\d+) of 500$/gm)].map((match) => Number(match[1]))).toEqual(Array.from({ length: 500 }, (_, page) => page + 1));
    expect(await inspect(fixture('password.pdf'), undefined, tools)).toEqual({ kind: 'needs-password' });
    expect(await markdown(fixture('password.pdf'), 'open-sesame')).toMatch(/^# Ordinary document, page 1\n\nLine 1 of plain text/);
  });

  it('reads the multilingual file, its titles as headings, with Chinese joined without spaces', async () => {
    const text = (await markdown(fixture('multilingual.pdf')))!;
    expect(text).toContain('# తెలుగు\n');
    expect(text).toContain('# 中文\n');
    expect(text).toContain('这是一份测试文件。');
    expect(text).toContain('# Four languages\n');
  });

  it('says which pages may miss text, and gives no file when there is no text', async () => {
    const text = await markdown(await craft([at([12, 50, 700, 'Before']), chinese, at([12, 50, 700, 'After'])]));
    expect(text).toBe('Before\n\n*Some text on page 2 may be missing.*\n\nAfter\n\n*Some text on page 3 may be missing.*\n');
    expect(await markdown(fixture('scanned.pdf'))).toBeNull();
    expect(await markdown(await craft(['']))).toBeNull();
  });

  it('refuses a damaged file', async () => {
    expect((await inspect(fixture('not-a-pdf.pdf'), undefined, tools)).kind).toBe('damaged');
    await expect(convert(fixture('damaged-cut.pdf'), undefined, run)).rejects.toThrow();
  });

  it('stops a text bomb at its budgets: bytes read, bytes written and lines', async () => {
    const bomb = await fanOut({ text: '*'.repeat(200), levels: 3, width: 10 });
    await expect(convert(bomb, undefined, makeRun({}, 256 * 1024))).rejects.toMatchObject({ name: 'OutputTooLarge', limit: 256 * 1024 });
    // Escaped, the text takes twice its bytes: what is read fits, what is written does not.
    const stars = await craft([at(...Array.from({ length: 700 }, (_, line): [number, number, number, string] => [1, 10, 800 - line, '*'.repeat(200)]))]);
    await expect(convert(stars, undefined, makeRun({}, 200 * 1024))).rejects.toMatchObject({ name: 'OutputTooLarge' });
    const lines = await craft([at(...Array.from({ length: 50 }, (_, line): [number, number, number, string] => [10, 10, 800 - line * 12, 'word']))]);
    await expect(convert(lines.slice(), undefined, makeRun({}, undefined, 40))).rejects.toMatchObject({ name: 'OutputTooLarge' });
    expect((await convert(lines, undefined, makeRun({}, undefined, 60))).text).toContain('word');
  });

  it('takes time in line with a run of tall lines that is no heading, not with its square', async () => {
    const page = (rows: number) =>
      craft([
        {
          size: [595, 200_000],
          content: [
            at(...Array.from({ length: rows }, (_, line): [number, number, number, string] => [3, 10, 199_000 - line * 3.6, 'Tall Words'])),
            at(...Array.from({ length: rows }, (_, line): [number, number, number, string] => [1, 200, 199_000 - line * 1.2, 'body words of this page, three times as many letters as the others'])),
          ].join('\n'),
        },
      ]);
    const time = async (bytes: Uint8Array) => {
      const from = performance.now();
      const { outputs } = await convert(bytes.slice(), undefined, run);
      expect(decode(outputs[0]!)).not.toContain('#');
      return performance.now() - from;
    };
    const [small, large] = [await page(6_000), await page(48_000)];
    await time(small);
    const [short, long] = [await time(small), await time(large)];
    // Eight times the lines: near eight times the time, where a square takes far more.
    expect(long).toBeLessThan(short * 14 + 500);
  }, 60_000);
});
