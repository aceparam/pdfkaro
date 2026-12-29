// One line of text at the top or bottom edge of a page, upright as the page is shown: Header and footer and Bates
// numbering draw through it (add-details-tools, design decision 3). Both lines are drawn by the shared drawing step
// (`stampPages` in stamp.ts), so each page's own content stays in place, unchanged. Each line is marked as a header or
// a footer (an /Artifact of type /Pagination), so a screen reader skips it. Black Helvetica, one of the standard
// fonts, so no font goes into the file; the tools' texts are held to the letters it draws (option-values.ts).
//
// Add page numbers keeps its own rule (`numberPlace`): a number is short, and its margin gives way first; a line of
// words keeps its margin and gives up size.
//
// pdf-lib is imported for its types only: the drawing step fetches it through `tools.pdflib()` and hands it to `draw`.

import type * as PdfLib from '@cantoo/pdf-lib';
import { PackAllowance } from './pack';
import { passwordFrom, plainCopy } from './plain';
import { stampPages } from './stamp';
import type { Engine } from './types';

export type Edge = 'bottom' | 'top';
export type Side = 'left' | 'centre' | 'right';
/** One line: its words, the edge and the side it sits at. */
export type EdgeLine = { text: string; edge: Edge; side: Side };

/** Helvetica's cap height and its full height from descender to ascender, as shares of the size. */
export const capHeight = 0.718;
export const fullHeight = 0.925;
/** The margin on every side, as a share of the page's shorter side. */
export const marginShare = 1 / 20;

/**
 * Where a line goes on a page of `area` points: its size is the page's shorter side over 60, at least 8 and at most 72
 * points, made smaller until the whole line fits between the margins; the foot of its letters is on the bottom margin,
 * or the top of its capitals on the top margin. `widthOf` gives the text's width at a size.
 */
export function edgePlace(area: { width: number; height: number }, line: EdgeLine, widthOf: (text: string, size: number) => number): { x: number; y: number; size: number } {
  const { width: W, height: H } = area;
  const D = Math.min(W, H);
  const margin = D * marginShare;
  const wanted = Math.min(Math.max(D / 60, 8), 72);
  const size = Math.min(wanted, (W - 2 * margin) / widthOf(line.text, 1), (H - 2 * margin) / fullHeight);
  const width = widthOf(line.text, size);
  const x = line.side === 'left' ? margin : line.side === 'right' ? W - margin - width : (W - width) / 2;
  const y = line.edge === 'bottom' ? margin : H - margin - capHeight * size;
  return { x, y, size };
}

/**
 * A line's width as it is drawn: letter by letter. pdf-lib measures a whole text with its pairs drawn closer (kerning)
 * but draws it without, so its own answer is too small, by a sixth for "AVAVAV", and such a line would pass its margin.
 */
export const drawnWidth = (font: Pick<PdfLib.PDFFont, 'widthOfTextAtSize'>, text: string, size: number): number =>
  [...text].reduce((sum, letter) => sum + font.widthOfTextAtSize(letter, size), 0);

/** Draws one line on a layer page, between an /Artifact pagination BDC and EMC, in black Helvetica. */
export function drawEdgeLine(lib: typeof PdfLib, page: PdfLib.PDFPage, area: { width: number; height: number }, line: EdgeLine, font: PdfLib.PDFFont) {
  // Rounded to a thousandth of a point, far finer than can be seen, so the file holds short numbers.
  const exact = edgePlace(area, line, (text, size) => drawnWidth(font, text, size));
  const [x, y, size] = [exact.x, exact.y, exact.size].map((value) => Math.round(value * 1000) / 1000) as [number, number, number];
  // pdf-lib writes a dictionary operand as it is, though its types do not list one.
  const properties = page.doc.context.obj({ Type: 'Pagination', Subtype: line.edge === 'top' ? 'Header' : 'Footer' }) as unknown as PdfLib.PDFArray;
  page.pushOperators(lib.PDFOperator.of(lib.PDFOperatorNames.BeginMarkedContentSequence, [lib.PDFName.of('Artifact'), properties]));
  page.drawText(line.text, { x, y, size, font, color: lib.rgb(0, 0, 0) });
  page.pushOperators(lib.PDFOperator.of(lib.PDFOperatorNames.EndMarkedContent));
}

/** The whole job: the plain copy, then `linesOf(index)` drawn on each page (`index` from 0), written and checked. */
export async function stampEdges(
  file: Uint8Array,
  options: { passwords?: unknown },
  onProgress: Parameters<Engine>[2],
  tools: Parameters<Engine>[3],
  linesOf: (index: number) => readonly EdgeLine[],
): Promise<Uint8Array[]> {
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  // The plain copy is handed over in an object, so the drawing step can let go of it once qpdf holds it.
  const copy: { plain?: Uint8Array; pages: number } = await plainCopy(tools, file, passwordFrom(options));
  const output = await stampPages(tools, copy, new PackAllowance(file.length), {
    // Each run of up to 2,000 layer pages embeds the standard Helvetica once; no font goes into the file.
    prepare: (doc, lib) => doc.embedFont(lib.StandardFonts.Helvetica),
    draw: (page, area, index, font, lib) => {
      for (const line of linesOf(index)) drawEdgeLine(lib, page, area, line, font);
    },
    // The pages fill the bar to 0.8; qpdf's write is reported from 75% and held at 95% until the check is done.
    onPage: (done, total) => onProgress({ stage: 'working', unit: 'page', done, total, writesAfter: true }),
    onWriting: (percent) => onProgress({ stage: 'writing', percent: Math.min(75 + percent / 5, 95) }),
  });
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
}
