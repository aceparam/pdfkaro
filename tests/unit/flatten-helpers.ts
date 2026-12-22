// Flatten PDF's tests: files written by hand for each case the plan must judge, and ways to read results.
// Every value a result must not keep starts SECRET.

import { deflateSync } from 'node:zlib';
import { fflateTool, makeQpdf, fixture } from './stamp-helpers';
import { pdf, stream } from './resize-helpers';
import { readPages } from '../../src/engines/pages';
import { plainCopy } from '../../src/engines/plain';
import { judgeFile, run, type Limits } from '../../src/engines/tools/flatten-pdf';
import type { EngineSignal, EngineTools } from '../../src/engines/types';

export const tools: EngineTools = { qpdf: makeQpdf, fflate: fflateTool };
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
  return judgeFile(tools, plain, await readPages(tools, plain, { objects: true, numbers: true }), bounds);
}

/** Runs Flatten PDF on one file. */
export async function flatten(bytes: Uint8Array, given?: string, engine = run) {
  const progress: EngineSignal[] = [];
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

export {
  copyForm,
  deepKids,
  deepTreeForm,
  directWidgets,
  drMergeForm,
  drawingBombForm,
  edgeContent,
  edgeDrawingsForm,
  edgeShapes,
  fieldsFile,
  fontObjects,
  fontPlaceCases,
  fontPlaceForm,
  inlineParents,
  longParents,
  nestedNamesForm,
  orphanWidgets,
  pageResourcesForm,
  parentLoop,
  predictorForm,
  sharedCommentForm,
  sharedFontForm,
  sharedJunkResources,
  sharedLongName,
  sharedPageFonts,
  sharedPageResources,
  utf16Zoe,
  zeros,
  type DrMergeShape,
  type EdgeShape,
  type FlattenedKind,
  type FontPlaceOptions,
  type PageResourcesShape,
  type PredictorShape,
  type SharedFontOptions,
} from './flatten-files';

/**
 * A hand-written PDF whose bodies may hold binary data (a compressed stream), as Buffers or Latin-1 strings:
 * `bodies[0]` is object 1, the catalog.
 */
export function pdfBytes(bodies: readonly (string | Buffer)[]): Uint8Array {
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n', 'latin1')];
  const offsets: number[] = [];
  let size = parts[0]!.length;
  bodies.forEach((body, index) => {
    offsets[index + 1] = size;
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'latin1'), typeof body === 'string' ? Buffer.from(body, 'latin1') : body, Buffer.from('\nendobj\n', 'latin1')]);
    parts.push(part);
    size += part.length;
  });
  const count = bodies.length + 1;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  parts.push(Buffer.from(`${table}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`, 'latin1'));
  return new Uint8Array(Buffer.concat(parts));
}

/**
 * `pages` pages, each listing one drawn square `entries` times and holding `names` resource names, in one /XObject
 * dictionary that every page shares, or one of its own on each page.
 */
export function namedResources(pages: number, entries: number, names: number, shared = true): Uint8Array {
  const list = Array.from({ length: names }, (_, n) => `/N${n} 5 0 R`).join(' ');
  const kids = Array.from({ length: pages }, (_, n) => `${7 + n} 0 R`).join(' ');
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    `[${Array(entries).fill('4 0 R').join(' ')}]`,
    '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
    look(),
    `<< /XObject << ${list} >> >>`,
  ];
  for (let n = 0; n < pages; n++) bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources ${shared ? '6 0 R' : `<< /XObject << ${list} >> >>`} /Annots 3 0 R >>`);
  return pdf(bodies);
}

/** A radio group of `kids` kid entries, its one widget listed `entries` times on one page, in a form asking readers to draw its fields. */
export function radioFanOut(kids: number, entries: number): Uint8Array {
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Annots [${Array(entries).fill('7 0 R').join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT ET'),
    `<< /FT /Btn /Ff 32768 /T (r) /V /A /Kids [${Array(kids).fill('7 0 R').join(' ')}] >>`,
    '<< /Type /Annot /Subtype /Widget /Parent 6 0 R /AS /A /Rect [20 20 40 40] /P 3 0 R /F 4 /AP << /N << /A 8 0 R >> >> >>',
    stream('0 0 1 rg 0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'),
  ]);
}

/**
 * A form asking readers to draw its `widgets` one-line text fields, `perPage` a page, each field's drawing a small
 * Flate stream: its own (`shared` false) or one stream shared by every field. `relist` more entries, on pages of their
 * own, list the first fields again (so a file of 100,000 entries stays under the shared reading caps).
 */
export function drawnFieldsForm(widgets: number, shared = false, perPage = 1000, relist = 0): Uint8Array {
  const ownPages = Math.ceil(widgets / perPage);
  const pages = ownPages + Math.ceil(relist / perPage);
  const firstPage = 6;
  const firstWidget = firstPage + pages;
  const firstDrawing = firstWidget + widgets;
  const bodies: (string | Buffer)[] = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${Array.from({ length: widgets }, (_, n) => `${firstWidget + n} 0 R`).join(' ')}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>`,
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, p) => `${firstPage + p} 0 R`).join(' ')}] /Count ${pages} >>`,
    '<< >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT ET'),
  ];
  for (let p = 0; p < pages; p++) {
    const ids =
      p < ownPages
        ? Array.from({ length: Math.min(perPage, widgets - p * perPage) }, (_, k) => `${firstWidget + p * perPage + k} 0 R`)
        : Array.from({ length: Math.min(perPage, relist - (p - ownPages) * perPage) }, (_, k) => `${firstWidget + (p - ownPages) * perPage + k} 0 R`);
    bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Annots [${ids.join(' ')}] >>`);
  }
  for (let n = 0; n < widgets; n++) bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (f${n}) /V (v) /DA (/Helv 9 Tf 0 g) /Rect [20 20 200 44] /F 4 /AP << /N ${firstDrawing + (shared ? 0 : n)} 0 R >> >>`);
  for (let n = 0; n < (shared ? 1 : widgets); n++) {
    const data = deflateSync(Buffer.from(`/Tx BMC EMC % ${n}\n`));
    bodies.push(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Form /BBox [0 0 180 24] /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]));
  }
  return pdfBytes(bodies);
}
