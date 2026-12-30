// Edit metadata: shows a PDF's title, author, subject and keywords in boxes, and writes the visitor's changes into both
// places a PDF keeps them, the information dictionary and the document's XMP record, so the two agree (add-details-tools,
// design decision 5). The old XMP record is replaced whole by a small one holding only these four, so whatever else it
// said is gone, as the page says. Everything else stays: the pages, the other entries of the information dictionary
// (dates, the program's name, a company's own entries), form, bookmarks, attached files. The new file has no password
// and no restrictions, as every tool that writes from the plain copy.
//
// The words never go into an error or a progress message.

import { acceptedAnswers, AnswerRefused, formKeyOf } from '../../widget/form-answers';
import { maxAnswer } from '../../widget/form-limits';
import { markUnnamed } from '../../widget/marks';
import { base64, followed, listingInspector, openDocument, shownWords, writeDocument, type DocumentRead, type ListedFields } from '../document';
import type { PlainSource } from '../pages';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { isDict, isRef, readRawStreams, type Dict } from '../qpdf-json';
import type { Engine, EngineModule, EngineTools, FormField, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

/** This tool's reading gives a list of boxes (add-form-fields). */
export const outcomes: EngineModule['outcomes'] = ['form-fields'];

type Options = { passwords?: unknown; answers?: unknown; fieldCount?: unknown; formKey?: unknown };

/** The four details, in the order shown: the information dictionary's key, the XMP property, and the box's label. */
export const details = [
  { key: '/Title', property: 'dc:title', label: 'Title' },
  { key: '/Author', property: 'dc:creator', label: 'Author' },
  { key: '/Subject', property: 'dc:description', label: 'Subject' },
  { key: '/Keywords', property: 'pdf:Keywords', label: 'Keywords' },
] as const;

/** The largest XMP record read for a detail the information dictionary does not have, in bytes. */
export const maxXmpRead = 1024 * 1024;
/** The longest stored detail copied into the new XMP record without being changed, in UTF-16 units. */
const maxCopied = 64 * 1024;

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decoded = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#([0-9]{1,7})|([a-z]{2,4}));/gi, (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (name !== undefined) return entities[name.toLowerCase()] ?? whole;
    const point = hex !== undefined ? parseInt(hex, 16) : Number(decimal);
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : whole;
  });

/**
 * One property of an XMP record under its usual prefix: the text of its element, or of the list items inside it (the
 * first for a title or a subject, which hold one item a language; all of them, joined, for authors), or the attribute
 * of that name. Plain searches, one pass each, over a record of at most `maxXmpRead` bytes. Undefined when it is not there.
 */
export function xmpValue(xml: string, property: string): string | undefined {
  let at = xml.indexOf(`<${property}`);
  while (at >= 0 && !/[\s/>]/.test(xml[at + property.length + 1] ?? '')) at = xml.indexOf(`<${property}`, at + 1);
  if (at >= 0) {
    const from = xml.indexOf('>', at);
    const to = from < 0 ? -1 : xml.indexOf(`</${property}>`, from);
    if (to < 0 || xml[from - 1] === '/') return undefined;
    const inner = xml.slice(from + 1, to);
    const items: string[] = [];
    for (let next = inner.indexOf('<rdf:li'); next >= 0; next = inner.indexOf('<rdf:li', next + 1)) {
      const start = inner.indexOf('>', next);
      const end = start < 0 ? -1 : inner.indexOf('</rdf:li>', start);
      if (end < 0) break;
      items.push(decoded(inner.slice(start + 1, end)).trim());
      if (property !== 'dc:creator') break;
      next = end;
    }
    const text = items.length > 0 ? items.join('; ') : inner.includes('<') ? '' : decoded(inner).trim();
    return text === '' ? undefined : text;
  }
  const quoted = new RegExp(`\\s${property}\\s?=\\s?(?:"([^"<]*)"|'([^'<]*)')`).exec(xml);
  const text = decoded(quoted?.[1] ?? quoted?.[2] ?? '').trim();
  return text === '' ? undefined : text;
}

/** An XMP record's text: UTF-8, or UTF-16 either way round, told by its mark or by the empty byte beside its first letter (XMP allows all three). */
export function xmpText(data: Uint8Array): string {
  const [first, second] = data;
  const big = (first === 0xfe && second === 0xff) || (first === 0 && second !== 0);
  const little = (first === 0xff && second === 0xfe) || (first !== 0 && second === 0);
  return new TextDecoder(big ? 'utf-16be' : little ? 'utf-16le' : 'utf-8').decode(data);
}

/** One detail as the file has it: the stored string as qpdf gives it, or the words found only in the XMP record. */
type Stored = { raw: unknown; fromXmp?: string };

/** The four details of a file, and the information dictionary they come from. */
type Details = { info: Dict; stored: Stored[] };

