// bound-fflate-packing, task 3.5a (design decisions 6 and 7): Grayscale PDF on pages whose drawing streams each hold
// 60 MiB of text of two letters repeating every 32,000 bytes, on 6 pages: most of its `contentBudget`, while the slowest
// round stays well under the 30 s ceiling (stage 2: 10 pages took up to 23.8 s). Each edited
// stream asks a one-use deflate grant for its length; what the allowance does not cover packs at level 1. Judged against
// a same-run reference (the same pages with one letter only) within 1.5 × the reference, plus the level-6 time of its
// grants, plus the content budget times our deflate's measured level-1 cost on the same data, plus 2 s, shortest of two
// rounds, and under 30 s in Node (`judged` in packing-helpers.ts).
// Failing first: on `main` (level 9 for every edited stream) the 10-page file took 186.6 s and this one 6-page file
// over 100 s (record.md).
import { deflateSync } from 'node:zlib';
import { Deflate, Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { OutputLimit } from '../../src/engines/qpdf';
import { contentBudget, run } from '../../src/engines/tools/grayscale-pdf';
import { zlibDeflate } from '../../src/engines/zlib';
import { allTools } from './engine-loads-helpers';
import { build } from './grayscale-helpers';
import { judged, mib, noOptions, twoLetters } from './packing-helpers';

const pages = 6;
const streamBytes = 60 * mib;

/** A file of `pages` pages, each drawing one stream: red text of `body`, packed tightly here. */
function grayscaleFile(body: Uint8Array): Uint8Array {
  const data = new Uint8Array(Buffer.concat([Buffer.from('BT /F1 12 Tf 1 0 0 rg 10 10 Td ('), body, Buffer.from(') Tj ET\n')]));
  const stream = { dict: ' /Filter /FlateDecode', data: new Uint8Array(deflateSync(data, { level: 9 })) };
  const resources = '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>';
  return build({ pages: Array.from({ length: pages }, () => ({ contents: [stream], resources })) });
}

/** The job: a file, or the size budget's stop (`OutputLimit`), which this shape may reach before the content budget. */
async function job(file: Uint8Array): Promise<'file' | 'output-limit'> {
  try {
    const [output] = await run([file], noOptions, () => {}, allTools);
    if (!output) throw new Error('No file was given.');
    return 'file';
  } catch (error) {
    if (error instanceof OutputLimit) return 'output-limit';
    throw error;
  }
}

describe('Grayscale PDF on drawing streams that pack slowly, filling its content budget', { timeout: 900_000 }, () => {
  const body = twoLetters(streamBytes, 32_000);
  const crafted = grayscaleFile(body);
  const reference = grayscaleFile(Buffer.alloc(streamBytes, 97));

  /** The work term: the content budget times the time our deflate took per byte on this data at level 1, in this run. */
  function workMs(): number {
    const sample = body.subarray(0, 16 * mib);
    const start = performance.now();
    zlibDeflate(sample, { Deflate, Inflate });
    return ((performance.now() - start) / sample.length) * contentBudget(crafted.length);
  }

  it('the file is a few MB and its streams, decoded and edited, fill most of the content budget', () => {
    expect(crafted.length).toBeLessThan(6_000_000);
    // The budget grows with the file (200 bytes a byte of the plain copy), so a smaller file fills it less: 6 pages
    // fill about two thirds of it.
    expect(2 * pages * streamBytes).toBeGreaterThan(0.65 * contentBudget(crafted.length));
  });

  it('turns grey, or stops at the size budget, within the same-run bound', async () => {
    const rounds = await judged('grayscale-pdf two-letter text streams', job, crafted, reference, { work: workMs });
    // Not every stream fits the allowance: the rest pack at level 1.
    expect(rounds[0]!.deflateGrants.length).toBeLessThan(pages);
  });
});
