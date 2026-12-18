// Fill a form's tests: forms written by hand for each case the plan must judge, a qpdf that counts its instances, and
// ways to read a filled file back. Strings only a file holds start SECRET-.

import { fflateTool, makeQpdf, fixture } from './stamp-helpers';
import { openPdf, pdf, stream } from './resize-helpers';
import { inspect, makeInspect, makeRun, run, type Limits } from '../../src/engines/tools/fill-pdf-form';
import type { EngineTools, FormField, InspectOutcome, EngineSignal } from '../../src/engines/types';

export { fixture, pdf, stream };
export { drawingBombForm, edgeContent, edgeDrawingsForm, edgeShapes, predictorForm, sharedFontForm, type EdgeShape, type PredictorShape } from './flatten-files';

/** Tools whose qpdf counts each instance made. */
export function countingTools(): { tools: EngineTools; made: () => number } {
  let made = 0;
  return {
    tools: {
      fflate: fflateTool,
      qpdf: async () => {
        made += 1;
        return makeQpdf();
      },
    },
    made: () => made,
  };
}

export const tools: EngineTools = { qpdf: makeQpdf, fflate: fflateTool };

/** A drawing for a text widget: a border and one /Tx part showing `shown`, with /Helv as its font. */
export const textLook = (shown = 'Old', inside?: string) =>
  stream(inside ?? `0 0 0 RG 0.5 0.5 199 21 re S /Tx BMC q BT /Helv 12 Tf 2 6 Td (${shown}) Tj ET Q EMC`, '/Type /XObject /Subtype /Form /BBox [0 0 200 22] /Resources << /Font << /Helv 4 0 R >> >>');

type FormOptions = {
  /** References listed in each page's /Annots, as text, one string a page; with `raw`, each page's whole /Annots value. */
  annots: string[];
  raw?: boolean;
  /** More keys for each page, one string a page. */
  pageExtra?: string[];
  /** References listed in /AcroForm /Fields, as text. */
  fields: string;
  /** More keys for /AcroForm, and for the catalog. */
  acro?: string;
  catalog?: string;
};

/**
 * A form written by hand: 1 catalog, 2 pages, 3 the font /Helv (WinAnsi Helvetica, object 4 is the same font named
 * from drawings), then one page object for each entry of `annots` (objects 5, 6, …), then `objects`.
 * Objects given are numbered from `firstObject(pages)`.
 */
export function formPdf(objects: readonly string[], options: FormOptions): Uint8Array {
  const { annots, fields, acro = '', catalog = '', raw = false, pageExtra = [] } = options;
  const pageIds = annots.map((_, at) => 5 + at);
  return pdf([
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${fields}] /DR << /Font << /Helv 3 0 R >> >> /DA (/Helv 0 Tf 0 g) ${acro} >> ${catalog} >>`,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...annots.map((list, at) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots ${raw ? list : `[${list}]`} ${pageExtra[at] ?? ''} >>`),
    ...objects,
  ]);
}

/** The number of the first object given to `formPdf` with this many pages. */
export const firstObject = (pages: number) => 5 + pages;

