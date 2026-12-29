// View PDF (add-picture-tools, design decision 5): shows a file's pages on the page itself. There is no job and no new
// file. The shared page preview draws each page's picture; `pageWords` here gives the same page's words, read by PDF.js,
// for a visitor who cannot see the picture. Nothing read here goes anywhere but to the page.

import { inspectPdf } from '../inspect';
import type { TextPiece } from '../thumbnail';
import type { Engine, EngineModule, Inspector, PageWordsReader } from '../types';
import { markUnnamed } from '../../widget/marks';

/** What this tool's reading loads, before any file is read; it has no job. PDF.js is loaded for the pages. */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: [] };

export const inspect: Inspector = inspectPdf;

/** The most pieces of text read from one page, empty ones too, so a crafted page cannot keep this going. */
const maxPieces = 200_000;
/** Ends the reading once a page's limit is met. */
class Enough extends Error {}

const rtl = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g;
const letters = /\p{L}/gu;

/** One line's pieces as text: a line mostly in a right-to-left script is put in order from the right (as PDF to text does). */
function lineText(pieces: readonly TextPiece[]): string {
  const joined = pieces.map((piece) => piece.str).join('');
  const right = joined.match(rtl)?.length ?? 0;
  if (right === 0 || right * 2 <= (joined.match(letters)?.length ?? 0)) return joined;
  return [...pieces]
    .sort((a, b) => b.x - a.x)
    .map((piece) => piece.str)
    .join('')
    .replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]+/g, (run) => run.normalize('NFKC'));
}

export const pageWords: PageWordsReader = async (doc, page, limit) => {
  const lines: string[] = [];
  let line: TextPiece[] = [];
  let length = 0;
  let pieces = 0;
  let cut = false;
  const endLine = () => {
    lines.push(lineText(line));
    line = [];
  };
  let unsure = false;
  try {
    const { refused } = await doc.text(page, (chunk) => {
      for (const piece of chunk) {
        length += piece.str.length + 1;
        pieces += 1;
        if (length > limit || pieces > maxPieces) throw new Enough();
        line.push(piece);
        if (piece.eol) endLine();
      }
    });
    unsure = refused;
  } catch (error) {
    if (!(error instanceof Enough)) throw error;
    cut = true;
  }
  endLine();
  // Marked last, so a letter cut in half is marked too.
  const text = markUnnamed(lines.join('\n').slice(0, limit)).replace(/\r\n?/g, '\n').replace(/^\s*\n|\s+$/g, '');
  return { text, cut, unsure };
};

/** The page has no main button, so no job is ever sent here. */
export const run: Engine = async () => {
  throw new Error('This tool makes no file.');
};
