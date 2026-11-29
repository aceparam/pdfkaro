// Flatten PDF's tests: files written by hand for each case the plan must judge, and ways to read results.
// Every value a result must not keep starts SECRET.

import { makeQpdf, fixture } from './stamp-helpers';
import { pdf, stream } from './resize-helpers';
import { readPages } from '../../src/engines/pages';
import { plainCopy } from '../../src/engines/plain';
import { plan, run, type Limits } from '../../src/engines/tools/flatten-pdf';
import type { EngineTools, Progress } from '../../src/engines/types';

export const tools: EngineTools = { qpdf: makeQpdf };
export { fixture };

type FormOptions = {
  /** References listed in the page's /Annots, as text. */
  annots: string;
  /** References listed in /AcroForm /Fields, as text. */
  fields?: string;
  /** Whether the form asks readers to draw its fields. */
  need?: boolean;
  /** More keys for /AcroForm, and for the catalog. */
  acro?: string;
  catalog?: string;
  /** The font /Helv's own keys. */
  font?: string;
};

/**
 * A one-page form written by hand: 1 catalog, 2 pages, 3 the page, 4 the font /Helv (Helvetica, WinAnsi unless
 * `font` says otherwise), 5 the page's text; `objects` are objects 6 on.
 */
export function form(objects: readonly string[], options: FormOptions): Uint8Array {
  const { annots, fields = '', need = true, acro = '', catalog = '', font = '/Encoding /WinAnsiEncoding' } = options;
  return pdf([
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${fields}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) ${need ? '/NeedAppearances true' : ''} ${acro} >> ${catalog} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots [${annots}] >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica ${font} >>`,
    stream('BT /F1 12 Tf 20 270 Td (Page text) Tj ET'),
    ...objects,
  ]);
}

/** A text widget that is its own field, with more keys. */
export const textWidget = (extra = '', name = 'f') => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /Rect [20 20 200 44] /P 3 0 R /F 4 /DA (/Helv 12 Tf 0 g) ${extra} >>`;

/** A drawing: a filled box 100 by 20 in a colour. */
export const look = (colour = '1 0 0') => stream(`${colour} rg 0 0 100 20 re f`, '/Type /XObject /Subtype /Form /BBox [0 0 100 20]');

/** The plan for a file, read as the engine reads it. */
export async function planOf(bytes: Uint8Array, bounds?: Limits, given?: string) {
  const { plain } = await plainCopy(tools, bytes, given);
  return plan(await readPages(tools, plain, { objects: true }), bounds);
}

/** Runs Flatten PDF on one file. */
export async function flatten(bytes: Uint8Array, given?: string, engine = run) {
  const progress: Progress[] = [];
  const outputs = await engine([bytes], { passwords: given === undefined ? [] : [given] }, (step) => progress.push(step), tools);
  return { output: outputs[0], outputs, progress };
}

/** Every object of a file as qpdf writes it with streams decoded (`--qdf`), as one Latin-1 text to search. */
export async function decodedText(bytes: Uint8Array): Promise<string> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { code } = qpdf.call(['--qdf', '--object-streams=disable', '--decode-level=generalized', '/in.pdf', '/out.pdf']);
  if (code !== 0 && code !== 3) throw new Error(`qpdf exit ${code}`);
  return Buffer.from(qpdf.read('/out.pdf')).toString('latin1');
}

/** Whether a marker is anywhere in a file: plain, as UTF-16BE (how pdf-lib writes text strings), or as hex. */
export function holds(text: string, marker: string): boolean {
  const utf16 = Buffer.from(marker, 'utf16le').swap16().toString('latin1');
  const hexUtf16 = Buffer.from(`${String.fromCharCode(0xfeff)}${marker}`, 'utf16le').swap16().toString('hex');
  const hexPlain = Buffer.from(marker, 'latin1').toString('hex');
  const lower = text.toLowerCase();
  return text.includes(marker) || text.includes(utf16) || lower.includes(hexUtf16) || lower.includes(hexPlain);
}

/** A file whose one page lists one drawn square `times` times. */
export function repeatedSquare(times: number): Uint8Array {
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [${Array(times).fill('4 0 R').join(' ')}] >>`,
    '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
    look(),
  ]);
}

/** A file of `pages` pages that all share one /Annots array: `drawn` copies of a drawn square and `links` copies of a link. */
export function sharedList(pages: number, drawn: number, links: number): Uint8Array {
  const kids: string[] = [];
  for (let n = 0; n < pages; n++) kids.push(`${8 + n} 0 R`);
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`,
    `[${[...Array(drawn).fill('4 0 R'), ...Array(links).fill('6 0 R')].join(' ')}]`,
    '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
    look(),
    '<< /Type /Annot /Subtype /Link /Rect [10 40 110 60] /F 4 /A << /S /URI /URI (https://example.org/) >> >>',
    stream('BT ET'),
  ];
  for (let n = 0; n < pages; n++) bodies.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 7 0 R /Annots 3 0 R >>');
  return pdf(bodies);
}


export { fieldsFile } from './flatten-files';
