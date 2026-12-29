// Page count and file info: one PDF in, one text report out, which the page shows too (add-text-tools, design decision
// 2). Nothing is changed and no PDF is made. qpdf reads the encryption first, from the visitor's file; everything else
// comes from the dictionaries of a plain copy: page sizes, the document's own details (/Info), and whether it holds
// bookmarks, a form, attached files, signatures, scripts, tags, fonts and pictures.
//
// Only what the file says is reported. A signature is counted, never checked; the details are whatever the program
// that made the file wrote. qpdf's encryption answer can hold a recovered opening password: only the four things named
// in `encryptionIn` are taken from it, and the answer is let go there.
//
// Bounded: qpdf's listing is capped (qpdf-dicts.ts), every walk visits an object once with no recursion, and every
// list and value in the report has a limit.

import { countJob, inspectPdf, spendOpening } from '../inspect';
import { readPages, type PagesRead } from '../pages';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { finished, saidInvalidPassword } from '../qpdf';
import { isDict, isRef, outOfMemoryHere, type Dict } from '../qpdf-dicts';
import { passwordArgsFor } from '../qpdf-json';
import type { Engine, EngineModule, Inspector } from '../types';
import { formatSize, number, pageCount } from '../../widget/format';
import { ReportWriter, reportValue } from '../../widget/report';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

type Options = { passwords?: unknown };

/** The most page sizes and font names listed, and the most letters of one detail. */
export const listedSizes = 20;
export const listedFonts = 40;
const detailLetters = 1_000;

/** What a file with restrictions may ask readers not to allow, by qpdf's names, in plain words. */
const restrictionWords: readonly [string, string][] = [
  ['printlow', 'printing'],
  ['printhigh', 'printing at full quality'],
  ['extract', 'copying text and pictures'],
  ['modifyother', 'changing the content'],
  ['modifyannotations', 'adding notes'],
  ['modifyforms', 'filling in forms'],
  ['modifyassembly', 'moving, adding or taking out pages'],
];

export type Encryption = { encrypted: false } | { encrypted: true; method: string; refused: string[] };

