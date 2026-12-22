// Image to PDF's picture work budget (bound-png-embedding, task 2.6): a lone file refused at reading from its header,
// a set past the budget stopped before anything is inflated, damage found before the first picture is decoded, and the
// reading check kept small.

import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { deflateSync } from 'node:zlib';
import * as PdfLib from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { Deflate, Inflate } from 'fflate';
import { pngHeader } from '../../src/engines/picture';
import { counted, inspect, run } from '../../src/engines/tools/images-to-pdf';
import type { EngineTools, InflateStart } from '../../src/engines/types';
import { chunk, ihdr, join, png, signature } from './png-image-helpers';
import { tools as drawingTools } from './thumbnail-helpers';

const picture = (name: string) => new Uint8Array(readFileSync(joinPath(__dirname, '../fixtures/pictures', name)));

/** A PNG whose header claims `width` × `height` and whose data is `data` (a zlib stream, possibly cut short). */
const claimed = (width: number, height: number, colourType: number, data: Uint8Array) => join(signature, ihdr(width, height, 8, colourType), chunk('IDAT', data), chunk('IEND'));
/** The start of a zlib stream of zeros: never ends. */
const cutShort = (bytes = 1024 * 1024) => {
  const whole = deflateSync(Buffer.alloc(bytes));
  return new Uint8Array(whole.subarray(0, whole.length - 10));
};

/** Tools that count every fflate inflate, every strict decompressor start, every pdf-lib load and every decode. */
function watched() {
  const counts = { inflates: 0, starts: 0, pdflib: 0, decodes: 0 };
  class CountedInflate extends Inflate {
    constructor(...given: ConstructorParameters<typeof Inflate>) {
      super(...given);
      counts.inflates += 1;
    }
  }
  const start: InflateStart = () => {
    counts.starts += 1;
    return new DecompressionStream('deflate') as unknown as ReturnType<InflateStart>;
  };
  const decode = PdfLib.PngEmbedder.for.bind(PdfLib.PngEmbedder);
  const tools: EngineTools = {
    ...drawingTools,
    fflate: async () => ({ Inflate: CountedInflate, Deflate }),
    inflateStream: async () => ({ start }),
    pdflib: async () => {
      counts.pdflib += 1;
      return { ...PdfLib, PngEmbedder: { for: (png: Uint8Array) => ((counts.decodes += 1), decode(png)) } };
    },
  };
  return { tools, counts };
}

describe('reading a lone file', () => {
  it('refuses a header bomb from its header in under 100 ms, with nothing inflated', async () => {
    // 20,000 × 20,000 RGBA claims 1.6 GB of data; its 256 MiB of zeros would take main a long inflate.
    const bomb = claimed(20_000, 20_000, 6, new Uint8Array(deflateSync(Buffer.alloc(256 * 1024 * 1024))));
    const { tools, counts } = watched();
    const started = performance.now();
    const outcome = await inspect(bomb, undefined, tools);
    expect(performance.now() - started).toBeLessThan(100);
    expect(outcome).toEqual({ kind: 'too-large', reason: 'work' });
    expect(counts.inflates).toBe(0);
  });

  it('gives only reason work', async () => {
    const { tools } = watched();
    for (const [width, height, type] of [[20_000, 20_000, 6], [40_000, 40_000, 2], [65_535, 65_535, 0]] as const) {
      const outcome = await inspect(claimed(width, height, type, cutShort(1024)), undefined, tools);
      expect(outcome).toEqual({ kind: 'too-large', reason: 'work' });
    }
  });

  it('lists a PNG over 64 MiB unpacked with its data cut short as ready, with nothing inflated; its job says which file is damaged', async () => {
    const big = claimed(5000, 5000, 2, cutShort());
    expect(pngHeader(big)!.size).toBeGreaterThan(64 * 1024 * 1024);
    const { tools, counts } = watched();
    expect(await inspect(big, undefined, tools)).toMatchObject({ kind: 'ready' });
    expect(counts.inflates).toBe(0);
    await expect(run([picture('small.png'), big], {}, () => {}, tools)).rejects.toMatchObject({ name: 'FileDamaged', file: 2 });
    // Found before the first picture is decoded.
    expect(counts.decodes).toBe(0);
  });

  it('lists a PNG past 256 times its packed data as ready, with nothing inflated', async () => {
    const zeros = claimed(3000, 3000, 2, new Uint8Array(deflateSync(Buffer.alloc(3001 * 3 * 3000 - 2000))));
    const header = pngHeader(zeros)!;
    expect(header.size).toBeLessThanOrEqual(64 * 1024 * 1024);
    expect(header.size).toBeGreaterThan(256 * header.charged);
    const { tools, counts } = watched();
    expect(await inspect(zeros, undefined, tools)).toMatchObject({ kind: 'ready' });
    expect(counts.inflates).toBe(0);
  });

  it('still inflates a small PNG at reading, and calls its damage damaged', async () => {
    const { tools, counts } = watched();
    expect(await inspect(picture('data-bomb.png'), undefined, tools)).toEqual({ kind: 'damaged' });
    expect(counts.inflates).toBe(1);
    expect(await inspect(picture('small.png'), undefined, tools)).toMatchObject({ kind: 'ready' });
  });
});

