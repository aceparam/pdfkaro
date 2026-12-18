// Shared by PDF to text's tests: crafted PDFs whose pages draw text with a font PDF.js reads from the fixed helper
// data (Helvetica, /F1), or Chinese in an unembedded font that needs a character map that is never shipped (/F9),
// and a text file's bytes read back.

import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { run } from '../../src/engines/tools/pdf-to-text';
import type { EngineSignal } from '../../src/engines/types';
import { tools } from './thumbnail-helpers';

/** One page: its drawing instructions, with /F1 (Helvetica) and /F9 (Chinese needing UniGB-UCS2-H) at hand. */
export type CraftedPage = { content: string; size?: [number, number]; extra?: (doc: PDFDocument, page: ReturnType<PDFDocument['addPage']>) => void | Promise<void> };

/** A PDF of these pages, each its own content stream, saved without object streams. */
export async function craft(pages: (string | CraftedPage)[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const context = doc.context;
  const helvetica = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const cidFont = context.register(
    context.obj({ Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'STSong-Light', CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('GB1'), Supplement: 4 }, DW: 1000 }),
  );
  const song = context.register(context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'STSong-Light-UniGB-UCS2-H', Encoding: 'UniGB-UCS2-H', DescendantFonts: [cidFont] }));
  for (const each of pages) {
    const page = typeof each === 'string' ? { content: each } : each;
    const added = doc.addPage(page.size ?? [595, 842]);
    added.node.setFontDictionary(PDFName.of('F1'), helvetica);
    added.node.setFontDictionary(PDFName.of('F9'), song);
    added.node.set(PDFName.of('Contents'), context.register(context.stream(page.content)));
    await page.extra?.(doc, added);
  }
  return doc.save({ useObjectStreams: false });
}

/** Drawing instructions for lines of plain text in Helvetica, one under the other from the top. */
export function lines(...texts: string[]): string {
  const shown = texts.map((text) => `(${text.replace(/[\\()]/g, (mark) => `\\${mark}`)}) Tj 0 -20 Td`).join(' ');
  return `BT /F1 12 Tf 50 780 Td ${shown} ET`;
}

/** Chinese in the unembedded font: PDF.js asks for UniGB-UCS2-H, which is refused, and leaves the text out. */
export const chinese = 'BT /F9 24 Tf 50 700 Td <4E2D6587> Tj ET';

/** Runs the engine on `bytes` and gives the text file decoded (null when it gives none) and the progress it reported. */
export async function convert(bytes: Uint8Array, password?: string, engine = run) {
  const progress: EngineSignal[] = [];
  const outputs = await engine([bytes], { passwords: password === undefined ? [] : [password] }, (step) => progress.push(step), tools);
  return { outputs, text: outputs[0] ? decode(outputs[0]) : null, progress };
}

/** A text file's bytes as text, refusing anything that is not UTF-8. */
export function decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

/** What every text file this tool gives must be: UTF-8, no byte order mark, no CR, no control character but LF and tab, one LF at the end, page lines in order. */
export function checkFile(bytes: Uint8Array, pages: number): string[] {
  const problems: string[] = [];
  let text: string;
  try {
    text = decode(bytes);
  } catch {
    return ['not UTF-8'];
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) problems.push('byte order mark');
  if (text.includes('\r')) problems.push('CR');
  // eslint-disable-next-line no-control-regex -- the point of the check
  if (/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/.test(text)) problems.push('control character');
  if (!text.endsWith('\n') || text.endsWith('\n\n')) problems.push('not one LF at the end');
  const found = [...text.matchAll(/^--- Page (\d+) ---$/gm)].map((match) => Number(match[1]));
  if (found.length !== pages || found.some((page, index) => page !== index + 1)) problems.push(`page lines ${found.length} of ${pages}`);
  if (!text.startsWith('--- Page 1 ---\n')) problems.push('does not start with the first page line');
  if (/\n\n\n/.test(text)) problems.push('more than one empty line in a row');
  if (/[ \t]\n/.test(text)) problems.push('space at a line end');
  return problems;
}

/**
 * A text bomb: one form draws `text` once; each of `levels` forms above it draws the one below `width` times, moved
 * by `step` each time (no move keeps every draw on one line); each of `pages` pages draws the top form once. A small
 * file whose text is `width ** levels` copies of `text` a page.
 */
export async function fanOut(options: { text: string; levels: number; width: number; step?: [number, number]; pages?: number }): Promise<Uint8Array> {
  const { text, levels, width, step = [0, 0], pages = 1 } = options;
  return craft(
    Array.from({ length: pages }, () => ({
      content: '/Top Do',
      extra: (doc: PDFDocument, page: ReturnType<PDFDocument['addPage']>) => {
        const context = doc.context;
        const fonts = page.node.Resources()!.lookup(PDFName.of('Font'));
        let below = context.register(
          context.stream(`BT /F1 10 Tf 40 760 Td (${text}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842], Resources: { Font: fonts } }),
        );
        for (let level = 0; level < levels; level++) {
          const draws = Array.from({ length: width }, (_, index) => `q 1 0 0 1 ${step[0] * index} ${step[1] * index} cm /B Do Q`).join(' ');
          below = context.register(context.stream(draws, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842], Resources: { XObject: { B: below } } }));
        }
        page.node.setXObject(PDFName.of('Top'), below);
      },
    })),
  );
}
