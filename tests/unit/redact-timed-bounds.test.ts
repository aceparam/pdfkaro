// What lies under a box is followed in bounded time and memory, whatever the file says, and a file made to pass the
// bound has every stream counted as covered (add-picture-tools, design decision 6).

import { deflateSync } from 'node:zlib';
import * as fflate from 'fflate';
import { describe, expect, it } from 'vitest';
import { coveredStreams } from '../../src/engines/covered';
import { readNames, settleKinds, type Objects, type RawReader } from '../../src/engines/kept-pages';
import type { PageRead } from '../../src/engines/pages';

type Dict = Record<string, unknown>;
class File {
  objects = new Map<string, unknown>();
  data = new Map<string, Uint8Array>();
  add(id: string, words: string, dict: Dict = {}) {
    const packed = new Uint8Array(deflateSync(words));
    this.objects.set(id, { stream: { dict: { '/Length': packed.length, '/Filter': '/FlateDecode', ...dict } } });
    this.data.set(id, packed);
  }
  async covered(resources: Dict) {
    const data = this.data;
    const readRaw = async function* (batches: Iterable<readonly string[]>) {
      for (const ids of batches) yield new Map(ids.filter((id) => data.has(id)).map((id) => [id, data.get(id)!]));
    } as unknown as RawReader;
    const page = { id: '3 0 R', contents: ['9 0 R'], resources, dict: { '/Resources': resources } } as unknown as PageRead;
    const names = await readNames([page], () => false, this.objects as unknown as Objects, readRaw, fflate.Inflate);
    const start = performance.now();
    const found = await coveredStreams([page], new Map([[0, [[0, 0, 600, 800] as const]]]), this.objects as unknown as Objects, readRaw, fflate.Inflate, names);
    return { found, time: performance.now() - start };
  }
}
const box = { '/Subtype': '/Form', '/BBox': [0, 0, 600, 800] };

/** One large drawing state, named again and again. */
function states(n: number) {
  const file = new File();
  file.add('9 0 R', '/G gs\n'.repeat(n));
  return file.covered({ '/ExtGState': { '/G': Object.fromEntries(Array.from({ length: n }, (_, i) => [`/K${i}`, []])) } });
}
/** Forms with resources of their own, each lending them to one long chain of forms without. */
function lenders(n: number) {
  const file = new File();
  const forms: Dict = {};
  for (let i = 0; i < n; i++) {
    forms[`/L${i}`] = `${100_000 + i} 0 R`;
    file.add(`${100_000 + i} 0 R`, i + 1 < n ? `/L${i + 1} Do` : 'q Q', box);
    forms[`/H${i}`] = `${500_000 + i} 0 R`;
    file.add(`${500_000 + i} 0 R`, '/L0 Do', { ...box, '/Resources': { '/XObject': '7 0 R' } });
  }
  file.objects.set('7 0 R', { value: forms });
  file.add('9 0 R', Array.from({ length: n }, (_, i) => `/H${i} Do`).join('\n'));
  file.add('8 0 R', 'of no page');
  return file.covered({ '/XObject': '7 0 R' });
}

describe('following what a box covers', { timeout: 60_000 }, () => {
  it('takes no longer than the file is large on one state named many times', async () => {
    await states(5_000);
    const small = await states(20_000);
    const large = await states(80_000);
    expect(large.time).toBeLessThan(12 * small.time + 500);
  });

  it('ends on kinds that point to themselves, or on from object to object', () => {
    const objects = new Map<string, { value: Dict }>([['1 0 R', { value: { '/Type': '1 0 R', '/Subtype': '2 0 R', '/PatternType': '3 0 R' } }], ['3 0 R', { value: 1 as unknown as Dict }]]);
    for (let i = 10; i < 60; i++) objects.set(`${i} 0 R`, { value: { '/Type': `${i + 1} 0 R`, '/Subtype': `${i + 1} 0 R` } });
    settleKinds(objects as unknown as Objects);
    expect(objects.get('1 0 R')).toEqual({ value: { '/Type': null, '/Subtype': null, '/PatternType': 1 } });
    expect(objects.get('10 0 R')).toEqual({ value: { '/Type': null, '/Subtype': null } });
  });

  it('stops at its bound on forms that lend their resources, and then counts every stream', async () => {
    const few = await lenders(50);
    expect(few.found.has('100049 0 R')).toBe(true);
    expect(few.found.has('8 0 R')).toBe(false);
    const { found, time } = await lenders(4_000);
    expect(found.size).toBe(8_002);
    expect(found.has('8 0 R')).toBe(true);
    expect(time).toBeLessThan(10_000);
  });
});