/** A one-line text widget that is its own field, on page object `page`. */
export const textField = (name: string, extra = '', page = 5) => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /Rect [20 20 220 42] /P ${page} 0 R /F 4 /DA (/Helv 12 Tf 0 g) ${extra} >>`;

/** The fields a file lists, or the outcome when it is not a form. */
export async function fieldsOf(bytes: Uint8Array, given?: string, bounds?: Limits): Promise<{ outcome: InspectOutcome; fields: FormField[]; formKey: string }> {
  const outcome = await (bounds ? makeInspect(bounds) : inspect)(bytes, given, tools);
  if (outcome.kind === 'ready' && 'fields' in outcome && outcome.fields) return { outcome, fields: outcome.fields, formKey: outcome.formKey };
  return { outcome, fields: [], formKey: '' };
}

/** Runs Fill a form on one file with the answers given, read first as the page reads it. */
export async function fill(bytes: Uint8Array, answers: [number, string | boolean | number][], given?: string, options: { bounds?: Limits; using?: EngineTools } = {}) {
  const { fields, formKey } = await fieldsOf(bytes, given, options.bounds);
  const progress: EngineSignal[] = [];
  const engine = options.bounds ? makeRun(options.bounds) : run;
  const outputs = await engine([bytes], { answers, fieldCount: fields.length, formKey, passwords: given === undefined ? [] : [given] }, (step) => progress.push(step), options.using ?? tools);
  return { output: outputs[0]!, fields, progress };
}

type Entry = { value?: unknown; stream?: { dict: Record<string, unknown>; data?: string } };
export type Json = Record<string, Entry>;

/** Every object of a file, streams decoded, as qpdf's JSON gives them. */
export async function objectsOf(bytes: Uint8Array, given?: string): Promise<{ objects: Json; trailer: Record<string, unknown>; pages: string[] }> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const args = [...(given ? [`--password=${given}`] : []), '--json=2', '--json-key=qpdf', '--json-key=pages', '--decode-level=generalized', '--json-stream-data=inline', '/in.pdf', '/out.json'];
  const { code } = qpdf.call(args);
  if (code !== 0 && code !== 3) throw new Error(`qpdf exit ${code}`);
  const parsed = JSON.parse(new TextDecoder().decode(qpdf.read('/out.json'))) as { qpdf: [unknown, Json]; pages: { object: string }[] };
  const objects = parsed.qpdf[1];
  return { objects, trailer: (objects.trailer?.value ?? {}) as Record<string, unknown>, pages: parsed.pages.map((page) => page.object) };
}

/** The value or stream dictionary an object holds. */
export const valueOf = (objects: Json, ref: unknown): unknown => {
  if (typeof ref !== 'string') return ref;
  const entry = objects[`obj:${ref}`];
  return entry ? (entry.value ?? entry.stream?.dict) : undefined;
};

/** A stream's decoded data as Latin-1 text. */
export const streamData = (objects: Json, ref: unknown) => (typeof ref === 'string' ? Buffer.from(objects[`obj:${ref}`]?.stream?.data ?? '', 'base64').toString('latin1') : '');

/** Each widget of a file by its field's /T (the widget's own, else its parent's), in page and /Annots order. */
export async function widgetsByName(bytes: Uint8Array, given?: string) {
  const { objects, pages } = await objectsOf(bytes, given);
  const found: { name: string; page: number; ref: string; dict: Record<string, unknown>; field: Record<string, unknown>; drawing: string }[] = [];
  pages.forEach((page, at) => {
    const dict = valueOf(objects, page) as Record<string, unknown>;
    const list = valueOf(objects, dict['/Annots']);
    if (!Array.isArray(list)) return;
    for (const ref of list) {
      const widget = valueOf(objects, ref) as Record<string, unknown> | undefined;
      if (!widget || widget['/Subtype'] !== '/Widget') continue;
      const parent = valueOf(objects, widget['/Parent']) as Record<string, unknown> | undefined;
      const field = typeof widget['/T'] === 'string' ? widget : (parent ?? widget);
      const ap = valueOf(objects, widget['/AP']) as Record<string, unknown> | undefined;
      found.push({ name: String(field['/T'] ?? '').replace(/^u:/, ''), page: at + 1, ref: ref as string, dict: widget, field, drawing: streamData(objects, ap?.['/N']) });
    }
  });
  return { found, objects, pages };
}

/** A value with every reference replaced by R, so values compare across files whose objects are numbered afresh. */
export const withoutRefs = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null).replace(/"\d+ \d+ R"/g, '"R"'));

/** The fields' descriptions with only what a test names: label, kind, and reason or rule. */
export const shapes = (fields: readonly FormField[]) =>
  fields.map((field) => `${field.label}|${field.kind === 'left' ? `left:${field.why}` : field.kind === 'text' ? `text:${field.characters}:${field.maxLength}` : field.kind}`);

/**
 * A one-page form built from named parts, numbered from object 6 in order: a part's text may name another part as
 * `{name}`, which becomes its reference. `listed` names the parts in /Fields, and on the page's /Annots unless `onPage`
 * names those.
 */
export function namedForm(parts: readonly [string, string][], listed: readonly string[], options: { acro?: string; onPage?: readonly string[] } = {}): Uint8Array {
  const ids = new Map(parts.map(([name], at) => [name, `${firstObject(1) + at} 0 R`]));
  const refer = (text: string) => text.replace(/\{([A-Za-z0-9-]+)\}/g, (_, name: string) => ids.get(name) ?? `{${name}}`);
  const list = (names: readonly string[]) => names.map((name) => ids.get(name)!).join(' ');
  return formPdf(
    parts.map(([, text]) => refer(text)),
    { annots: [list(options.onPage ?? listed)], fields: list(listed), acro: options.acro },
  );
}

/** PDF syntax for a value read from qpdf's JSON, references followed (for small drawing resources only). */
function pdfValue(objects: Json, value: unknown, depth = 0): string {
  if (depth > 8) throw new Error('Too deep.');
  if (typeof value === 'string' && /^\d+ \d+ R$/.test(value)) return pdfValue(objects, valueOf(objects, value), depth + 1);
  if (typeof value === 'string' && value.startsWith('u:')) return `(${value.slice(2).replace(/[()\\]/g, (c) => `\\${c}`)})`;
  if (typeof value === 'string' && value.startsWith('b:')) return `<${value.slice(2)}>`;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map((item) => pdfValue(objects, item, depth + 1)).join(' ')}]`;
  return `<< ${Object.entries(value as Record<string, unknown>)
    .map(([key, item]) => `${key} ${pdfValue(objects, item, depth + 1)}`)
    .join(' ')} >>`;
}

