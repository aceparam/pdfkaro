// bound-png-embedding, task 3.4 (design decision 10, round 2 M1, Build decision 15): padding that would earn budget
// cheaply. A 10 MB JPG (comments make up its size), a PNG with a 10 MB chunk the step drops and a PNG of 10 MB of stored
// random IDAT (or, in the second case, an 8² PNG whose IDAT holds 10 MB of junk after its stream), then a 6,000² RGBA
// PNG of two-valued rows and two-letter RGBA fillers up to the budget. JPG data and dropped chunks earn nothing; the stored IDAT earns its growth and costs three units a byte; junk inside IDAT after the stream is
// charged as packed data and earns what any packed byte earns, and is read at the data read's speed.
// Judged against a reference job of the same kinds of file with every sample zero, in the same test, under the ceiling of 30 s
// plus 0.11 s for each MB of PNG data past 8 MiB. Failing first against the round 1 limit (`640 MiB + 48 × input`), not
// `main`: the same files then fill many more fillers (recorded in record.md).
import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/engines/tools/images-to-pdf';
import { allTools } from './engine-loads-helpers';
import { chunk, join, png } from './png-image-helpers';
import { shapePng } from './png-shapes';
import { filled, judgedPng, tally } from './png-timed-helpers';

const mb10 = 10 * 1000 * 1000;

/** A JPG of about 10 MB: a real scan with comment segments after its start marker. */
function paddedJpg(): Uint8Array {
  const scan = new Uint8Array(readFileSync(joinPath(__dirname, '../fixtures/pictures/grey-scan.jpg')));
  const parts: Uint8Array[] = [scan.subarray(0, 2)];
  let size = scan.length;
  while (size < mb10) {
    const length = Math.min(65_533, mb10 - size + 4);
    const segment = new Uint8Array(length + 2).fill(97);
    segment.set([0xff, 0xfe, (length >> 8) & 255, length & 255]);
    parts.push(segment);
    size += segment.length;
  }
  parts.push(scan.subarray(2));
  return join(...parts);
}

describe('Image to PDF on padding, then slow shapes filled to the budget', { timeout: 900_000 }, () => {
  it('converts within the same-run bound', async () => {
    const jpg = paddedJpg();
    const dropped = (fill: number) => png({ width: 8, height: 8, colourType: 2, before: [chunk('tEXt', new Uint8Array(mb10).fill(fill))] });
    const crafted = filled([jpg, dropped(97), shapePng('stored random RGB', 1826), shapePng('two-valued RGBA', 6000)], shapePng('two letters RGBA', 2000));
    const fillers = crafted.length - 4;
    // The reference fills the budget the same way with zeros of the same kinds and sizes: zeros pack smaller, so fewer fit.
    const reference = filled([jpg, dropped(0), shapePng('stored random RGB', 1826, 1826, true), shapePng('two-valued RGBA', 6000, 6000, true)], shapePng('two letters RGBA', 2000, 2000, true));
    expect(jpg.length).toBeGreaterThanOrEqual(mb10);
    expect(fillers).toBeGreaterThan(0);
    const { units, charged } = tally(crafted);
    const job = (files: Uint8Array[]) => async () => {
      const [output] = await run(files.map((file) => file.slice()), {}, () => {}, allTools);
      expect(output!.length).toBeGreaterThan(0);
    };
    await judgedPng(`Image to PDF, padding then ${fillers} two-letter fillers`, job(crafted), job(reference), units, charged);
  });

  it('converts within the same-run bound with junk inside IDAT after the stream as the padding', async () => {
    const jpg = paddedJpg();
    const dropped = (fill: number) => png({ width: 8, height: 8, colourType: 2, before: [chunk('tEXt', new Uint8Array(mb10).fill(fill))] });
    const junked = (fill: number) => png({ width: 8, height: 8, colourType: 2, junk: new Uint8Array(mb10).fill(fill) });
    const crafted = filled([jpg, dropped(97), junked(97), shapePng('two-valued RGBA', 6000)], shapePng('two letters RGBA', 2000));
    const fillers = crafted.length - 4;
    const reference = filled([jpg, dropped(0), junked(0), shapePng('two-valued RGBA', 6000, 6000, true)], shapePng('two letters RGBA', 2000, 2000, true));
    expect(fillers).toBeGreaterThan(0);
    const { units, charged } = tally(crafted);
    const job = (files: Uint8Array[]) => async () => {
      const [output] = await run(files.map((file) => file.slice()), {}, () => {}, allTools);
      expect(output!.length).toBeGreaterThan(0);
    };
    await judgedPng(`Image to PDF, junk inside IDAT then ${fillers} two-letter fillers`, job(crafted), job(reference), units, charged);
  });
});
