// OCR: makes a scan searchable. Each page of one PDF that has no text is drawn
// by PDF.js in the tool worker, read by Tesseract, and given an invisible layer
// of the words it read, each over its place in the picture, so a reader can
// find, select and copy them. How a page looks does not change.
//
// A page that already has any text is left alone. When no page gets words, no
// file is given. The layer goes on through the shared drawing step
// (`stampPages` in stamp.ts), so the page's own content, tags, links, notes and
// fields stay as they were, and pages with no new words are not touched. The
// new file has no password and no restrictions, as every page tool's.
//
// Tesseract and the data of the language picked are asked for before the file
// is read, so what the browser fetches depends on the visitor's choice of
// language and never on the file. Words read from a page stay in this worker:
// they go into the new file and nowhere else, never into an error or progress.
//
// Memory: one drawn page is held at a time, at most 9 million pixels; PDF.js
// keeps every page it opens until its document is destroyed, so pages are
// drawn in runs of 2,000, each from a fresh copy; the words kept for all pages
// are held to a limit, past which the job stops.

import { acceptedValue } from '../../widget/option-values';
import { OutputTooLarge } from '../../widget/zip-limits';
import { inspectPdf } from '../inspect';
import { placeWords, readingPixels, readingScale, startReader, type OcrTools, type Reader } from '../ocr';
import { addBlankFont, drawTextLayer, textLayer } from '../ocr-text';
import { PackAllowance } from '../pack';
import { expectWalkedPage } from '../page-tree';
import { readPages, runPages } from '../pages';
import { passwordFrom, plainCopy } from '../plain';
import { stampPages } from '../stamp';
import { openDocument, type OpenDocument } from '../thumbnail';
import type { Engine, EngineModule, EngineTools, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'pdflib', 'pdfjs', 'ocr'] };

type Options = { passwords?: unknown; language?: unknown };

/**
 * Tesseract's own names of the data each choice reads with, in order. Hindi and Telugu pages often hold English words
 * and numbers too, which their own data reads badly, so English goes with them.
 */
export const languageData: Readonly<Record<string, readonly string[]>> = {
  english: ['eng'],
  hindi: ['hin', 'eng'],
  telugu: ['tel', 'eng'],
  spanish: ['spa'],
  french: ['fra'],
  german: ['deu'],
};

/** The most that all pages' invisible text may take together, in bytes before it is packed: about 2,000 pages full of small print. */
export const mostLayerBytes = 128 * 1024 * 1024;

/**
 * Whether PDF.js finds any letter in the page's own drawing, visible or not. The page's text is read to its end, within
 * PDF.js's bounds, and never cut short: PDF.js does not answer a stop that crosses the end of a short page, so in a
 * browser the job would wait for ever (found by tests/e2e/ocr-pdf.spec.ts).
 */
async function hasText(doc: OpenDocument, page: number): Promise<boolean> {
  let found = false;
  await doc.text(page, (pieces) => {
    found ||= pieces.some((piece) => /\S/u.test(piece.str));
  });
  return found;
}

/** The invisible text of one page that has none, or '' when no words are read on it. */
async function readOne(doc: OpenDocument, reader: Reader, page: number, place: { width: number; height: number }): Promise<string> {
  const drawn = await doc.draw(page, { scale: readingScale, maxPixels: readingPixels, format: 'png' });
  // PDF.js and qpdf must agree on the page's shape, or the words would land in the wrong places.
  const perPixel = place.width / drawn.width;
  if (Math.abs(drawn.height * perPixel - place.height) > Math.max(2 * perPixel, 0.02 * place.height)) return '';
  return textLayer(placeWords(reader.read(drawn), perPixel, place.height));
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('OCR takes one file.');
  const language = acceptedValue('ocr-pdf', 'language', options.language);
  if (language === undefined) throw new Error('The language is not valid.');
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  // Before the file is touched: see the note on requests, above.
  const reader = await startReader((await (tools.ocr ?? missing)()) as OcrTools, languageData[language]!);

  const source: { plain?: Uint8Array } = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
  const pages = (await readPages(tools, source.plain!)).pages.map(({ id, place }) => ({ id, place }));
  const layers = await readEvery(tools, source.plain!, pages, reader, (done) => onProgress({ stage: 'working', unit: 'page', done, total: pages.length, writesAfter: true }));
  if (layers.size === 0) return [];

  let layerBytes = 0;
  for (const layer of layers.values()) layerBytes += layer.length;
  const output = await stampPages(tools, source, new PackAllowance(file.length), {
    prepare: async (doc, lib) => addBlankFont(doc, lib),
    draw: (page, _area, index, font, lib) => drawTextLayer(page, font, layers.get(index)!, lib),
    only: (index) => layers.has(index),
    layerBytes,
    onWriting: (percent) => onProgress({ stage: 'writing', percent: Math.min(75 + percent / 5, 95) }),
  });
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

/** Every page's invisible text by index from 0, for the pages that get any. */
async function readEvery(
  tools: EngineTools,
  plain: Uint8Array,
  pages: readonly { id: string; place: { width: number; height: number } }[],
  reader: Reader,
  progress: (page: number) => void,
): Promise<Map<number, string>> {
  const total = pages.length;
  const ids = pages.map((page) => page.id);
  const layers = new Map<number, string>();
  let held = 0;
  for (let start = 0; start < total; start += runPages) {
    const doc = await openDocument(plain.slice(), undefined, tools);
    try {
      if (doc.pages !== total) throw new Error('The pages could not be read.');
      for (let index = start; index < Math.min(total, start + runPages); index++) {
        // Said before the page is read, as reading it is the slow part.
        progress(index + 1);
        // PDF.js keeps every page's fonts for the document until told not to, as PDF to text says. The browser lets go of the
        // pictures it unpacks a while later: Chromium's memory levels off at about 700 MB more after 60 scanned pages.
        if (index % 50 === 49) await doc.tidy();
        await expectWalkedPage(doc, index + 1, ids);
        if (await hasText(doc, index + 1)) continue;
        const layer = await readOne(doc, reader, index + 1, pages[index]!.place);
        if (layer === '') continue;
        held += layer.length;
        if (held > mostLayerBytes) throw new OutputTooLarge(mostLayerBytes);
        layers.set(index, layer);
      }
    } finally {
      // A close that fails (PDF.js stopped) is not the job's result.
      await doc.close().catch(() => {});
    }
  }
  return layers;
}

async function missing(): Promise<never> {
  throw new Error('Tesseract was not given to this engine.');
}

export const inspect: Inspector = inspectPdf;
