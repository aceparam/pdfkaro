// Image to PDF: one page per picture, in the order given. Served at
// /jpg-to-pdf, /png-to-pdf and /image-to-pdf (the owner's decision of 13 Nov 2026).
//
// pdf-lib is imported for its types only: every value comes from
// `tools.pdflib()`, so this file stays small. Reading a picture before the job
// fetches this file with picture.ts, the zlib steps (zlib.ts) and fflate, and
// picture-pages.ts, which this engine imports. How each picture becomes a page
// (`place`, `addPicturePage`) is in picture-pages.ts, shared with other
// picture tools; no document information or XMP is written.

import type * as PdfLib from '@cantoo/pdf-lib';
import { isHuge, pngDataFits, readPicture } from '../picture';
import { addPicturePage } from '../picture-pages';
import type { Engine, EngineModule, EngineTools, Inspector } from '../types';
import type { InflateClass } from '../zlib';

// Kept as this engine's exports, as before the move.
export { a4, place, pointsPerPixel, type Placement } from '../picture-pages';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['fflate'], job: ['fflate', 'pdflib'] };

async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

export const run: Engine<Record<string, unknown>> = async (files, _options, onProgress, tools) => {
  if (files.length < 1) throw new Error('Image to PDF needs at least one picture.');
  const pdflib = await need<typeof PdfLib>(tools, 'pdflib');
  const fflate = await need<{ Inflate: InflateClass }>(tools, 'fflate');
  // No Info dictionary and no XMP: nothing about the pictures or the tool.
  const doc = await pdflib.PDFDocument.create({ updateMetadata: false });
  const total = files.length;
  for (let index = 0; index < total; index++) {
    onProgress({ stage: 'working', unit: 'file', done: index + 1, total });
    await addPicturePage(doc, pdflib, fflate, files[index]!);
  }
  onProgress({ stage: 'writing', percent: 0 });
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  onProgress({ stage: 'writing', percent: 100 });
  return [bytes];
};

export const inspect: Inspector = async (file, _password, tools) => {
  const read = readPicture(file);
  if (read.kind !== 'ok') return read;
  // A PNG whose image data would inflate past what its header says is damaged, before the main button.
  if (read.picture.type === 'png' && !pngDataFits(file, await need<{ Inflate: InflateClass }>(tools, 'fflate'))) return { kind: 'damaged' };
  return isHuge(read.picture) ? { kind: 'ready', pages: 1, pixels: read.picture.width * read.picture.height } : { kind: 'ready', pages: 1 };
};

/** This tool's thumbnails are pictures, drawn by the browser's image decoder, not PDF pages drawn by PDF.js. */
export const thumbnails = 'picture';
