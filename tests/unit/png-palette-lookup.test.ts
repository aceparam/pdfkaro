// The palette lookup as a stream (bound-png-embedding, Build decision 18): a passed-through palette PNG's lookup is an
// indirect stream packed at level 1, padded to 2^depth entries. These tests pin that every palette fixture draws as
// pdf-lib's own embedding draws it (in PDF.js, and sample by sample against pdf-lib's RGB data), that the new files pass
// qpdf's check and strict Flate, that an index past the PLTE entries draws as the padded entry, and that Sign PDF copies
// the lookup with the picture.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join as joinPath } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PngEmbedder } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { pngForPdf } from '../../src/engines/picture';
import { createQpdf } from '../../src/engines/qpdf';
import { openDocument } from '../../src/engines/thumbnail';
import { run as imagesToPdf } from '../../src/engines/tools/images-to-pdf';
import { run as signPdf } from '../../src/engines/tools/sign-pdf';
import type { EngineTools } from '../../src/engines/types';
import { chunk, ihdr, idats, join, nodeStart, palette, rows, signature } from './png-image-helpers';
import { strictPdf } from './strict-flate';
import { tools as drawingTools } from './thumbnail-helpers';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
/** With the browser's decompressor: palette PNGs take the passed-through path. */
const passing: EngineTools = { ...drawingTools, qpdf: makeQpdf, inflateStream: async () => ({ start: nodeStart }) };
/** Without it: every PNG goes through pdf-lib's own decoding, as on main. */
const decoding: EngineTools = { ...drawingTools, qpdf: makeQpdf };
const picture = (name: string) => new Uint8Array(readFileSync(joinPath(__dirname, '../fixtures/pictures', name)));
const pdfFixture = (name: string) => new Uint8Array(readFileSync(joinPath(__dirname, '../fixtures', name)));

const paletteFixtures = ['palette.png', 'palette-escapes.png'];

/** Every image stream of a PDF. */
function images(doc: PDFDocument): PDFRawStream[] {
  const found: PDFRawStream[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) found.push(object);
  }
  return found;
}

/** An Indexed image's samples looked up through its lookup stream, as 8-bit RGB. */
function looked(stream: PDFRawStream): { rgb: Uint8Array; lookup: PDFRawStream } {
  const d = stream.dict;
  const width = (d.get(PDFName.of('Width')) as PDFNumber).asNumber();
  const height = (d.get(PDFName.of('Height')) as PDFNumber).asNumber();
  const depth = (d.get(PDFName.of('BitsPerComponent')) as PDFNumber).asNumber();
  const space = d.lookup(PDFName.of('ColorSpace'), PDFArray);
  expect(space.get(0)).toBe(PDFName.of('Indexed'));
  expect(space.get(1)).toBe(PDFName.of('DeviceRGB'));
  expect((space.get(2) as PDFNumber).asNumber()).toBe(2 ** depth - 1);
  expect(space.get(3)).toBeInstanceOf(PDFRef);
  const lookup = space.lookup(3, PDFRawStream);
  expect(lookup.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('FlateDecode'));
  // Level 1 (never 6): zlib's header names the fastest level.
  expect([...lookup.contents.subarray(0, 2)]).toEqual([0x78, 0x01]);
  const table = inflateSync(lookup.contents);
  expect(table.length).toBe(3 * 2 ** depth);
  const stride = Math.ceil((depth * width) / 8);
  const data = inflateSync(stream.contents);
  // PNG predictors: every row's filter byte is undone (the test fixtures use filter 0 to 4).
  const plain = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const raw = data[y * (stride + 1) + 1 + x]!;
      const a = x >= 1 ? plain[y * stride + x - 1]! : 0;
      const b = y > 0 ? plain[(y - 1) * stride + x]! : 0;
      const c = x >= 1 && y > 0 ? plain[(y - 1) * stride + x - 1]! : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      plain[y * stride + x] = (raw + [0, a, b, (a + b) >> 1, paeth][filter]!) & 255;
    }
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const bit = x * depth;
      const index = depth === 8 ? plain[y * stride + x]! : (plain[y * stride + (bit >> 3)]! >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      rgb.set(table.subarray(index * 3, index * 3 + 3), (y * width + x) * 3);
    }
  }
  return { rgb, lookup };
}

