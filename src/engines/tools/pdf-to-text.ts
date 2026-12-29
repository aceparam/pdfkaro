// PDF to text: the text of every page of one PDF, in page order, as one plain
// UTF-8 file, read by PDF.js in the tool worker through the document
// thumbnail.ts opens (its safe options and the owner's fixed helper data, with
// no character maps).
//
// Within a page the text follows the order the file stores it, broken into
// lines where PDF.js ends one; columns and tables are never rearranged. A line
// written mostly right to left is put back in reading order by where its pieces
// start; Arabic presentation forms become plain letters; a letter PDF.js cannot
// name (U+0000) and every other control character but tab become U+FFFD, so a
// missing letter shows. Each page starts with a line "--- Page N ---"; a page
// read after a helper-data request was refused ends with "--- Some text on page
// N may be missing ---". UTF-8, no byte order mark, LF line ends.
//
// Memory is bounded as the text arrives (add-pdf-to-text, design decisions 5 and
// 8): each piece is made ready and written at once into one growable buffer, so
// no string or array of pieces is held; only a few numbers per piece of the open
// line are kept, up to a cap. The budget counts what is really held, in bytes,
// and a work count that is never given back counts every piece, so spaces and
// empty lines that tidying drops still count. Past either, OutputTooLarge. The
// document is opened afresh every 2,000 pages, so PDF.js lets go of the pages it
// has read. The PDF is only read, never changed.

import { inspectPdf } from '../inspect';
import { pageStep, passwordAt, readText, TextFile, type TextLimits } from '../page-text';
import type { Engine, EngineModule, Inspector } from '../types';
import { documentRunPages, tidyEvery } from '../../widget/text-limits';

// The steps shared with PDF to Markdown and Compare two PDFs, moved whole into page-text.ts; given here still for the tests.
export { leastBytes, plainArabic, TextFile, type TextLimits } from '../page-text';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'pdfjs'] };

type Options = { passwords?: unknown };

/** The engine, with the limits given; tests pass small ones, and a small tidying step and run of pages. */
export function makeRun(limits: Partial<TextLimits> = {}, every = tidyEvery, runPages = documentRunPages): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('This tool takes one file.');
    const out = new TextFile(limits);
    await readText(file, passwordAt(options), out, (page, pages) => onProgress(pageStep(page, pages)), tools, { every, runPages });
    // No character that is not white space on any page: no file, and the page says no text was found.
    return out.hasText ? [out.finish()] : [];
  };
}

export const run: Engine<Options> = makeRun();

export const inspect: Inspector = inspectPdf;