/** Each piece of text PDF.js finds in a drawing: its string, size, and x and y in the drawing's own space. */
export type Found = { str: string; size: number; x: number; y: number };

/**
 * The text PDF.js finds in the `index`th widget named `name`: its normal drawing lifted onto a page of its own the size
 * of its /BBox and 100 pt more a side, with its resources, and read with PDF.js's text extraction (which does not read widget drawings).
 */
/** A /BBox widened by 100 pt a side, so PDF.js keeps text whose origin is just outside it (a line cut by the box). */
const margin = (bbox: unknown) => {
  const [a, b, c, d] = bbox as number[];
  return `[${Math.min(a!, c!) - 100} ${Math.min(b!, d!) - 100} ${Math.max(a!, c!) + 100} ${Math.max(b!, d!) + 100}]`;
};

export async function drawnText(bytes: Uint8Array, name: string, index = 0): Promise<Found[]> {
  const { found, objects } = await widgetsByName(bytes);
  const widget = found.filter((each) => each.name === name)[index]!;
  const ap = valueOf(objects, widget.dict['/AP']) as Record<string, unknown>;
  const dict = valueOf(objects, ap['/N']) as Record<string, unknown>;
  const page = pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox ${margin(dict['/BBox'])} /Contents 4 0 R /Resources ${pdfValue(objects, dict['/Resources'] ?? {})} >>`,
    stream(widget.drawing),
  ]);
  const doc = await openPdf(page);
  const content = await (await doc.getPage(1)).getTextContent();
  await doc.loadingTask.destroy();
  return (content.items as { str?: string; transform?: number[] }[])
    .filter((item) => item.str !== undefined && item.str.trim() !== '')
    .map((item) => ({ str: item.str!, size: item.transform![0]!, x: item.transform![4]!, y: item.transform![5]! }));
}