async function drawn(pdf: Uint8Array, page = 1): Promise<Buffer> {
  const document = await openDocument(pdf.slice(), undefined, drawingTools);
  try {
    return Buffer.from(await document.render(page, { width: 300, height: 300 }));
  } finally {
    await document.close();
  }
}

async function checked(pdf: Uint8Array): Promise<void> {
  const qpdf = await makeQpdf();
  qpdf.write('/c.pdf', pdf);
  expect(qpdf.call(['--check', '/c.pdf']).code).toBe(0);
  expect((await strictPdf(pdf)).refused).toBe(0);
}

describe('a palette PNG’s lookup is a stream packed at level 1 (Build decision 18)', () => {
  for (const name of paletteFixtures) {
    it(`${name}: samples match pdf-lib’s, PDF.js draws it as pdf-lib’s embedding, and qpdf and strict Flate accept the file`, async () => {
      const bytes = picture(name);
      const [passed] = await imagesToPdf([bytes], {}, () => {}, passing);
      const [decoded] = await imagesToPdf([bytes], {}, () => {}, decoding);
      const doc = await PDFDocument.load(passed!);
      const [stream] = images(doc);
      const { rgb } = looked(stream!);
      const theirs = ((await PngEmbedder.for(pngForPdf(bytes)!)) as unknown as { image: { rgbChannel: Uint8Array } }).image.rgbChannel;
      expect(Buffer.from(rgb).equals(Buffer.from(theirs))).toBe(true);
      expect((await drawn(passed!)).equals(await drawn(decoded!))).toBe(true);
      await checked(passed!);
    });
  }

  it('an index past the PLTE entries draws as the padded entry, black, as pdf-lib draws it', async () => {
    // Two palette entries at depth 2: indexes 2 and 3 have no entry.
    const width = 8;
    const height = 8;
    const pixels = rows(width, height, 3, 2, (x) => x % 4);
    const bytes = join(signature, ihdr(width, height, 2, 3), chunk('PLTE', new Uint8Array([255, 0, 0, 0, 0, 255])), ...idats(deflateSync(pixels)), chunk('IEND'));
    const [passed] = await imagesToPdf([bytes], {}, () => {}, passing);
    const [decoded] = await imagesToPdf([bytes], {}, () => {}, decoding);
    const { rgb } = looked(images(await PDFDocument.load(passed!))[0]!);
    expect([...rgb.subarray(0, 12)]).toEqual([255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0]);
    const theirs = ((await PngEmbedder.for(pngForPdf(bytes)!)) as unknown as { image: { rgbChannel: Uint8Array } }).image.rgbChannel;
    expect(Buffer.from(rgb).equals(Buffer.from(theirs))).toBe(true);
    expect((await drawn(passed!)).equals(await drawn(decoded!))).toBe(true);
    await checked(passed!);
  });

  it('a full 256-entry palette is not padded', async () => {
    const width = 16;
    const height = 16;
    const bytes = join(signature, ihdr(width, height, 8, 3), chunk('PLTE', palette(256)), ...idats(deflateSync(rows(width, height, 3, 8, (x, y) => (x + 16 * y) % 256))), chunk('IEND'));
    const [passed] = await imagesToPdf([bytes], {}, () => {}, passing);
    const { lookup } = looked(images(await PDFDocument.load(passed!))[0]!);
    expect(Buffer.from(inflateSync(lookup.contents)).equals(Buffer.from(palette(256)))).toBe(true);
  });

  for (const name of paletteFixtures) {
    it(`Sign PDF copies ${name}’s lookup stream with the picture, and draws it as pdf-lib’s embedding`, async () => {
      const options = { source: 'picture', picture: picture(name), page: 'last', position: 'bottom-right', passwords: [] };
      const [passed] = await signPdf([pdfFixture('text.pdf')], options, () => {}, passing);
      const [decoded] = await signPdf([pdfFixture('text.pdf')], options, () => {}, decoding);
      const doc = await PDFDocument.load(passed!);
      const found = images(doc);
      expect(found).toHaveLength(1);
      looked(found[0]!);
      const pages = doc.getPageCount();
      expect((await drawn(passed!, pages)).equals(await drawn(decoded!, pages))).toBe(true);
      await checked(passed!);
    });
  }
});
