// Scan to PDF: one A4 page for each photo of a page, in the order given (add-picture-tools, design decision 4).
//
// "As taken" puts each picture in as Image to PDF does, through picture-pages.ts: a JPG as its own data, without its
// camera details. "Black and white" has the browser decode the picture in the tool worker, turned upright, draws it at
// no more than 300 pixels to the inch of its place on the page, and keeps each point as black or white: black where it
// is clearly darker than the paper around it, so a shadow across the page goes away. That page is stored without loss,
// one bit a point. pdf-lib is imported for its types only.

import type * as PdfLib from '@cantoo/pdf-lib';
import { acceptedValue } from '../../widget/option-values';
import { checkedAtReading, FileDamaged, inflateFrom, isHuge, pngDataFits, pngHeader, pngUnits, readPicture, shownSize, startPngJob, workLimit, type Picture } from '../picture';
import { addPicturePage, place } from '../picture-pages';
import type { PictureDecoder } from '../picture-thumbnail';
import type { CanvasMaker } from '../thumbnail';
import type { DeclaredOutcome, Engine, EngineModule, EngineTools, Inspector } from '../types';
import { zlibDeflate, type Fflate } from '../zlib';

export const loads: EngineModule['loads'] = { read: ['fflate'], job: ['fflate', 'pdflib'] };
export const outcomes: readonly DeclaredOutcome[] = ['too-large'];
export const thumbnails = 'picture';

/** The most pixels a picture may have: the browser decodes it whole, and one far larger can close a phone's tab (the owner's limit for WebP and TIFF, 30 Nov 2026). */
export const maxPixels = 100_000_000;
/** A black and white page's most pixels to the inch. */
export const cleanedPpi = 300;

async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/**
 * Rows of one bit a point, 0 black and 1 white, from RGBA pixels. A point is black when it is under 86 hundredths of the
 * average of the square around it, or far darker than the paper (the lightest tenth of the page), so filled shapes stay
 * filled. Running sums keep the work to a fixed number of steps a point, whatever the picture.
 */
