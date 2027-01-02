// Writing Office files (add-pdf-to-office, design decision 9): XML written piece by piece with every character made safe,
// packed into the zip a .docx, .xlsx or .pptx is. No macro, outside link, name or date is written, and the same parts
// give the same bytes every time. XML is packed by zlib.ts's writer at its quick level; pictures are stored as they are.
// Shared by PDF to Word, Excel and PowerPoint.

import { zlibDeflate, type Fflate } from './zlib';
import { OutputTooLarge } from '../widget/zip-limits';

/** The most XML one file holds unpacked, and the most bytes of pictures. */
export const maxOfficeXml = 256 * 1024 * 1024;
export const maxOfficePictures = 256 * 1024 * 1024;
/** The most parts one file holds: a zip that is not ZIP64 stops at 65,535. */
const maxParts = 60_000;

// Characters XML cannot hold at all, and the code points no text should.
// eslint-disable-next-line no-control-regex -- leaving control characters out is the point
const refused = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const marks: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': ' ', '\r': ' ', '\t': ' ' };

/** Words as they can stand in XML, in an element or in an attribute. Word and Excel read `_x0041_` as a letter, so one in the words is marked as not meant so. */
export const safe = (text: string): string =>
  text
    .replace(refused, '')
    .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
    .replace(/[&<>"\n\r\t]/g, (mark) => marks[mark]!);

/** A whole number for an attribute, never a fraction, an exponent or not a number. */
export const whole = (value: number, least = -0x7fffffff, most = 0x7fffffff): number => (Number.isFinite(value) ? Math.round(Math.min(most, Math.max(least, value))) : 0);

const encoder = new TextEncoder();

/**
 * The CRC-32 a zip gives for each of its files. png.ts has the same few lines: importing them from there would bring its
 * fax reader along.
 */
let crcTable: Uint32Array | undefined;
function crcOf(data: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value;
  });
  let crc = 0xffffffff;
  for (let at = 0; at < data.length; at++) crc = crcTable[(crc ^ data[at]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** One part's XML, written in pieces. */
export class Xml {
  private held: string[] = [];
  private letters = 0;
  private readonly done: Uint8Array[] = [];
  private bytes = 0;
  constructor(private readonly spend: (bytes: number) => void) {
    this.add('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n');
  }
  add(text: string): void {
    this.held.push(text);
    this.letters += text.length;
    if (this.letters > 256 * 1024) this.flush();
  }
  private flush(): void {
    const piece = encoder.encode(this.held.join(''));
    this.held = [];
    this.letters = 0;
    this.bytes += piece.length;
    this.spend(piece.length);
    this.done.push(piece);
  }
  finish(): Uint8Array {
    this.flush();
    const out = new Uint8Array(this.bytes);
    let at = 0;
    for (const piece of this.done) {
      out.set(piece, at);
      at += piece.length;
    }
    this.done.length = 0;
    return out;
  }
}

type Entry = { name: Uint8Array; data: Uint8Array; packed: boolean; crc: number; size: number };

/** An Office file's parts, and the lists every one of them needs. */
export class OfficeFile {
  private readonly entries: Entry[] = [];
  private readonly types = new Map<string, string>();
  private xml = 0;
  private pictures = 0;
  constructor(
    private readonly fflate: Fflate,
    private readonly limits = { xml: maxOfficeXml, pictures: maxOfficePictures },
  ) {}

  /** A part to write into; `put` it when done. */
  part(): Xml {
    return new Xml((bytes) => {
      this.xml += bytes;
      if (this.xml > this.limits.xml) throw new OutputTooLarge(this.limits.xml);
    });
  }
  /** Adds a part, with its kind in `[Content_Types].xml` when it is given. */
  put(name: string, xml: Xml | string, type?: string): void {
    if (type) this.types.set(`/${name}`, type);
    let data: Uint8Array;
    if (typeof xml === 'string') {
      const part = this.part();
      part.add(xml);
      data = part.finish();
    } else data = xml.finish();
    // A zlib stream without its two bytes before and four after is the plain deflate a zip holds.
    const packed = zlibDeflate(data, this.fflate).slice(2, -4);
    this.add(name, packed, true, data);
  }
  picture(name: string, data: Uint8Array): void {
    this.pictures += data.length;
    if (this.pictures > this.limits.pictures) throw new OutputTooLarge(this.limits.pictures);
    this.add(name, data, false, data);
  }
  private add(name: string, data: Uint8Array, packed: boolean, whole: Uint8Array): void {
    if (this.entries.length >= maxParts) throw new OutputTooLarge();
    this.entries.push({ name: encoder.encode(name), data, packed, crc: crcOf(whole), size: whole.length });
  }

  /** The whole file, with its list of parts first, as the programs expect. */
  finish(main: string, kind: string): Uint8Array {
    this.types.set(`/${main}`, kind);
    const types = [...this.types].map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join('');
    this.put('_rels/.rels', relations([{ id: 'rId1', type: 'officeDocument', target: main }]));
    this.put(
      '[Content_Types].xml',
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>${types}</Types>`,
    );
    this.entries.unshift(this.entries.pop()!);
    return zipped(this.entries);
  }
}

const relationsSpace = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** A part's list of the parts it uses. */
export const relations = (list: readonly { id: string; type: string; target: string }[]): string =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(({ id, type, target }) => `<Relationship Id="${id}" Type="${relationsSpace}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

/** A plain zip of these entries, every one dated 1 January 1980, the first day a zip can hold. */
function zipped(entries: readonly Entry[]): Uint8Array {
  const size = entries.reduce((sum, { name, data }) => sum + 76 + 2 * name.length + data.length, 22);
  if (size >= 0xffffffff) throw new OutputTooLarge();
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  const starts: number[] = [];
  let at = 0;
  /** What a file's own header and its line in the list both hold. */
  const common = ({ name, data, packed, crc, size: whole }: Entry, from: number) => {
    view.setUint16(from, 20, true);
    // Bit 11: the name is UTF-8.
    view.setUint16(from + 2, 0x0800, true);
    view.setUint16(from + 4, packed ? 8 : 0, true);
    view.setUint16(from + 6, 0, true);
    view.setUint16(from + 8, 0x0021, true);
    view.setUint32(from + 10, crc, true);
    view.setUint32(from + 14, data.length, true);
    view.setUint32(from + 18, whole, true);
    view.setUint16(from + 22, name.length, true);
  };
  for (const entry of entries) {
    starts.push(at);
    view.setUint32(at, 0x04034b50, true);
    common(entry, at + 4);
    out.set(entry.name, at + 30);
    out.set(entry.data, at + 30 + entry.name.length);
    at += 30 + entry.name.length + entry.data.length;
  }
  const list = at;
  for (const [index, entry] of entries.entries()) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    common(entry, at + 6);
    view.setUint32(at + 42, starts[index]!, true);
    out.set(entry.name, at + 46);
    at += 46 + entry.name.length;
  }
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - list, true);
  view.setUint32(at + 16, list, true);
  return out;
}
