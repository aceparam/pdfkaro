// bound-object-streams, task 3.4 (design decision 9, security S-Low-a), the count's own time: an A5-style file of about
// 20 MB (object streams of 128 MiB of zeros, padded with incompressible bytes) built just under its budget, so the count
// unpacks the most it ever can. Its own time stays under 0.1 s + 0.5 s per MB of file in Node; its share of qpdf's own
// opening of the same file (a plain copy) is recorded (Build decision 14: about as long as qpdf's, not a fifth).

import { describe, expect, it } from 'vitest';
import { openingBudget } from '../../src/engines/opening';
import { basePlain, buildPdf, MiB, objstm, padding } from './opening-helpers';
import { countAlone, qpdfOpening, record, share } from './opening-timed-helpers';

const size = 20 * 1000 * 1000;

function a5Style(streams: number): Uint8Array {
  return buildPdf({ plain: [...basePlain, padding(size)], streams: Array.from({ length: streams }, (_, i) => objstm(10 + 2 * i, [[11 + 2 * i, 'null']], 128 * MiB, 0)) });
}

describe('the count at its most', { timeout: 900_000 }, () => {
  it('an A5-style file of about 20 MB just under its budget: the count within 0.1 s + 0.5 s per MB', async () => {
    // Start a little under the estimate (each stream's 128 MiB at 16 units a byte), then add streams while within.
    let streams = Math.max(1, Math.floor(openingBudget(a5Style(1).length) / (128 * MiB * 16)) - 2);
    while ((await share(a5Style(streams + 1))).share <= 1) streams++;
    const file = a5Style(streams);
    const { units, budget } = await share(file);
    const count = await countAlone(file);
    const qpdf = await qpdfOpening(file);
    record('count A5-style', { bytes: file.length, streams, units, budget, share: (units / budget) * 100, count, perMB: count / (file.length / 1e6), qpdf, fifth: qpdf / 5 });
    expect(units).toBeLessThanOrEqual(budget);
    expect(count).toBeLessThan(100 + (500 * file.length) / 1e6);
  });
});