export function blackAndWhite(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const grey = new Uint8Array(width * height);
  const counts = new Uint32Array(256);
  for (let index = 0, at = 0; index < grey.length; index++, at += 4) {
    const value = (rgba[at]! * 77 + rgba[at + 1]! * 151 + rgba[at + 2]! * 28) >> 8;
    grey[index] = value;
    counts[value]!++;
  }
  let paper = 255;
  for (let seen = counts[255]!; seen < grey.length / 10 && paper > 0; seen += counts[paper]!) paper--;
  const dark = paper * 0.35;
  const reach = Math.max(8, Math.round(Math.max(width, height) / 24));
  const rowBytes = (width + 7) >> 3;
  const out = new Uint8Array(rowBytes * height);
  const columns = new Uint32Array(width);
  const change = (row: number, sign: 1 | -1) => {
    const start = row * width;
    for (let x = 0; x < width; x++) columns[x]! += sign * grey[start + x]!;
  };
  for (let row = 0; row < Math.min(reach, height); row++) change(row, 1);
  for (let y = 0; y < height; y++) {
    if (y + reach < height) change(y + reach, 1);
    if (y - reach > 0) change(y - reach - 1, -1);
    const rows = Math.min(height - 1, y + reach) - Math.max(0, y - reach) + 1;
    let sum = 0;
    for (let x = 0; x < Math.min(reach, width); x++) sum += columns[x]!;
    for (let x = 0; x < width; x++) {
      if (x + reach < width) sum += columns[x + reach]!;
      if (x - reach > 0) sum -= columns[x - reach - 1]!;
      const across = Math.min(width - 1, x + reach) - Math.max(0, x - reach) + 1;
      const value = grey[y * width + x]!;
      if (value >= dark && value * 100 * rows * across >= sum * 86) out[y * rowBytes + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return out;
}

type Drawing = { drawImage(image: unknown, x: number, y: number, width: number, height: number): void; fillStyle: unknown; fillRect(x: number, y: number, width: number, height: number): void };

/** One picture as a black and white page: placed as `place` puts the picture, already upright. */
async function addCleanedPage(doc: PdfLib.PDFDocument, pdflib: typeof PdfLib, fflate: Fflate, file: Uint8Array, picture: Picture, decoder: PictureDecoder, canvases: CanvasMaker): Promise<void> {
  const shown = shownSize(picture);
  const placement = place({ ...shown, orientation: 1 });
  const width = Math.max(1, Math.min(shown.width, Math.round((placement.box.width / 72) * cleanedPpi)));
  const height = Math.max(1, Math.min(shown.height, Math.round((placement.box.height / 72) * cleanedPpi)));
  const decoded = await decoder.decode(file, width, height);
  let rgba: Uint8ClampedArray;
  try {
    const { canvas, context } = canvases.create(width, height);
    try {
      const drawing = context as Drawing;
      // See-through parts of a PNG count as paper.
      drawing.fillStyle = '#ffffff';
      drawing.fillRect(0, 0, width, height);
      drawing.drawImage(decoded.image, 0, 0, width, height);
      if (!canvases.pixels) throw new Error('The canvas cannot give its pixels.');
      rgba = canvases.pixels(canvas, 0, 0, width, height);
    } finally {
      canvases.release(canvas);
    }
  } finally {
    decoded.close();
  }
  const image = doc.context.register(
    pdflib.PDFRawStream.of(
      doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'FlateDecode' }),
      zlibDeflate(blackAndWhite(rgba, width, height), fflate),
    ),
  );
  const page = doc.addPage([placement.page.width, placement.page.height]);
  const name = page.node.newXObject('Image', image);
  page.pushOperators(pdflib.pushGraphicsState(), pdflib.concatTransformationMatrix(...placement.matrix), pdflib.drawObject(name), pdflib.popGraphicsState());
}

export const run: Engine<Record<string, unknown>> = async (files, options, onProgress, tools) => {
  if (files.length < 1) throw new Error('Scan to PDF needs at least one picture.');
  const look = acceptedValue('scan-to-pdf', 'look', options.look);
  if (look === undefined) throw new Error('The way the pages should look is not valid.');
  // Every picture's size is checked, and every PNG counted and read, before anything is decoded (bound-png-embedding).
  const pictures = files.map((file, index) => {
    const read = readPicture(file);
    if (read.kind !== 'ok') throw new FileDamaged(index + 1);
    if (read.picture.width * read.picture.height > maxPixels) throw new Error('A picture is too large.');
    return read.picture;
  });
  const { job, reads } = await startPngJob(files, () => need<Fflate>(tools, 'fflate'));
  const pdflib = await need<typeof PdfLib>(tools, 'pdflib');
  const fflate = await need<Fflate>(tools, 'fflate');
  const start = await inflateFrom(tools);
  const doc = await pdflib.PDFDocument.create({ updateMetadata: false });
  for (let index = 0; index < files.length; index++) {
    onProgress({ stage: 'working', unit: 'file', done: index + 1, total: files.length });
    if (look === 'taken') {
      const read = reads[index];
      await addPicturePage(doc, pdflib, fflate, files[index]!, read ? { job, start, read } : undefined);
    } else {
      const [decoder, canvases] = [await need<PictureDecoder>(tools, 'decodePicture'), await need<CanvasMaker>(tools, 'canvas')];
      await addCleanedPage(doc, pdflib, fflate, files[index]!, pictures[index]!, decoder, canvases);
    }
  }
  onProgress({ stage: 'writing', percent: 0 });
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  onProgress({ stage: 'writing', percent: 100 });
  return [bytes];
};

export const inspect: Inspector = async (file, _password, tools) => {
  const read = readPicture(file);
  if (read.kind !== 'ok') return read;
  const pixels = read.picture.width * read.picture.height;
  if (pixels > maxPixels) return { kind: 'too-large', reason: 'pixels', pixels };
  if (read.picture.type === 'png') {
    const header = pngHeader(file);
    if (!header) return { kind: 'damaged' };
    if (pngUnits(header) > workLimit(header.charged)) return { kind: 'too-large', reason: 'work' };
    if (checkedAtReading(header) && !pngDataFits(file, await need<Fflate>(tools, 'fflate'))) return { kind: 'damaged' };
  }
  return { kind: 'ready', pages: 1, ...(isHuge(read.picture) ? { pixels } : {}) };
};
