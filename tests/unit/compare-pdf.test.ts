import { describe, expect, it } from 'vitest';
import { diffLines } from '../../src/engines/line-diff';
import { inspect, makeRun, run, touched } from '../../src/engines/tools/compare-pdf';
import { fixture, tools } from './thumbnail-helpers';
import { chinese, craft, decode, fanOut, lines } from './text-helpers';

async function compare(first: Uint8Array, second: Uint8Array, engine = run, passwords: (string | undefined)[] = []) {
  const steps: unknown[] = [];
  const outputs = await engine([first.slice(), second.slice()], { passwords }, (step) => steps.push(step), tools);
  expect(outputs).toHaveLength(1);
  return decode(outputs[0]!);
}

/** The shortest edit count, by the plain table, for checking the search. */
function shortest(a: readonly number[], b: readonly number[]): number {
  let row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(a[i - 1] === b[j - 1] ? row[j - 1]! : Math.min(row[j]!, next[j - 1]!) + 1);
    row = next;
  }
  return row[b.length]!;
}
/** The second list, rebuilt from the first and the runs. */
function applied(a: readonly number[], b: readonly number[], hunks: ReturnType<typeof diffLines>['hunks']): number[] {
  const made: number[] = [];
  let at = 0;
  for (const hunk of hunks) {
    expect(hunk.aFrom).toBeGreaterThanOrEqual(at);
    made.push(...a.slice(at, hunk.aFrom), ...b.slice(hunk.bFrom, hunk.bTo));
    at = hunk.aTo;
  }
  return [...made, ...a.slice(at)];
}

describe('the lines two texts do not share', () => {
  it('turns the first into the second on 3,000 random pairs, with the fewest edits when no line is alone', () => {
    let [seed, greedyOnly] = [7, 0];
    const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    for (let round = 0; round < 3_000; round++) {
      const few = round % 2 === 0;
      const kinds = few ? 3 : 30;
      const a = Array.from({ length: random(18) }, () => random(kinds));
      const b = Array.from({ length: random(18) }, () => random(kinds));
      const { hunks, rough } = diffLines(Uint32Array.from(a), Uint32Array.from(b), kinds);
      expect(rough).toBe(false);
      expect(applied(a, b, hunks)).toEqual(b);
      const edits = hunks.reduce((sum, hunk) => sum + hunk.aTo - hunk.aFrom + hunk.bTo - hunk.bFrom, 0);
      expect(edits).toBeGreaterThanOrEqual(shortest(a, b));
      // With the shared start and end taken off, no kind once in both: only the greedy search runs, which finds the fewest.
      const [one, other] = [a.slice(), b.slice()];
      while (one.length > 0 && other.length > 0 && one[0] === other[0]) {
        one.shift();
        other.shift();
      }
      while (one.length > 0 && other.length > 0 && one.at(-1) === other.at(-1)) {
        one.pop();
        other.pop();
      }
      const count = (list: number[], kind: number) => list.filter((each) => each === kind).length;
      if ([...Array(kinds).keys()].some((kind) => count(one, kind) === 1 && count(other, kind) === 1)) continue;
      expect(edits).toBe(shortest(a, b));
      greedyOnly += 1;
    }
    expect(greedyOnly).toBeGreaterThan(500);
  });

  it('keeps to its limits on texts far apart, still turning one into the other, and says the result is rough', () => {
    const a = Array.from({ length: 40_000 }, (_, at) => (at * 7919) % 97);
    const b = Array.from({ length: 40_000 }, (_, at) => (at * at * 31 + 5) % 97);
    const from = performance.now();
    const { hunks, rough } = diffLines(Uint32Array.from(a), Uint32Array.from(b), 97);
    expect(performance.now() - from).toBeLessThan(10_000);
    expect(rough).toBe(true);
    expect(applied(a, b, hunks)).toEqual(b);
    const nested = diffLines(Uint32Array.from(a), Uint32Array.from(b), 97, { work: 1_000 });
    expect(nested.rough).toBe(true);
    expect(applied(a, b, nested.hunks)).toEqual(b);
  });

  it('leaves out lines only broken differently, and trims a run to the lines the change touches', () => {
    expect(touched(['one two', 'three'], ['one', 'two three'])).toBeUndefined();
    expect(touched(['one two three', 'four five six', 'seven eight'], ['one two', 'three four FIVE', 'six seven eight'])).toEqual({ first: [1, 2], second: [1, 2] });
    expect(touched(['hello world'], ['hello big world'])).toEqual({ first: [0, 1], second: [0, 1] });
    expect(touched(['a line', 'last'], ['a line', 'new words here', 'last'])).toEqual({ first: [0, 0], second: [1, 2] });
  });
});

