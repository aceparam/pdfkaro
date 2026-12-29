// Adds a signature to a PDF as an incremental update (ISO 32000-1, 7.5.6): the file's own bytes are kept as they are,
// and the changed objects, a new cross-reference section and a new trailer go after them, so an earlier signature, which
// covers the bytes it was made over, still checks. qpdf writes every file again whole, so this one step is our own.
// What the file holds is read from qpdf's listing; only the newest cross-reference section is read from the bytes, to
// continue it in its own kind. Nothing of the file goes into an error.

import { isDict, isRef, type Dict, type Dictionaries } from './qpdf-dicts';
import { pageTree } from './page-tree';
import { OutputLimit } from './qpdf';
import { lastStartxref, maxSubsections, sectionAt } from './xref';

/**
 * How a file is signed: `append` to its own bytes; `copy` first, when it is protected or its newest cross-reference
 * section cannot be continued as it is (only a file with no earlier signature); or `refuse`, when that copy, or any
 * change, would break an earlier signature.
 */
export type SignRoute = 'append' | 'copy' | 'refuse';

type Resolve = (value: unknown) => unknown;
export const resolver = (listing: Dictionaries): Resolve => (value) => {
  if (!isRef(value)) return value;
  const entry = listing.objects.get(value);
  return entry && 'value' in entry ? entry.value : undefined;
};

/** What the listing says of earlier signatures: whether there is one, and whether one allows no further change. */
export function earlierSignatures(listing: Dictionaries): { signed: boolean; closed: boolean } {
  const resolve = resolver(listing);
  let signed = false;
  let closed = false;
  const noChange = (dict: unknown): boolean => isDict(dict) && resolve(dict['/P']) === 1;
  // References looked at once each, so many signatures sharing one long list add nothing.
  const looked = new Set<unknown>();
  const look = (dict: unknown): void => {
    if (!isDict(dict) || !Array.isArray(resolve(dict['/ByteRange']))) return;
    signed = true;
    const references = resolve(dict['/Reference']);
    if (!Array.isArray(references) || looked.has(references)) return;
    looked.add(references);
    for (const each of references) {
      const reference = resolve(each);
      // A certification, or a signature that locks the file, that allows no change at all.
      if (isDict(reference) && noChange(resolve(reference['/TransformParams']))) closed = true;
    }
  };
  for (const entry of listing.objects.values()) {
    const value = 'value' in entry ? entry.value : undefined;
    if (!isDict(value)) continue;
    look(value);
    // A signature written inside its field.
    if (isDict(value['/V'])) look(value['/V']);
    // A field whose signature, once made, allows no change at all.
    if (value['/FT'] === '/Sig' && value['/V'] !== undefined && noChange(resolve(value['/Lock']))) closed = true;
  }
  return { signed, closed };
}

/** The newest cross-reference section, when it reads plainly and its trailer names no encryption. */
function newestSection(file: Uint8Array): { prev: number; kind: 'table' | 'stream'; size: number } | undefined {
  // The header at the very start, so every offset in the file counts from its first byte.
  if (!(file[0] === 37 && file[1] === 80 && file[2] === 68 && file[3] === 70 && file[4] === 45)) return undefined;
  const prev = lastStartxref(file);
  if (prev === undefined) return undefined;
  const read = sectionAt(file, prev, maxSubsections);
  if (!read || read.dict.has('Encrypt')) return undefined;
  return { prev, kind: read.section.kind, size: read.section.size };
}

export function signRoute(file: Uint8Array, listing: Dictionaries): SignRoute {
  const { signed, closed } = earlierSignatures(listing);
  if (closed) return 'refuse';
  const plain = listing.clean === true && listing.trailer !== null && listing.trailer['/Encrypt'] === undefined && newestSection(file) !== undefined;
  return plain ? 'append' : signed ? 'refuse' : 'copy';
}

// ---------------------------------------------------------------------------
// Writing qpdf's values as PDF text, one byte a character.

// The characters PDFDocEncoding puts where Latin-1 has none, as qpdf reads and writes them (ISO 32000-1, D.2).
const pdfDoc = new Map<number, number>();
for (const [start, text] of [[0x18, '\u02d8\u02c7\u02c6\u02d9\u02dd\u02db\u02da\u02dc'], [0x80, '\u2022\u2020\u2021\u2026\u2014\u2013\u0192\u2044\u2039\u203a\u2212\u2030\u201e\u201c\u201d\u2018\u2019\u201a\u2122\ufb01\ufb02\u0141\u0152\u0160\u0178\u017d\u0131\u0142\u0153\u0161\u017e'], [0xa0, '\u20ac']] as const) {
  for (let at = 0; at < text.length; at++) pdfDoc.set(text.charCodeAt(at), start + at);
}
const hex = (bytes: string) => {
  let out = '';
  for (let at = 0; at < bytes.length; at++) out += bytes.charCodeAt(at).toString(16).padStart(2, '0');
  return out;
};

