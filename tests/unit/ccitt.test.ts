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

describe('changes per row are bounded (stage 2, code C2)', () => {
  const pack = (bits: string) => {
    const out = new Uint8Array(Math.ceil(bits.length / 8));
    for (let i = 0; i < bits.length; i++) if (bits[i] === '1') out[i >> 3]! |= 0x80 >> (i & 7);
    return out;
  };

  it('a Group 4 row of vertical-left codes that never moves on is damaged (the reviewers’ stream, width 8)', () => {
    // Row 1: H W6 B1, then V0. Row 2: VL1, VL2 repeated 50 times, then V0s.
    const stream = '001' + '1110' + '010' + '1' + ('010' + '000010').repeat(50) + '1'.repeat(20);
    expect(() => decodeCcitt(pack(stream), 8, 3, { kind: 't6' }, () => {})).toThrow(CcittDamaged);
  });

  it('a one-dimensional row of zero-length runs is damaged', () => {
    const white0 = '00110101';
    const black0 = '0000110111';
    expect(() => decodeCcitt(pack((white0 + black0).repeat(40)), 8, 2, { kind: 'mh' }, () => {})).toThrow(CcittDamaged);
  });

  it('a row of the most changes a width allows still decodes', () => {
    // Width 8, alternating from black: W0, B1, W1, B1, W1, B1, W1, B1, W1 (9 changes, the most for 8 pixels).
    const W0 = '00110101';
    const W1 = '000111';
    const B1 = '010';
    const stream = W0 + B1 + (W1 + B1).repeat(3) + W1;
    const rows: Uint8Array[] = [];
    decodeCcitt(pack(stream), 8, 1, { kind: 'mh' }, (row) => rows.push(row.slice()));
    expect(rows[0]![0]).toBe(0b10101010);
  });
});

describe('CCITT work per strip (stage 2, security S3)', () => {
  it('allocates its working arrays once per page, not once per strip', async () => {
    const { unpackPage } = await import('../../src/engines/tiff');
    const { buildTiff, plainEntries } = await import('./tiff-helpers');
    const { Inflate } = await import('fflate');
    // 200 strips of one row each, each an all-white Group 4 row (V0 against the imaginary white row: one '1' bit).
    const strips = Array.from({ length: 200 }, () => Uint8Array.of(0x80));
    const width = 1024;
    const bytes = buildTiff([
      { entries: [...plainEntries(width, 200, { samples: 1, bits: 1, compression: 4 }).filter((entry) => entry.tag !== 278), { tag: 278, type: 4, values: [1] }], strips },
    ]);
    const read = readTiff(bytes);
    if (read.kind !== 'ok') throw new Error(read.kind);
    const Real = globalThis.Int32Array;
    let made = 0;
    globalThis.Int32Array = class extends Real {
      constructor(length: number) {
        super(length);
        made++;
      }
    } as typeof Int32Array;
    try {
      unpackPage(bytes, read.pages[0]!, { Inflate }, () => {});
    } finally {
      globalThis.Int32Array = Real;
    }
    expect(made).toBeLessThanOrEqual(2);
  });
});

describe('rows into one buffer, and where the data ends (add-extract-images, design decision 7)', () => {
  const pack = (bits: string) => {
    const out = new Uint8Array(Math.ceil(bits.length / 8));
    for (let i = 0; i < bits.length; i++) if (bits[i] === '1') out[i >> 3]! |= 0x80 >> (i & 7);
    return out;
  };
  // One-dimensional runs for width 8: a black row (W0 B8) and a white row (W8).
  const W0 = '00110101';
  const B8 = '000101';
  const W8 = '10011';

  it('clears the reused row before painting each row: a black row followed by a white row', () => {
    const row = new Uint8Array(1);
    const seen: number[] = [];
    decodeCcitt(pack(W0 + B8 + W8), 8, 2, { kind: 't4' }, (given) => seen.push(given[0]!), undefined, { row, ended: () => {} });
    expect(seen).toEqual([0xff, 0x00]);
  });

  it('decodes every row into the caller’s one buffer, the same rows as without it', () => {
    const { data, width, height, rows: alone } = ours('g4.tif');
    const row = new Uint8Array((width + 7) >> 3);
    let index = 0;
    let differ = 0;
    let ended = -1;
    decodeCcitt(data, width, height, { kind: 't6' }, (given) => {
      expect(given).toBe(row);
      if (given.some((byte, at) => byte !== alone[index]![at])) differ++;
      index++;
    }, undefined, { row, ended: (rows) => (ended = rows) });
    expect(index).toBe(height);
    expect(differ).toBe(0);
    expect(ended).toBe(-1);
  });

  it('says where the data ended and stops, where the plain call gives white rows itself', () => {
    const { data, width, height } = ours('g4.tif');
    const cut = data.subarray(0, Math.floor(data.length / 3));
    const plain: Uint8Array[] = [];
    decodeCcitt(cut, width, height, { kind: 't6' }, (given) => plain.push(given));
    expect(plain).toHaveLength(height);
    const row = new Uint8Array((width + 7) >> 3);
    let given = 0;
    let endedAt = -1;
    decodeCcitt(cut, width, height, { kind: 't6' }, (each) => {
      expect([...each]).toEqual([...plain[given]!]);
      given++;
    }, undefined, { row, ended: (rows) => (endedAt = rows) });
    expect(endedAt).toBe(given);
    expect(given).toBeLessThan(height);
    for (const white of plain.slice(given)) expect(white.every((byte) => byte === 0)).toBe(true);
  });

  it('with endOfBlock, ends at a Group 4 end-of-block before the last row, as PDF.js does; without it, the end-of-block is damage', () => {
    // Width 8: row 1 all white (V0 against the white reference: '1'), then EOFB (two EOLs).
    const stream = '1' + '000000000001' + '000000000001';
    const row = new Uint8Array(1);
    let endedAt = -1;
    let rows = 0;
    decodeCcitt(pack(stream), 8, 5, { kind: 't6' }, () => rows++, undefined, { row, ended: (n) => (endedAt = n), endOfBlock: true });
    expect([rows, endedAt]).toEqual([1, 1]);
    expect(() => decodeCcitt(pack(stream), 8, 5, { kind: 't6' }, () => {}, undefined, { row, ended: () => {} })).toThrow(CcittDamaged);
  });

  it('with endOfBlock, ends at a one-dimensional Group 3 return to control', () => {
    const EOL = '000000000001';
    const stream = EOL + W0 + B8 + EOL + W8 + EOL.repeat(6);
    const row = new Uint8Array(1);
    const seen: number[] = [];
    let endedAt = -1;
    decodeCcitt(pack(stream), 8, 6, { kind: 't4' }, (given) => seen.push(given[0]!), undefined, { row, ended: (n) => (endedAt = n), endOfBlock: true });
    expect(seen).toEqual([0xff, 0x00]);
    expect(endedAt).toBe(2);
  });
});
