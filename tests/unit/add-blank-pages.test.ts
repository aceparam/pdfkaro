// Insert blank pages: where the blank pages go and their size, read back by PDF.js and qpdf, and what is kept.

import { describe, expect, it } from 'vitest';
import { run, withBlanks } from '../../src/engines/tools/add-blank-pages';
import { numbered, readPagesText, runOn, tools, wordsOf } from './layout-helpers';
import { dictionaries } from './resize-helpers';
import { fixture, pageStreams, password, qpdfOn } from './stamp-helpers';

const insert = (bytes: Uint8Array, after: unknown, first: unknown = 'no', passwords: string[] = []) => runOn(run, [bytes], { after, first, passwords });
const sizes = async (bytes: Uint8Array) => (await wordsOf(bytes)).map((page) => [Math.round(page.width), Math.round(page.height)]);

describe('where the blank pages go', () => {
  it('one after each marked page and one before page 1, every page kept in order', async () => {
    const { output } = await insert(numbered(4), [1, 4], 'yes');
    expect(await readPagesText(output)).toEqual(['', 'Page 1', '', 'Page 2', 'Page 3', 'Page 4', '']);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
  });

  it('before page 1 alone, with no page marked', async () => {
    expect(await readPagesText((await insert(numbered(2), [], 'yes')).output)).toEqual(['', 'Page 1', 'Page 2']);
  });

  it('names the blank pages after the file\'s own, each where it was asked for', () => {
    expect(withBlanks(4, [1, 4], true)).toEqual([5, 1, 6, 2, 3, 4, 7]);
    expect(withBlanks(2, [], true)).toEqual([3, 1, 2]);
  });
});

describe('the size of a blank page', () => {
  it('is the page before it as shown: its crop, turn and user unit', async () => {
    const extra = (page: number) => ['', '/Rotate 90', '/CropBox [10 10 110 60]', '/UserUnit 2'][page - 1]!;
    const { output } = await insert(numbered(4, { extra }), [1, 2, 3, 4], 'yes');
    const found = await sizes(output);
    expect(found).toEqual([[200, 300], [200, 300], [200, 300], [300, 200], [300, 200], [100, 50], [100, 50], [400, 600], [400, 600]]);
  });
});

describe('what is kept', () => {
  it('bookmarks, links, the form, attached files and details; and each page draws the same', async () => {
    for (const name of ['rich.pdf', 'form.pdf', 'tagged.pdf', 'mixed.pdf', 'multilingual.pdf']) {
      const before = fixture(name);
      const { output } = await insert(before, [1]);
      const [old, made] = [await dictionaries(before), await dictionaries(output)];
      const [was, now] = [old, made].map((each) => Object.keys(each.value(each.trailer['/Root']) as object).sort());
      expect(now, name).toEqual(was);
      const info = (each: typeof old) => each.value(each.trailer['/Info']);
      expect(info(made), name).toEqual(info(old));
      const streams = await pageStreams(output);
      streams.splice(1, 1);
      expect(streams, name).toEqual(await pageStreams(before));
      expect((await qpdfOn(output, ['--check'])).code, name).toBe(0);
    }
  });

  it('a bookmark to a page after a blank one still goes to that page', async () => {
    const { output } = await insert(fixture('rich.pdf'), [1]);
    const { out } = await qpdfOn(output, ['--json=2', '--json-key=outlines']);
    const places = (JSON.parse(out) as { outlines: { destpageposfrom1: number }[] }).outlines.map((each) => each.destpageposfrom1);
    const { out: old } = await qpdfOn(fixture('rich.pdf'), ['--json=2', '--json-key=outlines']);
    const before = (JSON.parse(old) as { outlines: { destpageposfrom1: number }[] }).outlines.map((each) => each.destpageposfrom1);
    expect(before.some((page) => page > 1)).toBe(true);
    expect(places).toEqual(before.map((page) => (page > 1 ? page + 1 : page)));
  });

  it('no password and no restrictions', async () => {
    for (const [name, given] of [['password.pdf', [password]], ['restricted.pdf', []]] as const) {
      const { output } = await insert(fixture(name), [1], 'no', [...given]);
      expect((await qpdfOn(output, ['--requires-password'])).code, name).toBe(2);
    }
  });
});

describe('what stops it', () => {
  it('no blank page asked for, a page the file does not have, and values not offered', async () => {
    const file = numbered(3);
    await expect(insert(file, [])).rejects.toThrow('No blank pages were asked for.');
    for (const after of [[4], [0], [2, 1], [1, 1], ['1'], 'all', undefined]) await expect(insert(file, after)).rejects.toThrow();
    for (const first of [undefined, true, 'Yes']) await expect(runOn(run, [file], { after: [1], first })).rejects.toThrow('The blank page before page 1 is not valid.');
    await expect(runOn(run, [file, file], { after: [1], first: 'no' })).rejects.toThrow('takes one file');
  });

  it('a damaged file and a wrong password', async () => {
    await expect(insert(fixture('damaged-cut.pdf'), [1])).rejects.toThrow();
    await expect(insert(fixture('password.pdf'), [1], 'no', ['wrong'])).rejects.toThrow();
  });

  it('nothing on 1,000 blank pages in a long file, which are written in a few seconds', async () => {
    const start = performance.now();
    const { output } = await runOn(run, [numbered(1500)], { after: Array.from({ length: 1000 }, (_, index) => index + 1), first: 'no' }, tools);
    expect(performance.now() - start).toBeLessThan(15_000);
    expect(Number((await qpdfOn(output, ['--show-npages'])).out)).toBe(2500);
  }, 60_000);
});