describe('a job', () => {
  it('stops a set past the budget with OverBudget, before any inflate, check, pdf-lib load or decode', async () => {
    // Two 9,000 × 9,000 RGBA PNGs: each fits alone, the two do not.
    const one = claimed(9000, 9000, 6, cutShort(1024));
    const { tools, counts } = watched();
    expect(await inspect(one, undefined, tools)).toMatchObject({ kind: 'ready' });
    await expect(run([one, one], {}, () => {}, tools)).rejects.toMatchObject({ name: 'OverBudget' });
    expect(counts).toEqual({ inflates: 0, starts: 0, pdflib: 0, decodes: 0 });
  });

  it('stops a set past the budget in no more time than one small picture takes to convert, judged in the same run', async () => {
    // Fifty 9,000 × 9,000 RGBA PNGs, far past the budget together: refused from their headers alone. The reference is the
    // same engine converting small.png (300 × 200) in the same test; the refusal must take at most 1.5 times it plus 200 ms,
    // shortest of two rounds each (Build decision 19: the "Crafted pictures past the budget" scenario's timing).
    const one = claimed(9000, 9000, 6, cutShort(1024));
    const set = Array.from({ length: 50 }, () => one.slice());
    const small = picture('small.png');
    const refusal = async () => {
      await expect(run(set, {}, () => {}, watched().tools)).rejects.toMatchObject({ name: 'OverBudget' });
    };
    const reference = async () => {
      const [output] = await run([small.slice()], {}, () => {}, watched().tools);
      expect(output!.length).toBeGreaterThan(0);
    };
    const shortest = async (job: () => Promise<void>) => {
      let best = Infinity;
      for (let round = 0; round < 2; round++) {
        const started = performance.now();
        await job();
        best = Math.min(best, performance.now() - started);
      }
      return best;
    };
    const refused = await shortest(refusal);
    const referenced = await shortest(reference);
    expect(refused).toBeLessThanOrEqual(1.5 * referenced + 200);
  });

  it('counts JPG data and the chunks the step drops as nothing towards the limit', () => {
    expect(counted(picture('huge.jpg'))).toEqual({ units: 0, charged: 0 });
    const plain = png({ width: 8, height: 8, colourType: 2 });
    const padded = png({ width: 8, height: 8, colourType: 2, before: [chunk('tEXt', new Uint8Array(10 * 1024 * 1024).fill(97))] });
    expect(counted(padded)).toEqual(counted(plain));
    // A JPG's profile is its units.
    expect(counted(picture('p3.jpg'))!.units).toBeGreaterThan(0);
    expect(counted(picture('p3.jpg'))!.charged).toBe(0);
  });

  it('inflates a passed-through PNG exactly twice: one fflate pass and the strict decompressor', async () => {
    const { tools, counts } = watched();
    const [output] = await run([png({ width: 64, height: 64, colourType: 2 })], {}, () => {}, tools);
    expect(output!.length).toBeGreaterThan(0);
    expect(counts.inflates).toBe(1);
    expect(counts.starts).toBe(1);
    expect(counts.decodes).toBe(0);
  });

  it('throws FileDamaged with its place for a damaged PNG over 64 MiB at the end of the list, before the first picture is decoded', async () => {
    const { tools, counts } = watched();
    const damaged = claimed(6000, 6000, 2, cutShort());
    await expect(run([picture('alpha.png'), picture('screenshot.png'), damaged], {}, () => {}, tools)).rejects.toMatchObject({ name: 'FileDamaged', file: 3 });
    expect(counts.decodes).toBe(0);
  });
});
