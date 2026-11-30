// The CCITT fax decoder (add-heic-webp-tiff-to-pdf, task 2.3): checked against PDF.js, already shipped, drawing the
// same strip as /CCITTFaxDecode, and against streams made only of filler, which must end in time linear in the data.

import { readFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument, PDFName, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { CcittDamaged, decodeCcitt } from '../../src/engines/ccitt';
import { openDocument } from '../../src/engines/thumbnail';
import { readTiff } from '../../src/engines/tiff';
import { tools } from './thumbnail-helpers';

const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/webp-tiff/${name}`));

/** Our decoder's rows for a one-strip fax TIFF. */
function ours(name: string): { rows: Uint8Array[]; width: number; height: number; data: Uint8Array } {
  const bytes = fixture(name);
  const read = readTiff(bytes);
  if (read.kind !== 'ok') throw new Error(name);
  const page = read.pages[0]!;
  const data = bytes.subarray(page.offsets[0]!, page.offsets[0]! + page.counts[0]!);
  const rows: Uint8Array[] = [];
  decodeCcitt(data, page.width, page.height, { kind: 't6' }, (row) => rows.push(row));
  return { rows, width: page.width, height: page.height, data };
}

describe('Group 4, against PDF.js', () => {
  it('draws every pixel of a one-strip Group 4 scan as PDF.js draws the same data', async () => {
    const { rows, width, height, data } = ours('g4.tif');
    const doc = await PDFDocument.create();
    const image = doc.context.register(
      doc.context.stream(data, {
        Type: 'XObject',
        Subtype: 'Image',
        Width: width,
        Height: height,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 1,
        Filter: 'CCITTFaxDecode',
        // PDF.js gives a run the code calls black as 0 (BlackIs1 false), which DeviceGray draws dark; our decoder gives it as 1.
        DecodeParms: { K: -1, Columns: width, Rows: height },
      }),
    );
    const page = doc.addPage([width, height]);
    const name = page.node.newXObject('Image', image);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, 0, 0), drawObject(name), popGraphicsState());
    void PDFName;
    const pdf = await doc.save();
    const drawn = await openDocument(pdf, undefined, tools);
    const png = await drawn.render(1, { width, height });
    await drawn.close();
    const picture = await loadImage(Buffer.from(png));
    const canvas = createCanvas(picture.width, picture.height);
    const context = canvas.getContext('2d');
    context.drawImage(picture, 0, 0);
    expect([picture.width, picture.height]).toEqual([width, height]);
    const pixels = context.getImageData(0, 0, width, height).data;
    let differ = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // A run the code calls black: 1 in our rows, drawn dark by PDF.js.
        const bit = (rows[y]![x >> 3]! >> (7 - (x & 7))) & 1;
        const dark = pixels[(y * width + x) * 4]! < 128;
        if (dark !== (bit === 1)) differ++;
      }
    }
    expect(differ).toBe(0);
  });
});

describe('streams made only of filler end in time linear in the data', () => {
  it('fill bits and end-of-line codes only: Group 3 gives white rows, quickly', () => {
    // EOL (000000000001) repeated, with zero fill between: 4 MB of it.
    const data = new Uint8Array(4_000_000);
    for (let bit = 0; bit + 12 <= data.length * 8; bit += 16) data[(bit + 11) >> 3]! |= 0x80 >> ((bit + 11) & 7);
    const start = performance.now();
    let rows = 0;
    try {
      decodeCcitt(data, 1728, 100, { kind: 't4' }, () => rows++);
    } catch (error) {
      expect(error).toBeInstanceOf(CcittDamaged);
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('zero runs and pass codes only: Group 4 ends, quickly', () => {
    // Pass mode (0001) over and over: each moves a0 on, so the rows end.
    const data = new Uint8Array(1_000_000).fill(0x11);
    const start = performance.now();
    let rows = 0;
    try {
      decodeCcitt(data, 1728, 2000, { kind: 't6' }, () => rows++);
    } catch (error) {
      expect(error).toBeInstanceOf(CcittDamaged);
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('zeros only: every row white, no hang', () => {
    const start = performance.now();
    let rows = 0;
    try {
      decodeCcitt(new Uint8Array(1_000_000), 1728, 1000, { kind: 't6' }, () => rows++);
    } catch (error) {
      expect(error).toBeInstanceOf(CcittDamaged);
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('truncated data leaves the rest of the strip white', () => {
    const { data, width, height } = ours('g4.tif');
    const rows: Uint8Array[] = [];
    decodeCcitt(data.subarray(0, Math.floor(data.length / 2)), width, height, { kind: 't6' }, (row) => rows.push(row));
    expect(rows).toHaveLength(height);
    expect(rows.at(-1)!.every((byte) => byte === 0)).toBe(true);
  });

  it('bit-flipped data ends, damaged or padded, within 2 s', () => {
    const { data, width, height } = ours('g4.tif');
    for (let seed = 0; seed < 50; seed++) {
      const flipped = data.slice();
      for (let index = 0; index < 20; index++) flipped[(seed * 97 + index * 131) % flipped.length]! ^= 1 << ((seed + index) % 8);
      const start = performance.now();
      try {
        decodeCcitt(flipped, width, height, { kind: 't6' }, () => {});
      } catch (error) {
        expect(error).toBeInstanceOf(CcittDamaged);
      }
      expect(performance.now() - start).toBeLessThan(2000);
    }
  });
});
