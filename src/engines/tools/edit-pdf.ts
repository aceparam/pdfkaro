// Edit PDF (add-edit-pdf): draws text, rectangles, lines, highlights and whiteout where the visitor placed them on the
// pages of one PDF, upright as each page is shown whatever its turn, size or boxes, above the page's own content.
//
// The items are drawn by the shared drawing step (`stampPages` in stamp.ts), one layer per page that has items: each
// page's own content stays in place, unchanged, and only its /Resources and /Contents change, with its stored thumbnail
// (/Thumb) removed (`leave`), so a reader's thumbnail sidebar cannot show what a whiteout covers. Pages with no item
// are not touched. The size budget counts the pages drawn on (`budget: 'chosen'`), so a crafted file of many pages
// sharing large resources stops with the output limit. On each page the items are drawn in a fixed order, whiteouts
// first, then highlights, rectangles, lines and text, each kind in the order added, so a text placed on a whiteout
// always shows (design decision 3). Shapes, highlights and whiteouts are marked as decoration (/Artifact); text is
// page content, not tagged, as Sign PDF's signature is. Black text in Helvetica, one of the standard fonts, so no font
// goes into the file; black 1.5-point outlines and lines; a yellow highlight multiplied with what is under it; white
// whiteout (owner, 6 Dec 2026: no colour choice; highlights drawn into the page).
//
// A whiteout only covers from view: what is under it stays in the file, and links, fields and notes are drawn above
// the page, as the page, the result and the Privacy draft say. The file is written afresh, so earlier saved versions
// are not kept and a digital signature stops being valid. The new file has no password and no restrictions (13 Nov 2026).
//
// The places and words are checked by the shared checks in places.ts before the file is read (never from
// option-values.ts, so the file every tool fetches after a pick does not carry them); an item on a page past the
// file's last, or past its page's edge, is refused with PlacementRefused before anything is written. Nothing typed
// goes into an error or a progress message. pdf-lib is imported for its types only: the drawing step fetches it.

import type * as PdfLib from '@cantoo/pdf-lib';
import { inspectPdf } from '../inspect';
import { acceptedContents, acceptedPlacements, fitPlace, PlacementRefused, placeToLayer } from '../places';
import type { Place } from '../../widget/option-values';
import { PackAllowance } from '../pack';
import { passwordFrom, plainCopy } from '../plain';
import { stampPages } from '../stamp';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'pdflib'] };

type Options = { passwords?: unknown; places?: unknown; items?: unknown };
type Lib = typeof PdfLib;
type Box = { x: number; y: number; width: number; height: number };

/** The order kinds are drawn in on a page, each kind in the order added. */
export const kindOrder = ['whiteout', 'highlight', 'rectangle', 'line', 'text'] as const;
type Kind = (typeof kindOrder)[number];

/** Helvetica's full height, from the bottom of its FontBBox to its top (−225 to 931 thousandths), as a share of the size. */
export const fullHeight = 1.156;
/** How far Helvetica's FontBBox reaches below the baseline, as a share of the size. */
export const descent = 0.225;
/** The width of outlines and lines, in points. */
export const stroke = 1.5;
/** The highlight's yellow, multiplied with what is under it. */
const yellow = [1, 0.92, 0.23] as const;

/** A number rounded to a thousandth of a point, far finer than can be seen, so the file holds short numbers. */
const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Where a text goes in its box, in the layer's points from the bottom-left: on one line, left-aligned, at the largest
 * size at which its width and the font's full height fit the box, centred up and down. `widthOf` gives its width at size 1.
 */
export function textPlace(box: Box, text: string, widthOf: (text: string) => number): { x: number; y: number; size: number } {
  const width = widthOf(text);
  const size = Math.min(box.height / fullHeight, width > 0 ? box.width / width : Infinity);
  return { x: box.x, y: box.y + (box.height - fullHeight * size) / 2 + descent * size, size };
}

/** Marks what `draw` draws as decoration (/Artifact BMC … EMC), so a screen reader skips it. */
function asArtifact(lib: Lib, page: PdfLib.PDFPage, draw: () => void) {
  page.pushOperators(lib.PDFOperator.of(lib.PDFOperatorNames.BeginMarkedContent, [lib.PDFName.of('Artifact')]));
  draw();
  page.pushOperators(lib.PDFOperator.of(lib.PDFOperatorNames.EndMarkedContent));
}