describe('Compare two PDFs', () => {
  const pages = [lines('The first page', 'has two lines'), lines('The second page', 'has another two'), lines('The third page', 'ends the file')];

  it('says the text is the same, whatever the file is called or how it was written', async () => {
    expect(await compare(await craft(pages), await craft(pages))).toBe(
      'Pages in the first file: 3\nPages in the second file: 3\nLines only in the first file: 0\nLines only in the second file: 0\n\nThe text of the two files is the same.\n',
    );
    expect(await compare(fixture('text.pdf'), fixture('password.pdf'), run, [undefined, 'open-sesame'])).toContain('The text of the two files is the same.');
  });

  it('reports an inserted page once, and what follows it as unchanged', async () => {
    const text = await compare(await craft(pages), await craft([pages[0]!, lines('An inserted page', 'of its own'), pages[1]!, pages[2]!]));
    expect(text).toBe(
      'Pages in the first file: 3\nPages in the second file: 4\nLines only in the first file: 0\nLines only in the second file: 2\n\nPage 2 of the first file, page 2 of the second file\nAdded: An inserted page\nAdded: of its own\n',
    );
  });

  it('reports a changed line as removed and added, on its page in each file', async () => {
    const changed = await craft([pages[0]!, lines('The second page', 'has: more'), pages[2]!]);
    expect(await compare(await craft(pages), changed)).toContain('\n\nPage 2 of the first file, page 2 of the second file\nRemoved: has another two\nAdded: has: more\n');
    expect(await compare(changed, await craft(pages))).toContain('Removed: has: more\nAdded: has another two\n');
  });

  it('does not report words that only moved to the next line', async () => {
    const one = await craft([lines('These words are all', 'the same in both')]);
    const other = await craft([lines('These words', 'are all the same', 'in both')]);
    expect(await compare(one, other)).toContain('The text of the two files is the same.');
  });

  it('says when a file has no text, and from where some may be missing', async () => {
    expect(await compare(fixture('scanned.pdf'), fixture('scanned.pdf'))).toContain('No text was found in either file, so there was nothing to compare.');
    expect(await compare(fixture('scanned.pdf'), await craft(pages))).toMatch(/No text was found in the first file\.\n\nPage 1 of the first file, page 1 of the second file\nAdded: The first page\n/);
    expect(await compare(await craft(pages), await craft([pages[0]!, chinese]))).toContain('From page 2 of the second file on, some text may be missing, because its letters could not be read.\n');
  });

  it('compares the multilingual file with itself, and with one page fewer in its words', async () => {
    expect(await compare(fixture('multilingual.pdf'), fixture('multilingual.pdf'))).toContain('The text of the two files is the same.');
    expect(await compare(fixture('multilingual.pdf'), fixture('text.pdf'))).toMatch(/^Removed: .*中文/m);
  });

  it('reads a 500-page file, and refuses a damaged one, one file or three', async () => {
    expect(await compare(fixture('pages-500.pdf'), fixture('pages-500.pdf'))).toContain('Pages in the second file: 500\n');
    expect((await inspect(fixture('not-a-pdf.pdf'), undefined, tools)).kind).toBe('damaged');
    await expect(compare(fixture('text.pdf'), fixture('damaged-cut.pdf'))).rejects.toThrow();
    await expect(run([fixture('text.pdf')], {}, () => {}, tools)).rejects.toThrow('takes two files');
    await expect(run([fixture('text.pdf'), fixture('text.pdf'), fixture('text.pdf')], {}, () => {}, tools)).rejects.toThrow('takes two files');
  });

  it('stops at its budgets of text and lines in either file', async () => {
    const bomb = await fanOut({ text: 'x'.repeat(200), levels: 3, width: 10, step: [0, -1] });
    const small = await craft(pages);
    await expect(compare(small, bomb, makeRun({ text: { maxBytes: 100_000 } }))).rejects.toMatchObject({ name: 'OutputTooLarge' });
    await expect(compare(bomb, small, makeRun({ lines: 5 }))).rejects.toMatchObject({ name: 'OutputTooLarge' });
    expect(await compare(small, small, makeRun({ lines: 6 }))).toContain('is the same.');
  });
});
