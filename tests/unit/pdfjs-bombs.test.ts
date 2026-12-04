// The crafted files of pdfjs-bombs.ts are well-formed PDFs: each, built small, opens in qpdf with no damage found and
// in PDF.js, which finds every page. The tests of PDF.js's bounds build them large (thumbnail-cap.test.ts).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { qpdfTools } from './content-helpers';
import type { Qpdf } from '../../src/engines/qpdf';
import * as bombs from './pdfjs-bombs';

const ttf = new Uint8Array(readFileSync(require.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')));

const shapes: [string, () => Promise<Uint8Array>, number][] = [
  ['page drawing', () => bombs.onePage(bombs.pageDrawing(1000)), 1],
  ['widget drawing', () => bombs.onePage(bombs.widgetDrawing(1000)), 1],
  ['picture data', () => bombs.onePage(bombs.pictureData(10, 10, 300)), 1],
  ['shared names', () => bombs.onePage(bombs.sharedNames(5, 100)), 1],
  ['field walk names', () => bombs.onePage(bombs.fieldWalkNames(5, 100)), 1],
  ['sampled function', () => bombs.onePage(bombs.sampledFunction(4)), 1],
  ['form drawn many times', () => bombs.onePage(bombs.formDrawnMany(10)), 1],
  ['short instructions', () => bombs.onePage(bombs.shortInstructions(600)), 1],
  ['grey operators', () => bombs.onePage(bombs.greyOperators(100)), 1],
  ['forms', () => bombs.onePage(bombs.forms(3, 100)), 1],
  ['grey pictures', () => bombs.onePage(bombs.greyPictures(2, 16)), 1],
  ['picture masks', () => bombs.onePage(bombs.pictureMasks(2, 16)), 1],
  ['patch mesh', () => bombs.onePage(bombs.patchMesh(8)), 1],
  ['patch mesh ending inside a patch', () => bombs.onePage(bombs.patchMesh(8, true)), 1],
  ['nested dictionaries', () => bombs.onePage(bombs.nestedDictionaries(10)), 1],
  ['nested numbers', () => bombs.onePage(bombs.nestedNumbers(10)), 1],
  ['long string', () => bombs.onePage(bombs.longString(100)), 1],
  ['long hex string', () => bombs.onePage(bombs.longHexString(100)), 1],
  ['long name', () => bombs.onePage(bombs.longName(100)), 1],
  ['object-stream page dictionary', () => bombs.onePage(bombs.objectStreamPage(10)), 1],
  ['padded object-stream page dictionary', () => bombs.paddedObjectStreamPage(10, 0.01), 1],
  ['negative width', () => bombs.onePage(bombs.badSize('negative-width', 1000)), 1],
  ['infinite width (10⁴⁰⁰)', () => bombs.onePage(bombs.badSize('infinite-width', 1000)), 1],
  ['infinite soft mask (10⁴⁰⁰)', () => bombs.onePage(bombs.badSize('infinite-mask', 1000)), 1],
  ['not-a-number function size', () => bombs.onePage(bombs.badSize('nan-function', 1000)), 1],
  ['character maps', () => bombs.onePage(bombs.characterMaps(2, 100)), 1],
  ['single character map entries', () => bombs.onePage(bombs.singleCharacterMap(250)), 1],
  ['PostScript program', () => bombs.onePage(bombs.postScript(0.001)), 1],
  ['annotations in one object stream (Square)', () => bombs.onePage(bombs.annotations(20)), 1],
  ['annotations in one object stream (Widget)', () => bombs.onePage(bombs.annotations(20, 'Widget')), 1],
  ['text through a form', () => bombs.onePage(bombs.textThroughForm(10)), 1],
  ['JPEG 2000 header', () => bombs.onePage(bombs.headerPicture('jpx', 200)), 1],
  ['JBIG2 page header', () => bombs.onePage(bombs.headerPicture('jbig2-page', 200)), 1],
  ['JBIG2 symbol dictionary', () => bombs.onePage(bombs.headerPicture('jbig2-symbols')), 1],
  ['fax size', () => bombs.onePage(bombs.headerPicture('ccitt', 200)), 1],
  ['JPEG form', () => bombs.onePage(bombs.jpegForm(64)), 1],
  ['JPEG font file', () => bombs.onePage(bombs.jpegFont(64)), 1],
  ['JPEG picture frame', () => bombs.onePage(bombs.jpegPictureFrame(8, 8, 64, 64)), 1],
  ['photos', () => bombs.onePage(bombs.photos([bombs.emptyJpeg(16, 16), bombs.emptyJpeg(16, 16)], 16, 16)), 1],
  ['many-glyph TrueType', () => bombs.onePage(bombs.trueTypePage(bombs.manyGlyphsTrueType())), 1],
  ['page dictionaries', () => bombs.pageDictionaries(4, 10), 4],
  ['page annotations', () => bombs.pageAnnotations(3, 10), 3],
  ['shared fonts', () => bombs.sharedFonts(3, 2, ttf), 2],
  ['Type 3 pages', () => bombs.type3Pages(2, 10), 2],
  ['sampled function pages', () => bombs.sampledFunctionPages(2, 64), 2],
  ['cross-reference entries', () => bombs.crossReferenceEntries(1000), 1],
  ['three pages', () => bombs.threePages(bombs.pageDrawing(1000)), 3],
  ['three pages, object-stream page 2', () => bombs.threePages(bombs.objectStreamPage(10)), 3],
  ['three croppable pages', () => bombs.threeCroppable(bombs.pageDrawing(1000)), 3],
];

async function qpdfRun(file: Uint8Array, args: string[]) {
  const qpdf = (await qpdfTools.qpdf!()) as Qpdf;
  qpdf.write('/in.pdf', file);
  return qpdf.call(args);
}

describe('the crafted files', () => {
  it.each(shapes)('%s opens in qpdf and PDF.js', async (name, make, pageCount) => {
    const file = await make();
    const counted = await qpdfRun(file, ['--show-npages', '/in.pdf']);
    expect(counted.code, counted.printed).toBe(0);
    expect(counted.out.trim()).toBe(String(pageCount));
    // A number of 401 digits cannot be checked by qpdf, which is the point of those two shapes.
    if (!/10⁴⁰⁰/.test(name)) {
      const checked = await qpdfRun(file, ['--check', '/in.pdf']);
      expect(checked.code, checked.printed).toBe(0);
      expect(checked.printed).toMatch(/No syntax or stream encoding errors found/);
    }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({ data: file, verbosity: 0, useWorkerFetch: false, disableFontFace: true, isEvalSupported: false });
    try {
      const doc = await task.promise;
      expect(doc.numPages).toBe(pageCount);
      for (let n = 1; n <= pageCount; n++) await doc.getPage(n);
    } finally {
      await task.destroy();
    }
  }, 30000);

  it('builds a 1 GiB drawing as about a megabyte, never holding it', async () => {
    const before = process.memoryUsage().rss;
    const file = await bombs.onePage(bombs.pageDrawing(2 ** 30));
    expect(file.length).toBeLessThan(2_000_000);
    expect(process.memoryUsage().rss - before).toBeLessThan(200 * 2 ** 20);
  }, 30000);
});