/** A text string as PDF holds it: PDFDocEncoding where every character has a place in it, as qpdf writes one, else UTF-16. */
export function textString(text: string): string {
  let body = '';
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    const place = pdfDoc.get(code) ?? (code < 0x18 || (code >= 0x20 && code < 0x7f) || (code > 0xa0 && code < 0x100 && code !== 0xad) ? code : undefined);
    if (place === undefined) {
      body = '\xfe\xff';
      for (let each = 0; each < text.length; each++) body += String.fromCharCode(text.charCodeAt(each) >> 8, text.charCodeAt(each) & 255);
      break;
    }
    body += String.fromCharCode(place);
  }
  return `<${hex(body)}>`;
}

const utf8 = new TextEncoder();
/** A name from qpdf's JSON: decoded text after a slash, or `n:` and the name as PDF writes it. */
export function nameText(name: string): string {
  if (name.startsWith('n:/')) return name.slice(2);
  let out = '/';
  for (const byte of utf8.encode(name.slice(1))) {
    const char = String.fromCharCode(byte);
    out += /[A-Za-z0-9._+\-*]/.test(char) ? char : `#${byte.toString(16).padStart(2, '0')}`;
  }
  return out;
}

function numberText(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value);
  return value.toFixed(10).replace(/\.?0+$/, '');
}

/** The most levels of arrays and dictionaries written; qpdf itself reads no deeper than 500. */
const deepest = 500;

/** One of qpdf's values as PDF text. */
export function valueText(value: unknown, depth = 0): string {
  if (depth > deepest) throw new Error('An object is nested too deeply.');
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return numberText(value);
  if (typeof value === 'string') {
    if (value.startsWith('u:')) return textString(value.slice(2));
    if (/^b:([0-9a-fA-F]{2})*$/.test(value)) return `<${value.slice(2)}>`;
    if (value.startsWith('/') || value.startsWith('n:/')) return nameText(value);
    if (isRef(value)) return value;
    throw new Error('qpdf gave an unexpected value.');
  }
  if (Array.isArray(value)) return `[${value.map((each) => valueText(each, depth + 1)).join(' ')}]`;
  if (isDict(value)) return `<<${Object.entries(value).map(([key, each]) => `${nameText(key)} ${valueText(each, depth + 1)}`).join(' ')}>>`;
  throw new Error('qpdf gave an unexpected value.');
}

// ---------------------------------------------------------------------------
// The update.

/** A PDF date in universal time. */
export function pdfDate(at: number): string {
  const digits = new Date(at).toISOString().replace(/\D/g, '').slice(0, 14);
  return `(D:${digits}+00'00')`;
}

/** The new file with room left for the signature, and where that room is. */
export type Unsigned = {
  out: Uint8Array<ArrayBuffer>;
  /** The first byte of the room's hex text (after its `<`), and how many characters it takes. */
  at: number;
  length: number;
};

const parts = (id: string) => {
  const [num, gen] = id.split(' ');
  return [Number(num), Number(gen)] as const;
};

/**
 * The file followed by the update that adds one signature field: an invisible box on page 1 (nothing is drawn), the
 * signature's own object with `room` bytes left for it, the page and the form's list that name the box, and a new
 * cross-reference section of the newest one's kind. `id` is 16 bytes for the file's new identifier.
 */
