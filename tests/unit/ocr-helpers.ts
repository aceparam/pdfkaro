// Shared by the OCR tests: Tesseract and its language data from disk, as the worker gives them, and scans made from
// real pages: a page drawn by PDF.js becomes one picture on a page of a new file, with no text.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { OcrTools, TesseractCore } from '../../src/engines/ocr';
import { openDocument } from '../../src/engines/thumbnail';
import * as pdflib from '../../src/workers/pdflib';
import { tools as drawingTools } from './thumbnail-helpers';

const nodeRequire = createRequire(import.meta.url);

/** `tools.ocr` in Node. `asked` records each part asked for, in order. */
export function ocrFromDisk(asked: string[] = []): OcrTools {
  return {
    core: async () => {
      asked.push('core');
      const make = nodeRequire('tesseract.js-core/tesseract-core-simd-lstm.js') as (options: object) => Promise<TesseractCore>;
      return make({ print: () => {}, printErr: () => {} });
    },
    data: async (language) => {
      asked.push(language);
      return new Uint8Array(gunzipSync(readFileSync(nodeRequire.resolve(`@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`))));
    },
  };
}

export type ScanPage = {
  /** The page's words as real text on it too, for a page OCR must leave alone. */
  text?: string;
  /** The picture's turn on the page, clockwise, with no /Rotate to say so: the page then shows its words on their side. */
  side?: 0 | 90 | 180 | 270;
  /** The page's own /Rotate. */
  rotate?: 0 | 90 | 180 | 270;
  /** The words are crooked by this many degrees. */
  crooked?: number;
  /** The page's bottom left corner. */
  origin?: [number, number];
  /** Left blank. */
  blank?: boolean;
};

/** A file whose pages are pictures of page `from` of a real file, each laid out as `pages` says. No page has text unless it says so. */
export async function scanOf(source: Uint8Array, from: number, pages: ScanPage[], pixelsPerInch = 200): Promise<Uint8Array> {
  const opened = await openDocument(source.slice(), undefined, drawingTools);
  const drawn = await opened.draw(from, { scale: pixelsPerInch / 72, maxPixels: 20_000_000, format: 'png' });
  await opened.close();
  const image = await loadImage(Buffer.from(drawn.bytes));
  const doc = await pdflib.PDFDocument.create({ updateMetadata: false });
  for (const page of pages) {
    const turned = page.side === 90 || page.side === 270;
    const canvas = createCanvas(turned ? drawn.height : drawn.width, turned ? drawn.width : drawn.height);
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!page.blank) {
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((((page.side ?? 0) + (page.crooked ?? 0)) * Math.PI) / 180);
      context.drawImage(image, -drawn.width / 2, -drawn.height / 2);
    }
    const picture = await doc.embedPng(new Uint8Array(canvas.toBuffer('image/png')));
    const width = (canvas.width * 72) / pixelsPerInch;
    const height = (canvas.height * 72) / pixelsPerInch;
    const [x, y] = page.origin ?? [0, 0];
    const made = doc.addPage([width, height]);
    made.setMediaBox(x, y, width, height);
    if (page.rotate) made.setRotation(pdflib.degrees(page.rotate));
    made.drawImage(picture, { x, y, width, height });
    if (page.text) made.drawText(page.text, { x: x + 20, y: y + 20, size: 8 });
  }
  return doc.save();
}
