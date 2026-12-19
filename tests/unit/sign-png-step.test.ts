// Sign PDF on the shared PNG step (bound-png-embedding, task 2.7): pdfLibWork unchanged with the header, a PNG damaged
// only under the walk's new rules failing closed, and no picture pdfLibWork allows ever reaching OverBudget.

import { readdirSync, readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { pngHeader, pngUnits, PngJob } from '../../src/engines/picture';
import { pdfLibWork, pdfLibWorkOf } from '../../src/engines/picture-work';
import { pictureWorkLimit } from '../../src/widget/item-limits';
import { chunk, iccpOf, ihdr, idats, join, palette, png, rows, signature } from './png-image-helpers';

const dirs = ['pictures', 'item-pictures'].map((name) => joinPath(__dirname, '../fixtures', name));
const fixtures = dirs.flatMap((dir) => readdirSync(dir).filter((name) => /\.(png|jpe?g)$/.test(name)).map((name) => [name, new Uint8Array(readFileSync(joinPath(dir, name)))] as const));

describe('pdfLibWorkOf', () => {
  it('gives today’s value on every picture fixture and crafted shape the walk reads', () => {
    const crafted = [
      png({ width: 300, height: 200, colourType: 6 }),
      png({ width: 300, height: 200, colourType: 3, depth: 4, palette: palette(16), raw: rows(300, 200, 3, 4, (x) => x & 15) }),
      png({ width: 300, height: 200, colourType: 0, depth: 16, interlace: 1 }),
      join(signature, ihdr(65_000, 65_000, 1, 0), chunk('IDAT', deflateSync(Buffer.alloc(1000))), chunk('IEND')),
    ];
    for (const [name, bytes] of [...fixtures, ...crafted.map((bytes, index) => [`crafted ${index}`, bytes] as const)]) {
      const header = pngHeader(bytes);
      if (bytes[0] === 0xff) expect(pdfLibWorkOf(bytes, header), name).toBe(pdfLibWork(bytes));
      else if (header) expect(pdfLibWorkOf(bytes, header), name).toBe(pdfLibWork(bytes));
      else expect(pdfLibWorkOf(bytes, header), name).toBeUndefined();
    }
  });

  it('is undefined for a PNG damaged only under the walk’s new rules', () => {
    const data = deflateSync(rows(4, 4, 3, 8, (x) => x));
    const shapes = [
      join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), chunk('PLTE', palette(4)), ...idats(data), chunk('IEND')),
      join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), ...idats(data), chunk('tRNS', new Uint8Array([0])), chunk('IEND')),
      join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), chunk('IDAT', data.subarray(0, 4)), chunk('tEXt', new Uint8Array([97, 0])), chunk('IDAT', data.subarray(4)), chunk('IEND')),
    ];
    for (const bytes of shapes) {
      // The one-argument form, which reads only the IHDR, still counts it; with the header it fails closed.
      expect(pdfLibWork(bytes)).toBeDefined();
      expect(pdfLibWorkOf(bytes, pngHeader(bytes))).toBeUndefined();
    }
  });
});

describe('no picture pdfLibWork allows reaches OverBudget (the proof of decision 4)', () => {
  const kinds: [number, number[]][] = [[0, [1, 2, 4, 8, 16]], [2, [8, 16]], [3, [1, 2, 4, 8]], [4, [8, 16]], [6, [8, 16]]];
  for (const [colourType, depths] of kinds) {
    for (const depth of depths) {
      for (const interlace of [0, 1]) {
        it(`colour type ${colourType}, depth ${depth}${interlace ? ', interlaced' : ''}, with tRNS and the largest profile`, () => {
          // The largest square, then the widest one-row picture, that pdfLibWork allows.
          const make = (width: number, height: number) =>
            join(
              signature,
              ihdr(width, height, depth, colourType, interlace),
              chunk('iCCP', iccpOf(new Uint8Array(3000))),
              ...(colourType === 3 ? [chunk('PLTE', palette(2 ** depth))] : []),
              ...(colourType !== 4 && colourType !== 6 ? [chunk('tRNS', new Uint8Array(colourType === 2 ? 6 : colourType === 3 ? 1 : 2))] : []),
              chunk('IDAT', new Uint8Array([0x78, 0x01, 0])),
              chunk('IEND'),
            );
          const largest = (shape: (side: number) => Uint8Array) => {
            let low = 1;
            let high = 1 << 20;
            while (low < high) {
              const middle = Math.ceil((low + high) / 2);
              const work = pdfLibWorkOf(shape(middle), pngHeader(shape(middle)));
              if (work !== undefined && work <= pictureWorkLimit) low = middle;
              else high = middle - 1;
            }
            return shape(low);
          };
          for (const bytes of [largest((side) => make(side, side)), largest((side) => make(side, 1))]) {
            const header = pngHeader(bytes)!;
            expect(pdfLibWorkOf(bytes, header)).toBeLessThanOrEqual(pictureWorkLimit);
            // As Sign PDF's pictureParts charges it, on the decode path too (a candidate that falls back).
            const job = new PngJob(header.charged);
            job.charge(pngUnits(header, 'decoded'));
            // And with the profile at its 4 MiB most.
            const most = new PngJob(header.charged);
            most.charge(pngUnits({ ...header, profile: 4 * 1024 * 1024 }, 'decoded'));
          }
        });
      }
    }
  }
});