export function addSignatureField(file: Uint8Array, listing: Dictionaries, room: number, now: number, id: string): Unsigned {
  const section = newestSection(file);
  const { trailer } = listing;
  const tree = pageTree(listing);
  const resolve = resolver(listing);
  const rootRef = trailer?.['/Root'];
  const root = resolve(rootRef);
  const pageRef = 'pages' in tree ? tree.pages[0] : undefined;
  const page = resolve(pageRef);
  if (!section || !trailer || !isRef(rootRef) || !isDict(root) || pageRef === undefined || !isDict(page)) throw new Error('The file could not be read.');

  let next = Math.max(section.size, listing.max + 1);
  if (next + 3 > 8_388_608) throw new OutputLimit();
  const signature = next++;
  const field = next++;
  const fieldRef = `${field} 0 R`;
  /** The changed objects, by reference; a later change to one works on the earlier one's result. */
  const changed = new Map<string, unknown>();
  /** Adds the box to a list kept under `key`: the list's own object when it has one, else a new list in its holder. */
  const withBox = (holder: Dict, key: string): Dict => {
    const held = holder[key];
    const list = resolve(held);
    if (isRef(held) && Array.isArray(list)) {
      const now = changed.get(held) ?? list;
      changed.set(held, [...(now as unknown[]), fieldRef]);
      return holder;
    }
    return { ...holder, [key]: [...(Array.isArray(list) ? list : []), fieldRef] };
  };

  const newPage = withBox(page, '/Annots');
  if (newPage !== page) changed.set(pageRef, newPage);

  const formRef = root['/AcroForm'];
  const form = resolve(formRef);
  const oldForm: Dict = isDict(form) ? form : {};
  const names = new Set<unknown>();
  const fields = resolve(oldForm['/Fields']);
  if (Array.isArray(fields)) {
    for (const each of fields) {
      const top = resolve(each);
      if (isDict(top)) names.add(resolve(top['/T']));
    }
  }
  let count = 1;
  while (names.has(`u:Signature${count}`)) count++;
  const flags = resolve(oldForm['/SigFlags']);
  // Bit 1: the file holds a signature. Bit 2: changes must be added after it, not written over it.
  const newForm: Dict = { ...withBox(oldForm, '/Fields'), '/SigFlags': (typeof flags === 'number' && Number.isInteger(flags) ? flags & 0xffff : 0) | 3 };
  if (isRef(formRef) && isDict(form)) changed.set(formRef, newForm);
  else changed.set(rootRef, { ...root, '/AcroForm': newForm });

  // The update's text, one byte a character, and each object's place in it.
  const entries: { num: number; gen: number; at: number }[] = [];
  let text = '\n';
  const object = (num: number, gen: number, body: string) => {
    entries.push({ num, gen, at: file.length + text.length });
    text += `${num} ${gen} obj\n${body}\nendobj\n`;
    if (text.length > 2 * file.length + 16 * 1024 * 1024) throw new OutputLimit();
  };
  // Four numbers of ten digits, filled in once the update's length is known.
  const range = '[0 ********** ********** **********]';
  const head = `<</Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /M ${pdfDate(now)} /ByteRange `;
  object(signature, 0, `${head}${range} /Contents <${'0'.repeat(2 * room)}>>>`);
  const rangeAt = text.indexOf(range);
  const roomAt = rangeAt + range.length + ' /Contents <'.length;
  object(field, 0, `<</Type /Annot /Subtype /Widget /FT /Sig /T (Signature${count}) /V ${signature} 0 R /P ${pageRef} /Rect [0 0 0 0] /F 132>>`);
  for (const [ref, value] of changed) object(...parts(ref), valueText(value));

  const start = file.length + text.length;
  const oldId = resolve(trailer['/ID']);
  const firstId = Array.isArray(oldId) && typeof oldId[0] === 'string' ? valueText(oldId[0]) : `<${hex(id)}>`;
  const info = trailer['/Info'];
  const keys = (size: number) => `/Size ${size} /Root ${rootRef}${isRef(info) ? ` /Info ${info}` : ''} /ID [${firstId} <${hex(id)}>] /Prev ${section.prev}`;
  if (section.kind === 'table') {
    entries.sort((a, b) => a.num - b.num);
    text += 'xref\n';
    for (let at = 0; at < entries.length; ) {
      let end = at + 1;
      while (end < entries.length && entries[end]!.num === entries[end - 1]!.num + 1) end++;
      text += `${entries[at]!.num} ${end - at}\n`;
      for (; at < end; at++) text += `${String(entries[at]!.at).padStart(10, '0')} ${String(entries[at]!.gen).padStart(5, '0')} n \n`;
    }
    text += `trailer\n<<${keys(next)}>>\n`;
  } else {
    const table = next++;
    entries.push({ num: table, gen: 0, at: start });
    entries.sort((a, b) => a.num - b.num);
    let rows = '';
    const index: number[] = [];
    for (const [at, { num, gen, at: offset }] of entries.entries()) {
      if (at > 0 && entries[at - 1]!.num + 1 === num) index[index.length - 1]!++;
      else index.push(num, 1);
      let place = '';
      for (let left = offset, digit = 0; digit < 5; digit++, left = Math.floor(left / 256)) place = String.fromCharCode(left % 256) + place;
      rows += `\x01${place}${String.fromCharCode(gen >> 8, gen & 255)}`;
    }
    text += `${table} 0 obj\n<</Type /XRef /W [1 5 2] /Index [${index.join(' ')}] ${keys(next)} /Length ${rows.length}>>\nstream\n${rows}\nendstream\nendobj\n`;
  }
  text += `startxref\n${start}\n%%EOF\n`;

  const at = file.length + roomAt;
  const length = 2 * room;
  const total = file.length + text.length;
  // From the start to the `<`, and from after the `>` to the end: everything but the signature itself.
  const numbers = [at - 1, at + length + 1, total - (at + length + 1)];
  if (numbers.some((each) => each > 9_999_999_999)) throw new OutputLimit();
  const filled = `[0 ${numbers.map((each) => String(each).padEnd(10)).join(' ')}]`;
  text = text.slice(0, rangeAt) + filled + text.slice(rangeAt + range.length);
  const out = new Uint8Array(total);
  out.set(file);
  for (let each = 0; each < text.length; each++) out[file.length + each] = text.charCodeAt(each);
  return { out, at, length };
}

/** The SHA-256 of everything but the signature's own room, its brackets with it (its /ByteRange). */
export async function digestAround(subtle: SubtleCrypto, { out, at, length }: Unsigned): Promise<ArrayBuffer> {
  // Web Crypto takes one run of bytes, so the end is moved up beside the start while it is read, and put back, rather
  // than holding the file twice.
  const from = at - 1;
  const after = at + length + 1;
  const room = out.slice(from, after);
  out.copyWithin(from, after);
  try {
    return await subtle.digest('SHA-256', out.subarray(0, out.length - room.length));
  } finally {
    out.copyWithin(after, from, out.length - room.length);
    out.set(room, from);
  }
}
