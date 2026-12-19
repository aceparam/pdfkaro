// WebP and TIFF to PDF's cost for JPG and PNG inputs (bound-png-embedding, task 2.8, design decision 8): from the PNG's
// header before anything is inflated, refused at reading past the budget, and counted in the shared budget.

import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Deflate, Inflate } from 'fflate';
import { jpegForPdf, pngHeader } from '../../src/engines/picture';
import { inspect, jpegCost, pngCost, run } from '../../src/engines/tools/webp-tiff-to-pdf';
import type { EngineTools } from '../../src/engines/types';
import { fitsBudget, overSharedBudget, packWeight, workBudget } from '../../src/widget/budget';
import { chunk, iccpOf, ihdr, join, png, signature } from './png-image-helpers';
import { allTools } from './engine-loads-helpers';

const picture = (name: string) => new Uint8Array(readFileSync(joinPath(__dirname, '../fixtures/pictures', name)));
const claimed = (width: number, height: number, colourType: number, data: Uint8Array) => join(signature, ihdr(width, height, 8, colourType), chunk('IDAT', data), chunk('IEND'));
const tiny = () => {
  const whole = deflateSync(Buffer.alloc(4096));
  return new Uint8Array(whole.subarray(0, whole.length - 10));
};

function counting(): { tools: EngineTools; inflates: () => number } {
  let inflates = 0;
  class CountedInflate extends Inflate {
    constructor(...given: ConstructorParameters<typeof Inflate>) {
      super(...given);
      inflates += 1;
    }
  }
  return { tools: { ...allTools, fflate: async () => ({ Inflate: CountedInflate, Deflate }) }, inflates: () => inflates };
}

describe('a JPG’s and a PNG’s cost', () => {
  it('follows the formula for each path', () => {
    const shapes = [
      png({ width: 40, height: 30, colourType: 2 }),
      png({ width: 40, height: 30, colourType: 0, depth: 1 }),
      png({ width: 40, height: 30, colourType: 6 }),
      png({ width: 40, height: 30, colourType: 2, interlace: 1 }),
      png({ width: 40, height: 30, colourType: 0, trns: new Uint8Array([0, 0]) }),
      png({ width: 40, height: 30, colourType: 2, iccp: iccpOf(new Uint8Array(2000).fill(9)) }),
      picture('alpha.png'),
      picture('grey16.png'),
    ];
    for (const bytes of shapes) {
      const header = pngHeader(bytes)!;
      const decoded = header.path === 'decoded' ? 4 * header.pixels + packWeight * header.channels * header.pixels : 0;
      expect(pngCost(header)).toEqual({ work: header.size + decoded + packWeight * header.profile, decodes: 0 });
    }
    expect(jpegCost(picture('p3.jpg')).work).toBeGreaterThan(0);
    for (const name of ['p3.jpg', 'wide.jpg', 'turn-1.jpg', 'cmyk.jpg', 'huge.jpg']) {
      expect(jpegCost(picture(name)), name).toEqual({ work: packWeight * (jpegForPdf(picture(name))?.profile?.length ?? 0), decodes: 0 });
    }
  });

  it('refuses a crafted PNG past the budget at reading, with nothing inflated', async () => {
    const bomb = claimed(20_000, 20_000, 6, tiny());
    expect(fitsBudget(pngCost(pngHeader(bomb)!))).toBe(false);
    const { tools, inflates } = counting();
    expect(await inspect(bomb, undefined, tools)).toEqual({ kind: 'too-large', reason: 'work' });
    expect(inflates()).toBe(0);
  });

  it('gives a ready PNG its cost, and a crafted set past the budget is over in the shared budget', async () => {
    // 9,000 × 9,000 RGBA: 1.6 GB of work each, so the second is over.
    const one = claimed(9000, 9000, 6, tiny());
    const { tools, inflates } = counting();
    const outcome = await inspect(one, undefined, tools);
    expect(outcome).toMatchObject({ kind: 'ready', cost: pngCost(pngHeader(one)!) });
    expect(inflates()).toBe(0);
    const cost = (outcome as { cost: { work: number; decodes: number } }).cost;
    expect(cost.work).toBeLessThan(workBudget);
    const files = [{ id: 'a', status: 'ready', cost }, { id: 'b', status: 'ready', cost }];
    expect([...overSharedBudget(files)]).toEqual(['b']);
  });

  it('stops a job past the budget before anything is inflated', async () => {
    const one = claimed(9000, 9000, 6, tiny());
    const { tools, inflates } = counting();
    await expect(run([one, one], {}, () => {}, tools)).rejects.toMatchObject({ name: 'OverBudget' });
    expect(inflates()).toBe(0);
  });
});