/** The encryption, from qpdf's `--json-key=encrypt` answer: whether, how, and what is not allowed. Nothing else is read or kept. */
export function encryptionIn(out: string): Encryption | undefined {
  let answer: unknown;
  try {
    answer = JSON.parse(out);
  } catch (error) {
    // The error is dropped, never carried: it could quote the answer. Running out of memory goes through.
    if (outOfMemoryHere(error)) throw error;
    return undefined;
  }
  if (!isDict(answer) || !isDict(answer.encrypt)) return undefined;
  const { encrypted, parameters, capabilities } = answer.encrypt;
  if (typeof encrypted !== 'boolean') return undefined;
  if (!encrypted) return { encrypted };
  const { method, bits } = isDict(parameters) ? parameters : ({} as Dict);
  const cipher = typeof method === 'string' && method.startsWith('AES') ? 'AES' : method === 'RC4' ? 'RC4' : 'an unnamed method';
  const allowed = isDict(capabilities) ? capabilities : {};
  const refused = restrictionWords.filter(([key]) => allowed[key] === false).map(([, words]) => words);
  // With no printing at all, "at full quality" says nothing more.
  return { encrypted, method: typeof bits === 'number' ? `${cipher}, ${number(bits)} bits` : cipher, refused: refused.includes('printing') ? refused.filter((words) => words !== 'printing at full quality') : refused };
}

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A PDF date ("D:20240305143005+05'30'") in words, or undefined when it is not one. */
export function dateWords(text: string): string | undefined {
  const match = /^(?:D:)?(\d{4})(?:(\d{2})(?:(\d{2})(?:(\d{2})(?:(\d{2})(\d{2})?)?)?)?)?(?:(Z)[\d']*|([+-])(\d{2})'?(\d{2})?'?)?$/.exec(text.trim());
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, zulu, sign, offsetHours, offsetMinutes] = match;
  const monthName = month === undefined ? undefined : months[Number(month) - 1];
  if (month !== undefined && monthName === undefined) return undefined;
  if (day !== undefined && (Number(day) < 1 || Number(day) > 31)) return undefined;
  if (Number(hour ?? 0) > 23 || Number(minute ?? 0) > 59 || Number(second ?? 0) > 59) return undefined;
  const date = [day === undefined ? undefined : String(Number(day)), monthName, year].filter(Boolean).join(' ');
  if (hour === undefined) return date;
  const zone = zulu ? ' (UTC)' : sign ? ` (UTC${sign}${offsetHours}:${offsetMinutes ?? '00'})` : '';
  return `${date}, ${hour}:${minute ?? '00'}${second === undefined ? '' : `:${second}`}${zone}`;
}

/** One of the document's own details as words for the report. */
function detail(value: unknown, date = false): string {
  if (value === undefined || value === null) return 'Not given';
  if (typeof value !== 'string' || !value.startsWith('u:')) return 'Could not be read';
  const text = value.slice(2);
  const words = reportValue((date ? dateWords(text.slice(0, 64)) : undefined) ?? text, detailLetters);
  return words === '' ? 'Not given' : words;
}

/** The paper names known by their size in points, shorter side first. */
const papers: readonly [string, number, number][] = [
  ['A3', 841.89, 1190.55],
  ['A4', 595.28, 841.89],
  ['A5', 419.53, 595.28],
  ['Letter', 612, 792],
  ['Legal', 612, 1008],
  ['Tabloid', 792, 1224],
];

/** A page's size in millimetres, with its paper's name when it has one and which way round it is. */
export function sizeWords(width: number, height: number): string {
  const mm = (points: number) => number(Math.round((points * 25.4) / 72));
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  const paper = papers.find(([, across, down]) => Math.abs(across - short) <= 2 && Math.abs(down - long) <= 2);
  const way = width > height ? ', wider than tall' : '';
  return `${mm(width)} by ${mm(height)} mm${paper ? ` (${paper[0]}${way})` : ''}`;
}

/** The page sizes in the order they first appear, each with how many pages have it. */
export function pageSizes(pages: PagesRead['pages']): string[] {
  const counts = new Map<string, number>();
  for (const { place } of pages) {
    const words = sizeWords(place.width, place.height);
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  if (counts.size === 1) return [[...counts.keys()][0]!];
  const all = [...counts];
  const listed = all.slice(0, listedSizes).map(([words, count]) => `${words}: ${pageCount(count)}`);
  const rest = all.slice(listedSizes);
  if (rest.length > 0) listed.push(`${number(rest.length)} more sizes: ${pageCount(rest.reduce((sum, [, count]) => sum + count, 0))}`);
  return listed;
}

/** What the file holds, counted from its dictionaries, each object looked at once. */
export function contentsOf(read: PagesRead) {
  const objects = read.objects!;
  const resolve = (value: unknown): unknown => {
    if (!isRef(value)) return value;
    const entry = objects.get(value);
    return entry && 'value' in entry ? entry.value : undefined;
  };
  const dictOf = (value: unknown): Dict | undefined => {
    const found = resolve(value);
    return isDict(found) ? found : undefined;
  };
  const trailer = read.trailer ?? {};
  const catalog = dictOf(trailer['/Root']) ?? {};
  const info = dictOf(trailer['/Info']) ?? {};

  /** The nodes a tree reaches from `start` by `next`, each once: `count` says how much a node holds. */
  const walk = (start: unknown, next: (node: Dict) => unknown[], count: (node: Dict) => number): number => {
    const seen = new Set<unknown>();
    const waiting = [start];
    let total = 0;
    while (waiting.length > 0) {
      const value = waiting.pop();
      const node = dictOf(value);
      // A node written in place is its own object, so seen by itself.
      const key = isRef(value) ? value : node;
      if (!node || seen.has(key)) continue;
      seen.add(key);
      total += count(node);
      for (const each of next(node)) if (each !== undefined && each !== null) waiting.push(each);
    }
    return total;
  };
  const listOf = (value: unknown): unknown[] => {
    const found = resolve(value);
    return Array.isArray(found) ? found : [];
  };

  const outlines = dictOf(catalog['/Outlines']);
  const bookmarks = outlines ? walk(outlines['/First'], (node) => [node['/Next'], node['/First']], () => 1) : 0;

  // An array shared by many nodes or pages is looked at once.
  const seenLists = new Set<string>();
  const once = (value: unknown): unknown[] => {
    if (isRef(value)) {
      if (seenLists.has(value)) return [];
      seenLists.add(value);
    }
    return listOf(value);
  };
  const names = dictOf(catalog['/Names']);
  let attachments = names ? walk(names['/EmbeddedFiles'], (node) => once(node['/Kids']), (node) => Math.floor(once(node['/Names']).length / 2)) : 0;

  const acroForm = dictOf(catalog['/AcroForm']);
  let formBoxes = 0;
  const seenItems = new Set<string>();
  for (const { dict } of read.pages) {
    for (const each of once(dict['/Annots'])) {
      if (isRef(each)) {
        if (seenItems.has(each)) continue;
        seenItems.add(each);
      }
      const subtype = dictOf(each)?.['/Subtype'];
      if (subtype === '/Widget') formBoxes += 1;
      if (subtype === '/FileAttachment') attachments += 1;
    }
  }
  const form = acroForm !== undefined && (listOf(acroForm['/Fields']).length > 0 || acroForm['/XFA'] !== undefined);

  let [signatures, scripts, pictures, fontCount] = [0, false, 0, 0];
  const masks = new Set<unknown>();
  const images: string[] = [];
  const fonts = new Map<string, boolean>();
  const signature = (value: unknown) => isDict(value) && Array.isArray(resolve(value['/ByteRange'])) && value['/Contents'] !== undefined;
  for (const [id, entry] of objects) {
    if ('stream' in entry) {
      const { dict } = entry.stream;
      if (resolve(dict['/Subtype']) !== '/Image') continue;
      images.push(id);
      masks.add(dict['/SMask']);
      masks.add(dict['/Mask']);
      continue;
    }
    const { value } = entry;
    if (!isDict(value)) continue;
    // A signature is its own object, or, rarely, written inside its field.
    if (signature(value) || (!isRef(value['/V']) && signature(value['/V']))) signatures += 1;
    if (value['/S'] === '/JavaScript' || (isDict(value['/A']) && value['/A']['/S'] === '/JavaScript')) scripts = true;
    if (value['/Type'] !== '/Font' || value['/Subtype'] === '/CIDFontType0' || value['/Subtype'] === '/CIDFontType2') continue;
    fontCount += 1;
    // A composite font's own file is described by its one descendant.
    const described = value['/Subtype'] === '/Type0' ? (dictOf(listOf(value['/DescendantFonts'])[0]) ?? {}) : value;
    const descriptor = dictOf(described['/FontDescriptor']);
    const inside = value['/Subtype'] === '/Type3' || (descriptor !== undefined && ['/FontFile', '/FontFile2', '/FontFile3'].some((key) => descriptor[key] !== undefined));
    const base = resolve(value['/BaseFont']);
    const name = typeof base === 'string' ? reportValue(base.slice(1).replace(/^[A-Z]{6}\+/, ''), 100) : '';
    const words = name === '' ? 'A font with no name' : name;
    fonts.set(words, (fonts.get(words) ?? true) && inside);
  }
  const openAction = dictOf(catalog['/OpenAction']);
  if (names?.['/JavaScript'] !== undefined || openAction?.['/S'] === '/JavaScript') scripts = true;
  for (const id of images) if (!masks.has(id)) pictures += 1;

  const markInfo = dictOf(catalog['/MarkInfo']);
  return {
    info,
    version: catalog['/Version'],
    bookmarks,
    attachments,
    form,
    formBoxes,
    signatures,
    scripts,
    tags: markInfo?.['/Marked'] === true && catalog['/StructTreeRoot'] !== undefined,
    fonts,
    fontCount,
    pictures,
  };
}

/** The PDF version: the header's, or the catalog's when it names a later one. */
export function versionWords(file: Uint8Array, catalogVersion: unknown): string {
  const start = new TextDecoder('latin1').decode(file.subarray(0, 1024));
  const header = /%PDF-(\d\.\d)/.exec(start)?.[1];
  const later = typeof catalogVersion === 'string' ? /^\/(\d\.\d)$/.exec(catalogVersion)?.[1] : undefined;
  if (header && later) return Number(later) > Number(header) ? later : header;
  return header ?? later ?? 'Not given';
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('This tool takes one file.');
  const password = passwordFrom(options);
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  // The encryption, on a qpdf let go before the plain copy; the job's opening count is made on it (bound-object-streams).
  const passwordArgs = passwordArgsFor(password);
  const readEncryption = async () => {
    const reader = await freshQpdf(tools, file);
    const allowance = await countJob(reader, file, passwordArgs, tools);
    spendOpening(allowance);
    const { code, out, printed } = reader.call([...passwordArgs, '--json=2', '--json-key=encrypt', '/in.pdf']);
    if (!finished(code)) throw new Error(saidInvalidPassword(printed) ? 'A password did not open the file.' : 'qpdf could not read the file.');
    return { encryption: encryptionIn(out), allowance };
  };
  const { encryption, allowance } = await readEncryption();
  if (!encryption) throw new Error('qpdf could not read the file.');
  onProgress({ stage: 'reading', unit: 'file', done: 1, total: 1 });
  const { plain, pages } = await plainCopy(tools, file, password, allowance);
  onProgress({ stage: 'writing', percent: 40 });
  const read = await readPages(tools, plain, { objects: true });
  onProgress({ stage: 'writing', percent: 80 });
  const held = contentsOf(read);
  const { info } = held;
  const counted = (count: number) => (count === 0 ? 'None' : number(count));

  const report = new ReportWriter();
  report
    .heading('The file')
    .entry('Pages', number(pages))
    .entry('Page size', ...pageSizes(read.pages))
    .entry('File size', file.length < 1024 ? formatSize(file.length) : `${formatSize(file.length)} (${number(file.length)} bytes)`)
    .entry('PDF version', versionWords(file, held.version));
  report
    .heading('Details written in the file')
    .entry('Title', detail(info['/Title']))
    .entry('Author', detail(info['/Author']))
    .entry('Subject', detail(info['/Subject']))
    .entry('Keywords', detail(info['/Keywords']))
    .entry('Created', detail(info['/CreationDate'], true))
    .entry('Last changed', detail(info['/ModDate'], true))
    .entry('Program it was written in', detail(info['/Creator']))
    .entry('Program that made the PDF', detail(info['/Producer']));
  report.heading('Password and restrictions').entry('Password to open', password === undefined ? 'No' : 'Yes');
  if (encryption.encrypted) report.entry('Encryption', encryption.method);
  report.entry('Not allowed by the file', ...(encryption.encrypted && encryption.refused.length > 0 ? encryption.refused : ['Nothing']));
  report
    .heading('What is in it')
    .entry('Bookmarks', counted(held.bookmarks))
    .entry('Attached files', counted(held.attachments))
    .entry('Form', held.form ? (held.formBoxes > 0 ? `Yes, ${held.formBoxes === 1 ? '1 box' : `${number(held.formBoxes)} boxes and buttons`}` : 'Yes') : 'No')
    .entry('Signatures', held.signatures === 0 ? 'None' : `${number(held.signatures)}, not checked`)
    .entry('Scripts', held.scripts ? 'Yes' : 'No')
    .entry('Accessibility tags', held.tags ? 'Yes' : 'No')
    .entry('Pictures', counted(held.pictures))
    .entry('Fonts', ...fontWords(held.fonts, held.fontCount));
  const output = report.finish();
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

/** The fonts by name, each once, saying which are not inside the file. */
export function fontWords(fonts: ReadonlyMap<string, boolean>, count: number): string[] {
  if (count === 0) return ['None'];
  const all = [...fonts];
  const listed = all.slice(0, listedFonts).map(([name, inside]) => (inside ? name : `${name}, not inside the file`));
  if (all.length > listedFonts) listed.push(`and ${number(all.length - listedFonts)} more`);
  return listed;
}

export const inspect: Inspector = inspectPdf;
