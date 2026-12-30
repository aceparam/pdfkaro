// Interleave two scans: the order of the pages, read back by PDF.js, and what comes from which file.

import { describe, expect, it } from 'vitest';
import { run } from '../../src/engines/tools/interleave-pdf';
import { numbered, readPagesText, runOn } from './layout-helpers';
import { dictionaries } from './resize-helpers';
import { fixture, pageStreams, password, qpdfOn } from './stamp-helpers';

const fronts = (count: number) => numbered(count, { word: 'Front' });
const backs = (count: number) => numbered(count, { word: 'Back' });
const mix = (first: Uint8Array, second: Uint8Array, order: unknown = 'last-first', passwords: (string | undefined)[] = []) => runOn(run, [first, second], { second: order, passwords });

describe('the order of the pages', () => {
  it('last page first: each front is followed by its own back when the stack was turned over', async () => {
    const { output, progress } = await mix(fronts(3), backs(3));
    expect(await readPagesText(output)).toEqual(['Front 1', 'Back 3', 'Front 2', 'Back 2', 'Front 3', 'Back 1']);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
    expect(progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
  });

  it('first page first', async () => {
    expect(await readPagesText((await mix(fronts(2), backs(2), 'first-first')).output)).toEqual(['Front 1', 'Back 1', 'Front 2', 'Back 2']);
  });

  it('different page counts: the rest of the longer file at the end, either way round', async () => {
    expect(await readPagesText((await mix(fronts(1), backs(3))).output)).toEqual(['Front 1', 'Back 3', 'Back 2', 'Back 1']);
    expect(await readPagesText((await mix(fronts(4), backs(2))).output)).toEqual(['Front 1', 'Back 2', 'Front 2', 'Back 1', 'Front 3', 'Front 4']);
    expect(await readPagesText((await mix(fronts(1), backs(3), 'first-first')).output)).toEqual(['Front 1', 'Back 1', 'Back 2', 'Back 3']);
  });

  it('the same file twice', async () => {
    const file = fronts(2);
    expect(await readPagesText((await mix(file, file)).output)).toEqual(['Front 1', 'Front 2', 'Front 2', 'Front 1']);
  });
});

describe('what each file gives', () => {
  it('bookmarks, attached files and details of the first file only; every page of both draws the same', async () => {
    const [rich, tongues] = [fixture('rich.pdf'), fixture('multilingual.pdf')];
    const { output } = await mix(rich, tongues, 'first-first');
    const { trailer, value } = await dictionaries(output);
    const old = await dictionaries(rich);
    expect(value(trailer['/Info'])).toEqual(old.value(old.trailer['/Info']));
    expect(value(trailer['/Root'])).toHaveProperty('/Outlines');
    const [a, b] = [await pageStreams(rich), await pageStreams(tongues)];
    const expected: string[][] = [];
    for (let index = 0; index < Math.max(a.length, b.length); index++) for (const from of [a, b]) if (from[index]) expected.push(from[index]!);
    expect(await pageStreams(output)).toEqual(expected);
    const swapped = await dictionaries((await mix(tongues, rich)).output);
    expect(swapped.value(swapped.trailer['/Root'])).not.toHaveProperty('/Outlines');
  });

  it('a password for either file, and none in the new one', async () => {
    const locked = fixture('password.pdf');
    for (const [first, second, passwords] of [[locked, backs(1), [password, undefined]], [fronts(1), locked, [undefined, password]]] as const) {
      const { output } = await mix(first, second, 'last-first', [...passwords]);
      expect((await qpdfOn(output, ['--requires-password'])).code).toBe(2);
    }
    await expect(mix(fronts(1), locked, 'last-first', [undefined, 'wrong'])).rejects.toThrow();
  });
});

describe('what stops it', () => {
  it('any number of files but two, a damaged file, and an order not offered', async () => {
    for (const files of [[], [fronts(1)], [fronts(1), backs(1), backs(1)]]) await expect(runOn(run, files, { second: 'last-first' })).rejects.toThrow();
    await expect(mix(fronts(1), fixture('damaged-cut.pdf'))).rejects.toThrow();
    for (const order of [undefined, 'reverse', true]) await expect(runOn(run, [fronts(1), backs(1)], { second: order })).rejects.toThrow('The order of the second file is not valid.');
  });
});