async function readDetails(tools: EngineTools, plain: Uint8Array, document: DocumentRead): Promise<Details> {
  const infoValue = followed(document, document.trailer['/Info']);
  const info = isDict(infoValue) ? infoValue : {};
  // The record is read whatever the information dictionary holds, by one qpdf, so what is started does not follow the
  // file. The plain copy holds it unpacked unless its filter is one qpdf does not take off; then it is not read.
  const reference = document.catalog['/Metadata'];
  const dict = document.streamDict(reference);
  const readable = isRef(reference) && dict !== undefined && dict['/Filter'] === undefined && typeof dict['/Length'] === 'number' && dict['/Length'] <= maxXmpRead;
  const id = readable ? reference : document.catalogId;
  let xml = '';
  for await (const found of readRawStreams(() => freshQpdf(tools, plain), [], [[id]])) {
    const data = found.get(id);
    if (data && data.length <= maxXmpRead) xml = xmpText(data);
  }
  return {
    info,
    stored: details.map(({ key, property }) => {
      const raw = followed(document, info[key]);
      if (raw !== undefined && raw !== null) return { raw };
      const fromXmp = xmpValue(xml, property);
      return fromXmp === undefined ? { raw: undefined } : { raw: undefined, fromXmp };
    }),
  };
}

/** The boxes: each detail with its present words; one a box cannot show is listed and left as it is. */
async function listDetails(tools: EngineTools, plain: Uint8Array, document: DocumentRead): Promise<ListedFields<Details>> {
  const plan = await readDetails(tools, plain, document);
  const fields = details.map(({ label }, index): FormField => {
    const { raw, fromXmp } = plan.stored[index]!;
    const value = shownWords(fromXmp === undefined ? raw : `u:${fromXmp}`);
    return value === undefined ? { kind: 'left', label, page: 1, why: 'cannot-check' } : { kind: 'text', label, page: 1, value, maxLength: maxAnswer, characters: 'any-letters' };
  });
  return { kind: 'form', fields, plan };
}

/** Text for XML: marks and control characters an XML file cannot hold as U+FFFD, and the three characters with a meaning written out. */
const escaped = (text: string) => markUnnamed(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The small XMP record that holds just these details; undefined when there is none of them. */
export function xmpRecord(words: ReadonlyMap<string, string>): string | undefined {
  const alternatives = (property: string) => `<${property}><rdf:Alt><rdf:li xml:lang="x-default">${escaped(words.get(property)!)}</rdf:li></rdf:Alt></${property}>`;
  const lines: string[] = [];
  if (words.has('dc:title')) lines.push(alternatives('dc:title'));
  if (words.has('dc:creator')) lines.push(`<dc:creator><rdf:Seq><rdf:li>${escaped(words.get('dc:creator')!)}</rdf:li></rdf:Seq></dc:creator>`);
  if (words.has('dc:description')) lines.push(alternatives('dc:description'));
  if (words.has('pdf:Keywords')) lines.push(`<pdf:Keywords>${escaped(words.get('pdf:Keywords')!)}</pdf:Keywords>`);
  if (lines.length === 0) return undefined;
  return [
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">',
    ...lines,
    '</rdf:Description></rdf:RDF></x:xmpmeta>',
    '<?xpacket end="w"?>',
  ].join('\n');
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Edit metadata takes one file.');
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  const source: PlainSource = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
  const document = await openDocument(tools, source.plain!);
  const listed = await listDetails(tools, source.plain!, document);
  if (listed.kind !== 'form') throw new Error('The details could not be read.');
  const answers = acceptedAnswers(listed.fields, formKeyOf(listed.fields), options);
  if (!answers) throw new AnswerRefused();
  const changed = new Map(answers.map(([field, value]) => [field, value as string]));
  // Every other entry stays as it was; each of the four is the visitor's words, else what the file had.
  const info: Dict = { ...listed.plan.info };
  const words = new Map<string, string>();
  details.forEach(({ key, property }, index) => {
    const { raw, fromXmp } = listed.plan.stored[index]!;
    const kept: unknown = fromXmp === undefined ? raw : `u:${fromXmp}`;
    const value = changed.has(index) ? `u:${changed.get(index)}` : kept;
    if (value === undefined || value === 'u:') delete info[key];
    else info[key] = value;
    if (typeof value === 'string' && value.startsWith('u:') && value.length > 2 && value.length <= maxCopied) words.set(property, value.slice(2));
  });
  const { catalog, catalogId, read, trailer } = document;
  const infoId = `${read.max + 1} 0 R`;
  const xmpId = `${read.max + 2} 0 R`;
  onProgress({ stage: 'writing', percent: 40 });
  const output = await writeDocument(
    tools,
    source,
    { size: file.length, pages: read.pages.length, max: read.max + 2 },
    (update) => {
      const root: Dict = { ...catalog };
      delete root['/Metadata'];
      const xmp = xmpRecord(words);
      if (xmp !== undefined) {
        update.entry(xmpId, { stream: { dict: { '/Type': '/Metadata', '/Subtype': '/XML' }, data: base64(new TextEncoder().encode(xmp)) } });
        root['/Metadata'] = xmpId;
      }
      update.entry(catalogId, { value: root });
      // A new object, never the old one changed in place: a damaged file can point its details at any object.
      update.entry(infoId, { value: info });
      update.trailer({ ...trailer, '/Info': infoId });
    },
    (percent) => onProgress({ stage: 'writing', percent: Math.min(40 + percent * 0.55, 95) }),
  );
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

export const inspect: Inspector = listingInspector(listDetails);
