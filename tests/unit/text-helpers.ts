// Shared by PDF to text's tests: crafted PDFs whose pages draw text with a font PDF.js reads from the fixed helper
// data (Helvetica, /F1), or Chinese in an unembedded font that needs a character map that is never shipped (/F9),
// and a text file's bytes read back.

import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { run } from '../../src/engines/tools/pdf-to-text';
import type { Progress } from '../../src/engines/types';
import { tools } from './thumbnail-helpers';

/** One page: its drawing instructions, with /F1 (Helvetica) and /F9 (Chinese needing UniGB-UCS2-H) at hand. */
export type CraftedPage = { content: string; size?: [number, number]; extra?: (doc: PDFDocument, page: ReturnType<PDFDocument['addPage']>) => void };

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
    page.extra?.(doc, added);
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
  const progress: Progress[] = [];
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
  let text = '';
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
