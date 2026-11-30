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
// is decoded by pdf-lib and stored without loss; only its pixels go in. Only
// the colour data of a colour profile is kept.

import type * as PdfLib from '@cantoo/pdf-lib';
import { jpegForPdf, orientedMatrix, pngDataFits, pngForPdf, pngProfile, profileColourOnly, readPicture, shownSize, type Matrix, type Orientation } from './picture';
import type { InflateClass } from './zlib';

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

/**
 * Adds one A4 page to `doc` holding the JPG or PNG `file`, placed by `place`:
 * a JPG as its own data, a PNG stored without loss, with only the colour data
 * of a colour profile kept. Throws when the picture cannot be read.
 */
export async function addPicturePage(doc: PdfLib.PDFDocument, pdflib: typeof PdfLib, fflate: { Inflate: InflateClass }, file: Uint8Array): Promise<void> {
  const { PDFName, pushGraphicsState, concatTransformationMatrix, drawObject, popGraphicsState } = pdflib;
  const read = readPicture(file);
  if (read.kind !== 'ok') throw new Error('A picture cannot be read.');
  const picture = read.picture;
  let image: PdfLib.PDFImage;
  let profile: Uint8Array | undefined;
  let components: number;
  let adobe = true;
  if (picture.type === 'jpeg') {
    const cleaned = jpegForPdf(file);
    if (!cleaned) throw new Error('A picture cannot be read.');
    image = await doc.embedJpg(cleaned.bytes);
    profile = cleaned.profile;
    components = picture.components;
    adobe = cleaned.adobe;
  } else {
    // Its image data must inflate to no more than its header says, and only the chunks needed to draw it reach pdf-lib.
    const forPdf = pngDataFits(file, fflate) ? pngForPdf(file) : undefined;
    if (!forPdf) throw new Error('A picture cannot be read.');
    image = await doc.embedPng(forPdf);
    // pdf-lib stores every PNG as RGB, so only an RGB profile fits.
    profile = pngProfile(file, fflate);
    components = 3;
  }
  if (image.width !== picture.width || image.height !== picture.height) throw new Error('A picture is not the size its header says.');
  const placement = place(picture);
  const page = doc.addPage([placement.page.width, placement.page.height]);
  const name = page.node.newXObject('Image', image.ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...placement.matrix), drawObject(name), popGraphicsState());
  // Writes the image's dictionary now, and lets go of a PNG's decoded pixels before the next picture.
  await image.embed();
  const stream = doc.context.lookup(image.ref) as PdfLib.PDFRawStream;
  // pdf-lib writes inverted values for every CMYK JPG; without an Adobe segment its values are not inverted.
  if (components === 4 && !adobe) stream.dict.delete(PDFName.of('Decode'));
  const colourOnly = profile ? profileColourOnly(profile) : undefined;
  if (colourOnly) {
    const profileRef = doc.context.register(doc.context.flateStream(colourOnly, { N: components, Alternate: alternateFor[components]! }));
    stream.dict.set(PDFName.of('ColorSpace'), doc.context.obj([PDFName.of('ICCBased'), profileRef]));
  }
}
