// The page-tree check's walk is linear (fix-page-tree-counts, design decision 4, task 2.4): on the three hostile shapes
// of tool-engines "Linear work on hostile trees", the walk takes at most 1.5 × the listing's own time + 200 ms, both
// timed in the same run, the shortest of two rounds, each under a 10 s ceiling, as entries 53 and 54 judge timings.

import { describe, expect, it } from 'vitest';
import { pageTree } from '../../src/engines/page-tree';
import { listDictionaries, type Dictionaries } from '../../src/engines/qpdf-dicts';
import { makeQpdf, writePdf, type Objects } from './page-tree-helpers';

const content = 'BT /F1 24 Tf 72 700 Td (x) Tj ET';
/** Objects 1 catalog, 2 root (fills in its own kids), 3 font, 4 one shared content stream. */
function base(rootKids: string, count: number): Objects {
  return new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, `<< /Type /Pages /Count ${count} /Kids ${rootKids} /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> >>`],
    [3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
    [4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
  ]);
}
const refs = (from: number, count: number) => Array.from({ length: count }, (_, at) => `${from + at} 0 R`).join(' ');

/** 20,000 nodes under the root, each naming one indirect /Kids array of 20,000 pages. */
function sharedArray(): Uint8Array {
  const nodes = 20_000;
  const pages = 20_000;
  const array = 5;
  const firstNode = 6;
  const firstPage = firstNode + nodes;
  const objects = base(`[${refs(firstNode, nodes)}]`, nodes * pages);
  objects.set(array, `[${refs(firstPage, pages)}]`);
  for (let at = 0; at < nodes; at++) objects.set(firstNode + at, `<< /Type /Pages /Parent 2 0 R /Count ${pages} /Kids ${array} 0 R >>`);
  for (let at = 0; at < pages; at++) objects.set(firstPage + at, `<< /Type /Page /Parent ${firstNode} 0 R /Contents 4 0 R >>`);
  return writePdf(objects);
}

/** A chain of 64 levels with 20,000 pages at the bottom. */
function deepChain(): Uint8Array {
  const levels = 63;
  const pages = 20_000;
  const objects = base('[5 0 R]', pages);
  for (let level = 0; level < levels; level++) {
    const self = 5 + level;
    const kids = level === levels - 1 ? `[${refs(5 + levels, pages)}]` : `[${self + 1} 0 R]`;
    objects.set(self, `<< /Type /Pages /Parent ${level === 0 ? 2 : self - 1} 0 R /Count ${pages} /Kids ${kids} >>`);
  }
  for (let at = 0; at < pages; at++) objects.set(5 + levels + at, `<< /Type /Page /Parent ${5 + levels - 1} 0 R /Contents 4 0 R >>`);
  return writePdf(objects);
}

/** 120,000 pages straight under the root. */
function wideRoot(): Uint8Array {
  const pages = 120_000;
  const objects = base(`[${refs(5, pages)}]`, pages);
  for (let at = 0; at < pages; at++) objects.set(5 + at, '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>');
  return writePdf(objects);
}

async function listed(bytes: Uint8Array): Promise<{ listing: Dictionaries; ms: number }> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const started = performance.now();
  const listing = listDictionaries(qpdf, []);
  const ms = performance.now() - started;
  if (typeof listing === 'string') throw new Error(`The listing ${listing}.`);
  return { listing, ms };
}

describe('linear work on hostile trees', { timeout: 120_000 }, () => {
  it.each([
    ['20,000 nodes naming one indirect /Kids array of 20,000 pages', sharedArray, 'repeat'],
    ['a chain 64 levels deep with 20,000 pages at the bottom', deepChain, 20_000],
    ['120,000 pages under the root', wideRoot, 120_000],
  ] as const)('%s', async (_what, make, outcome) => {
    const bytes = make();
    let listing = 0;
    let walk = Number.POSITIVE_INFINITY;
    let result: ReturnType<typeof pageTree> | undefined;
    for (let round = 0; round < 2; round++) {
      const read = await listed(bytes);
      const started = performance.now();
      result = pageTree(read.listing);
      const took = performance.now() - started;
      listing = round === 0 ? read.ms : Math.min(listing, read.ms);
      walk = Math.min(walk, took);
      expect(read.ms).toBeLessThan(10_000);
      expect(took).toBeLessThan(10_000);
    }
    expect(typeof outcome === 'number' ? ('pages' in result! ? result.pages.length : result!.problem) : 'problem' in result! && result.problem).toBe(outcome);
    expect(walk, `walk ${walk.toFixed(0)} ms against the listing's ${listing.toFixed(0)} ms`).toBeLessThanOrEqual(1.5 * listing + 200);
  });
});