/** Draws one item of `kind` in `box` (the layer's points, from the bottom-left). */
function drawItem(lib: Lib, page: PdfLib.PDFPage, kind: Kind, exact: Box, text: string | undefined, font: PdfLib.PDFFont) {
  const [x, y, width, height] = [exact.x, exact.y, exact.width, exact.height].map(round) as [number, number, number, number];
  const black = lib.rgb(0, 0, 0);
  switch (kind) {
    case 'whiteout':
      asArtifact(lib, page, () => page.drawRectangle({ x, y, width, height, color: lib.rgb(1, 1, 1), borderWidth: 0 }));
      return;
    case 'highlight':
      asArtifact(lib, page, () => page.drawRectangle({ x, y, width, height, color: lib.rgb(...yellow), blendMode: lib.BlendMode.Multiply, borderWidth: 0 }));
      return;
    case 'rectangle': {
      // The whole stroke inside the box: its middle half a stroke in from each edge.
      const half = stroke / 2;
      asArtifact(lib, page, () =>
        page.drawRectangle({ x: round(x + half), y: round(y + half), width: round(width - stroke), height: round(height - stroke), borderColor: black, borderWidth: stroke }),
      );
      return;
    }
    case 'line': {
      // Along the box's longer side, through its middle, from edge to edge.
      const across = width >= height;
      const start = across ? { x, y: round(y + height / 2) } : { x: round(x + width / 2), y };
      const end = across ? { x: round(x + width), y: start.y } : { x: start.x, y: round(y + height) };
      asArtifact(lib, page, () => page.drawLine({ start, end, thickness: stroke, color: black }));
      return;
    }
    case 'text': {
      const words = text ?? '';
      const place = textPlace(exact, words, (each) => font.widthOfTextAtSize(each, 1));
      // The size rounded down, so the rounded words never reach past the box.
      page.drawText(words, { x: round(place.x), y: round(place.y), size: Math.floor(place.size * 1000) / 1000, font, color: black });
      return;
    }
  }
}

const isKind = (kind: string): kind is Kind => (kindOrder as readonly string[]).includes(kind);

/** One checked item: its place, its kind, its words when its kind holds them, its rank in `kindOrder` and its place in the order added. */
type Item = { place: Place; kind: Kind; text: string | undefined; rank: number; added: number };

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Edit PDF takes one file.');
  // Refused before any work: only places and contents the shared checks take. The error never holds what was sent.
  const places = acceptedPlacements('edit-pdf', 'places', options.places);
  if (places === undefined) throw new PlacementRefused();
  const contents = acceptedContents('edit-pdf', 'places', options.items, places.length);
  if (contents === undefined) throw new PlacementRefused();
  // Each item once, its place, its kind narrowed and its words, matched by index (acceptedContents held the lengths equal).
  const items: Item[] = [];
  for (const [index, place] of places.entries()) {
    const content = contents[index];
    if (content === undefined || !isKind(content.kind)) throw new PlacementRefused();
    items.push({ place, kind: content.kind, text: content.text, rank: kindOrder.indexOf(content.kind), added: index });
  }
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  // The plain copy is handed over in an object, so the drawing step can let go of it once qpdf holds it.
  const copy: { plain?: Uint8Array; pages: number } = await plainCopy(tools, file, passwordFrom(options));
  // Only a crafted message names a page the file does not have: the page offers only the file's own pages.
  if (items.some((item) => item.place.page > copy.pages)) throw new PlacementRefused();

  // Each page's items, by page index from 0, in kind order, then the order added.
  const byPage = new Map<number, Item[]>();
  for (const item of items) {
    const list = byPage.get(item.place.page - 1);
    if (list) list.push(item);
    else byPage.set(item.place.page - 1, [item]);
  }
  for (const list of byPage.values()) list.sort((a, b) => a.rank - b.rank || a.added - b.added);

  const output = await stampPages(tools, copy, new PackAllowance(file.length), {
    only: (index) => byPage.has(index),
    budget: 'chosen',
    leave: ['/Thumb'],
    // Each run of up to 2,000 layer pages embeds the standard Helvetica once; no font goes into the file.
    prepare: (doc, lib) => doc.embedFont(lib.StandardFonts.Helvetica),
    draw: (page, area, index, font, lib) => {
      for (const item of byPage.get(index) ?? []) {
        // A place past its page's edge is refused here, before this run's update is written.
        drawItem(lib, page, item.kind, placeToLayer(fitPlace(item.place, area), area), item.text, font);
      }
    },
    // The pages fill the bar to 0.8; qpdf's write is reported from 75% and held at 95% until the check is done.
    onPage: (done, total) => onProgress({ stage: 'working', unit: 'page', done, total, writesAfter: true }),
    onWriting: (percent) => onProgress({ stage: 'writing', percent: Math.min(75 + percent / 5, 95) }),
  });
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

export const inspect: Inspector = inspectPdf;
