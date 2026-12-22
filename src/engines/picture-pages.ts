// The page-building steps for pictures: where a picture sits on its A4 page
// (`place`), and how one JPG or PNG becomes one page of a pdf-lib document
// (`addPicturePage`). Moved out of Image to PDF's engine unchanged, so a
// second picture tool can share them without importing another engine.
//
// pdf-lib is imported for its types only: every value comes from the pdf-lib
// module the engine was given (`tools.pdflib()`), so this file stays small.
//
// A JPG goes in as its own compressed data, rebuilt from the parts needed to
// draw it, so it is not compressed again and its details are left out. A PNG
// goes in through the shared PNG step (picture.ts's `pngImage`): as stored when it
// reads strictly, else decoded by pdf-lib and stored without loss. Only the colour
// data of a colour profile is kept.

import type * as PdfLib from '@cantoo/pdf-lib';
import { jpegForPdf, orientedMatrix, pngImage, pngProfile, profileColourOnly, readPicture, shownSize, type DataRead, type Matrix, type Orientation, type PngJob } from './picture';
import type { InflateStart } from './types';
import { zlibDeflate, type Fflate } from './zlib';

/** An A4 page, upright, in points. */
export const a4 = { width: 595.28, height: 841.89 } as const;

/** Points per pixel at 96 pixels to the inch: a picture is never drawn larger than this. */
export const pointsPerPixel = 0.75;

export type Placement = {
  /** The page's size in points: A4 upright, or on its side for a wider picture. */
  page: { width: number; height: number };
  /** The box the picture fills, as shown, centred on the page. */
  box: { x: number; y: number; width: number; height: number };
  /** The `cm` matrix that maps the stored picture's unit square onto the box, turned and mirrored by the camera turn. */
  matrix: Matrix;
};

/**
 * Where a picture of `width` by `height` pixels, as stored, sits on its page.
 * The page is A4, on its side when the picture as shown is wider than tall; the
 * picture is centred, as large as fits, but never larger than its own size at
 * 96 pixels to the inch.
 */
export function place(picture: { width: number; height: number; orientation: Orientation }): Placement {
  const shown = shownSize(picture);
  const page = shown.width > shown.height ? { width: a4.height, height: a4.width } : { width: a4.width, height: a4.height };
  const natural = { width: shown.width * pointsPerPixel, height: shown.height * pointsPerPixel };
  const scale = Math.min(1, page.width / natural.width, page.height / natural.height);
  const w = natural.width * scale;
  const h = natural.height * scale;
  const x = (page.width - w) / 2;
  const y = (page.height - h) / 2;
  const box = { x, y, width: w, height: h };
  return { page, box, matrix: orientedMatrix(picture.orientation, box) };
}

const alternateFor: Record<number, string> = { 1: 'DeviceGray', 3: 'DeviceRGB', 4: 'DeviceCMYK' };

/** What a PNG page needs from its job (bound-png-embedding): the job's budgets, the browser's decompressor, and this file's data read. */
export type PngPageJob = { job: PngJob; start: InflateStart | undefined; read: DataRead };

/**
 * Adds one A4 page to `doc` holding the JPG or PNG `file`, placed by `place`:
 * a JPG as its own data; a PNG through the shared PNG step (`pngImage`), passed
 * through as stored or decoded and packed within the job's budgets, `png` giving
 * that step what the engine read and counted before the first page; with only the
 * colour data of a colour profile kept, packed at level 1 by our own writer.
 * Throws when the picture cannot be read.
 */
export async function addPicturePage(doc: PdfLib.PDFDocument, pdflib: typeof PdfLib, fflate: Fflate, file: Uint8Array, png?: PngPageJob): Promise<void> {
  const { PDFName } = pdflib;
  const read = readPicture(file);
  if (read.kind !== 'ok') throw new Error('A picture cannot be read.');
  const picture = read.picture;
  const placement = place(picture);
  let profile: Uint8Array | undefined;
  let components: number;
  let stream: PdfLib.PDFRawStream;
  let indexed = false;
  if (picture.type === 'jpeg') {
    const cleaned = jpegForPdf(file);
    if (!cleaned) throw new Error('A picture cannot be read.');
    const image = await doc.embedJpg(cleaned.bytes);
    if (image.width !== picture.width || image.height !== picture.height) throw new Error('A picture is not the size its header says.');
    profile = cleaned.profile;
    components = picture.components;
    drawOn(doc, pdflib, placement, image.ref);
    // Writes the image's dictionary now.
    await image.embed();
    stream = doc.context.lookup(image.ref) as PdfLib.PDFRawStream;
    // pdf-lib writes inverted values for every CMYK JPG; without an Adobe segment its values are not inverted.
    if (components === 4 && !cleaned.adobe) stream.dict.delete(PDFName.of('Decode'));
  } else {
    if (!png) throw new Error('A picture cannot be read.');
    // The image's reference is made before its page, as pdf-lib's embedPng made it, so a decoded picture's file is as before.
    const ref = doc.context.nextRef();
    drawOn(doc, pdflib, placement, ref);
    const image = await pngImage(doc.context, file, { lib: pdflib, fflate, start: png.start, job: png.job, read: png.read, ref });
    if (image.width !== picture.width || image.height !== picture.height) throw new Error('A picture is not the size its header says.');
    stream = doc.context.lookup(ref) as PdfLib.PDFRawStream;
    indexed = image.indexed;
    // A passed-through grey PNG stays grey, with no profile, as before; a colour one keeps an RGB profile.
    profile = image.colours === 3 ? pngProfile(file, fflate) : undefined;
    components = 3;
  }
  const colourOnly = profile ? profileColourOnly(profile) : undefined;
  if (colourOnly) {
    // Packed at level 1 by our own writer, never by pdf-lib (design decision 7); its inflated size is in the job's units.
    const profileRef = doc.context.register(pdflib.PDFRawStream.of(doc.context.obj({ N: components, Alternate: alternateFor[components]!, Filter: 'FlateDecode' }), zlibDeflate(colourOnly, fflate)));
    const iccBased = doc.context.obj([PDFName.of('ICCBased'), profileRef]);
    const space = stream.dict.get(PDFName.of('ColorSpace'));
    // A passed-through palette keeps its palette, on the profile as its base.
    if (indexed && space instanceof pdflib.PDFArray) space.set(1, iccBased);
    else stream.dict.set(PDFName.of('ColorSpace'), iccBased);
  }
}

/** Adds the picture's page and draws the image `ref` in its box. */
function drawOn(doc: PdfLib.PDFDocument, pdflib: typeof PdfLib, placement: Placement, ref: PdfLib.PDFRef): void {
  const page = doc.addPage([placement.page.width, placement.page.height]);
  const name = page.node.newXObject('Image', ref);
  page.pushOperators(pdflib.pushGraphicsState(), pdflib.concatTransformationMatrix(...placement.matrix), pdflib.drawObject(name), pdflib.popGraphicsState());
}
