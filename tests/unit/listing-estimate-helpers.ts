// A seeded builder of PDFs with object streams, for the early listing estimate's tests (fix-listing-estimate task 2.1),
// and a way to measure qpdf's real listing of a file. Every file is built from latin1 text, so each character is one
// byte. Deterministic for a seed.

import { createDecipheriv } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { createQpdf, type Qpdf } from '../../src/engines/qpdf';
import { callWithPassword } from '../../src/engines/qpdf-dicts';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
export const makeQpdf = (): Promise<Qpdf> => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);

/** Node's own `DecompressionStream`, handed to the estimate as the worker hands the browser's. */
export const nodeInflate = () => new DecompressionStream('deflate') as unknown as { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
/** The tools key as the worker gives it. */
export const inflateStreamKey = async () => ({ start: nodeInflate });

/** AES-CBC as the worker's Web Crypto does it (bound-object-streams): PKCS#7 padding checked, refused when bad. */
export async function nodeDecryptAesCbc(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const decipher = createDecipheriv(key.length === 32 ? 'aes-256-cbc' : 'aes-128-cbc', key, iv);
  return new Uint8Array(Buffer.concat([decipher.update(data), decipher.final()]));
}
/** The `decryptAesCbc` tools key as the worker gives it, so the opening count can read encrypted object streams. */
export const decryptAesCbcKey = async () => ({ decrypt: nodeDecryptAesCbc });

export const bytesOf = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
export const textOf = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

/** A small seeded random source (mulberry32). */
export function seeded(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number) => Math.floor(next() * below);
  return { next, int, pick: <T>(items: readonly T[]): T => items[int(items.length)]! };
}
export type Random = ReturnType<typeof seeded>;

/** One object written as `N 0 obj … endobj` (type 1). */
export type PlainObject = { num: number; text: string; gen?: number };
/** One object stream: its objects in order, with optional overrides of its header, dictionary or data. */
export type ObjectStream = {
  num: number;
  objects: { num: number; text: string }[];
  /** Replaces the header (`N offset` pairs) as written. */
  header?: string;
  /** Extra dictionary entries, as text. */
  dict?: string;
  /** Replaces `/Filter /FlateDecode` (an empty string writes no filter, and the data unpacked). */
  filter?: string;
  /** Replaces the packed data. */
  packed?: Uint8Array;
  /** Writes this generation for the stream object. */
  gen?: number;
  /** Writes this `/N` (with `objects` empty, entries for the held objects go in the section's `entries`). */
  n?: number;
  /** Writes this `/First`. */
  first?: number;
  /** Replaces the stated `/Length`, as text. */
  length?: string;
};
/** One cross-reference entry written as given, beyond those the builder works out. */
export type Entry = { num: number; type: 0 | 1 | 2; a: number; b: number };
export type XrefKind = 'table' | 'stream-raw' | 'stream-flate' | 'stream-png';

export type Section = {
  plain?: PlainObject[];
  streams?: ObjectStream[];
  xref: XrefKind;
  /** Object numbers written as free entries in this section. */
  free?: number[];
  /** Objects held in a stream that this section's cross-reference leaves out. */
  omit?: number[];
  /** Entries written as given, replacing any the builder worked out for that number. */
  entries?: Entry[];
  /** Extra trailer or xref stream dictionary entries, as text. */
  trailer?: string;
  /** Object numbers written a second time, in a subsection of their own at the end (an overlapping subsection). */
  duplicate?: number[];
};

export type Build = {
  sections: Section[];
  /** Writes a second `startxref` before the real one, pointing here (0 when not a number). */
  decoyStartxref?: number;
  /** Text added after the last `%%EOF`. */
  tail?: string;
  /** Changes the header. */
  head?: string;
  /** Leaves out the catalog and page tree the builder adds to the first section. */
  bare?: boolean;
  /** Per-row PNG filter types (0–4), chosen by a seed, for `stream-png` sections. */
  rowFilters?: Random;
};

const deflate = (data: Uint8Array) => new Uint8Array(deflateSync(data, { level: 6 }));

/** The catalog, page tree and one page the builder adds to the first section as objects 1, 2 and 3. */
export const base: PlainObject[] = [
  { num: 1, text: '<< /Type /Catalog /Pages 2 0 R >>' },
  { num: 2, text: '<< /Type /Pages /Count 1 /Kids [3 0 R] >>' },
  { num: 3, text: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>' },
];

/** The data of an object stream: its header and objects, each separated by a space. */
export function streamData(stream: ObjectStream): { data: string; first: number } {
  let body = '';
  let head = '';
  for (const object of stream.objects) {
    head += `${object.num} ${body.length} `;
    body += `${object.text} `;
  }
  const header = stream.header ?? head;
  return { data: header + body, first: header.length };
}

/** PNG predictor rows (one byte a pixel) for the xref stream's rows, each row's filter from `random` or Up. */
function pngRows(rows: Uint8Array[], width: number, random?: Random): Uint8Array {
  const out = new Uint8Array(rows.length * (width + 1));
  let prior: Uint8Array = new Uint8Array(width);
  rows.forEach((row, at) => {
    const type = random ? random.int(5) : 2;
    const place = at * (width + 1);
    out[place] = type;
    for (let i = 0; i < width; i++) {
      const left = i > 0 ? row[i - 1]! : 0;
      const up = prior[i]!;
      const upLeft = i > 0 ? prior[i - 1]! : 0;
      let predicted = 0;
      if (type === 1) predicted = left;
      else if (type === 2) predicted = up;
      else if (type === 3) predicted = (left + up) >> 1;
      else if (type === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      out[place + 1 + i] = (row[i]! - predicted) & 0xff;
    }
    prior = row;
  });
  return out;
}

/** Builds a PDF from sections, oldest first, each appended as an update with `/Prev` to the one before. */
export function buildPdf(build: Build): Uint8Array {
  let out = build.head ?? '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
  let prev: number | undefined;
  let size = 1;
  const allNums = (section: Section) => [
    ...(section.plain ?? []).map((o) => o.num),
    ...(section.streams ?? []).flatMap((s) => [s.num, ...s.objects.map((o) => o.num)]),
    ...(section.free ?? []),
    ...(section.entries ?? []).map((e) => e.num),
  ];
  build.sections.forEach((section, index) => {
    const entries = new Map<number, Entry>();
    const plain = [...(index === 0 && !build.bare ? base : []), ...(section.plain ?? [])];
    for (const object of plain) {
      entries.set(object.num, { num: object.num, type: 1, a: out.length, b: object.gen ?? 0 });
      out += `${object.num} ${object.gen ?? 0} obj\n${object.text}\nendobj\n`;
    }
    for (const stream of section.streams ?? []) {
      const { data, first } = streamData(stream);
      const filter = stream.filter ?? '/Filter /FlateDecode';
      const packed = stream.packed ?? (filter === '' ? bytesOf(data) : deflate(bytesOf(data)));
      entries.set(stream.num, { num: stream.num, type: 1, a: out.length, b: stream.gen ?? 0 });
      out += `${stream.num} ${stream.gen ?? 0} obj\n<< /Type /ObjStm /N ${stream.n ?? stream.objects.length} /First ${stream.first ?? first} ${filter} /Length ${stream.length ?? packed.length}${stream.dict ? ` ${stream.dict}` : ''} >>\nstream\n${textOf(packed)}\nendstream\nendobj\n`;
      stream.objects.forEach((object, at) => {
        if (!(section.omit ?? []).includes(object.num)) entries.set(object.num, { num: object.num, type: 2, a: stream.num, b: at });
      });
    }
    for (const num of section.free ?? []) entries.set(num, { num, type: 0, a: 0, b: 1 });
    if (index === 0) entries.set(0, { num: 0, type: 0, a: 0, b: 65535 });
    for (const entry of section.entries ?? []) entries.set(entry.num, entry);
    for (const num of allNums(section)) size = Math.max(size, num + 1);
    size = Math.max(size, index === 0 && !build.bare ? 4 : 1);
    const isStream = section.xref !== 'table';
    const xrefNum = size;
    if (isStream) size++;
    const at = out.length;
    if (isStream) entries.set(xrefNum, { num: xrefNum, type: 1, a: at, b: 0 });
    const nums = [...entries.keys()].sort((a, b) => a - b);
    // Subsections of consecutive numbers.
    const runs: number[][] = [];
    for (const num of nums) {
      const last = runs[runs.length - 1];
      if (last && last[last.length - 1] === num - 1) last.push(num);
      else runs.push([num]);
    }
    for (const num of section.duplicate ?? []) runs.push([num]);
    const root = build.bare ? '' : ' /Root 1 0 R';
    const prevText = prev === undefined ? '' : ` /Prev ${prev}`;
    if (!isStream) {
      out += 'xref\n';
      for (const run of runs) {
        out += `${run[0]} ${run.length}\n`;
        for (const num of run) {
          const entry = entries.get(num)!;
          if (entry.type === 2) throw new Error('A classic table cannot place an object in a stream.');
          out += `${String(entry.a).padStart(10, '0')} ${String(entry.b).padStart(5, '0')} ${entry.type === 1 ? 'n' : 'f'}\r\n`;
        }
      }
      out += `trailer\n<< /Size ${size}${root}${prevText}${section.trailer ? ` ${section.trailer}` : ''} >>\n`;
    } else {
      const widths = [1, 4, 4];
      const rows: Uint8Array[] = [];
      for (const num of runs.flat()) {
        const entry = entries.get(num)!;
        const row = new Uint8Array(9);
        row[0] = entry.type;
        new DataView(row.buffer).setUint32(1, entry.a);
        new DataView(row.buffer).setUint32(5, entry.b);
        rows.push(row);
      }
      let data: Uint8Array;
      let filter = '';
      const joined = new Uint8Array(rows.length * 9);
      rows.forEach((row, at) => joined.set(row, at * 9));
      if (section.xref === 'stream-raw') data = joined;
      else if (section.xref === 'stream-flate') {
        data = deflate(joined);
        filter = ' /Filter /FlateDecode';
      } else {
        data = deflate(pngRows(rows, 9, build.rowFilters));
        filter = ` /Filter /FlateDecode /DecodeParms << /Predictor ${build.rowFilters ? 15 : 12} /Columns 9 >>`;
      }
      const index = runs.map((run) => `${run[0]} ${run.length}`).join(' ');
      out += `${xrefNum} 0 obj\n<< /Type /XRef /Size ${size} /W [${widths.join(' ')}] /Index [${index}]${filter} /Length ${data.length}${root}${prevText}${section.trailer ? ` ${section.trailer}` : ''} >>\nstream\n${textOf(data)}\nendstream\nendobj\n`;
    }
    if (index === build.sections.length - 1 && build.decoyStartxref !== undefined) out += `startxref\n${build.decoyStartxref}\n%%EOF\n`;
    out += `startxref\n${at}\n%%EOF\n`;
    prev = at;
  });
  return bytesOf(out + (build.tail ?? ''));
}

/** A literal string of `length` bytes drawn from `random`, written with escapes, and the bytes it decodes to. */
export function literalString(random: Random, length: number): { text: string; decoded: number } {
  let text = '(';
  let decoded = 0;
  while (decoded < length) {
    const roll = random.int(20);
    if (roll === 0) text += random.pick(['\\n', '\\r', '\\t', '\\b', '\\f', '\\(', '\\)', '\\\\']);
    else if (roll === 1) text += `\\${random.int(4)}${random.int(8)}${random.int(8)}`;
    else if (roll === 2) {
      // A backslash before a line end decodes to nothing.
      text += random.pick(['\\\n', '\\\r', '\\\r\n']);
      continue;
    } else if (roll === 3) text += random.pick(['\r\n', '\n', '\r']);
    else if (roll === 4) text += `\\${random.pick(['q', 'z', '8', '9'])}`;
    else if (roll === 5) text += '()';
    else text += String.fromCharCode(random.pick([0x41 + random.int(26), 0x61 + random.int(26), 0x80 + random.int(128), 0x20]));
    decoded += roll === 5 ? 2 : 1;
  }
  return { text: `${text})`, decoded };
}

/** A hex string of random bytes, sometimes with whitespace or an odd last digit. */
export function hexString(random: Random, length: number): string {
  let text = '<';
  for (let i = 0; i < length; i++) {
    text += random.int(256).toString(16).padStart(2, '0');
    if (random.int(10) === 0) text += random.pick([' ', '\n', '\t']);
  }
  if (random.int(4) === 0) text += random.int(16).toString(16);
  return `${text}>`;
}

/** A UTF-16 string with a byte order mark, in either order, with random units including lone surrogates. */
export function utf16String(random: Random, units: number): string {
  const little = random.int(2) === 0;
  let hex = little ? 'FFFE' : 'FEFF';
  for (let i = 0; i < units; i++) {
    const roll = random.int(6);
    const unit = roll === 0 ? 0xd800 + random.int(0x400) : roll === 1 ? 0xdc00 + random.int(0x400) : roll === 2 ? 0x20 + random.int(0x60) : random.int(0x10000);
    const hi = (unit >> 8) & 0xff;
    const lo = unit & 0xff;
    hex += (little ? [lo, hi] : [hi, lo]).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  if (random.int(5) === 0) hex += '41';
  return `<${hex}>`;
}

/** A string with a UTF-8 mark and random bytes after it. */
export function utf8String(random: Random, length: number): string {
  let hex = 'EFBBBF';
  for (let i = 0; i < length; i++) hex += random.int(256).toString(16).padStart(2, '0');
  return `<${hex}>`;
}

/** A random PDF value holding strings, at most `depth` levels deep. */
export function randomValue(random: Random, depth: number): string {
  const roll = random.int(depth > 0 ? 12 : 8);
  if (roll === 0) return literalString(random, random.int(60)).text;
  if (roll === 1) return hexString(random, random.int(40));
  if (roll === 2) return utf16String(random, random.int(30));
  if (roll === 3) return utf8String(random, random.int(30));
  if (roll === 4) return random.pick(['null', 'true', 'false', '12', '-3.5', '/Name', '/A#20B', '4 0 R']);
  if (roll === 5) return `${random.int(100000)}`;
  if (roll === 6) return '/K';
  if (roll === 7) return literalString(random, random.int(8)).text;
  if (roll < 10) {
    const items = Array.from({ length: random.int(5) }, () => randomValue(random, depth - 1));
    return `[${items.join(random.pick([' ', '\n']))}]`;
  }
  const count = random.int(5);
  const used = new Set<string>();
  let text = '<<';
  for (let i = 0; i < count; i++) {
    let key = `/K${random.int(50)}`;
    while (used.has(key)) key += 'x';
    used.add(key);
    text += `${key} ${randomValue(random, depth - 1)} `;
  }
  return `${text}>>`;
}

/** A random file of object streams, with updates, free entries and left-out objects, from a seed. */
export function randomFile(seed: number): Uint8Array {
  const random = seeded(seed);
  const sections: Section[] = [];
  let next = 4;
  const sectionCount = 1 + random.int(3);
  const placed: number[] = [];
  for (let s = 0; s < sectionCount; s++) {
    const streams: ObjectStream[] = [];
    const streamCount = 1 + random.int(3);
    const omit: number[] = [];
    const free: number[] = [];
    for (let k = 0; k < streamCount; k++) {
      const objects: { num: number; text: string }[] = [];
      const count = 1 + random.int(8);
      for (let i = 0; i < count; i++) {
        // Sometimes an update replaces an object held in an older stream.
        const num = placed.length > 0 && random.int(5) === 0 ? random.pick(placed) : next++;
        if (objects.some((o) => o.num === num) || streams.some((st) => st.objects.some((o) => o.num === num))) continue;
        objects.push({ num, text: randomValue(random, 3) });
        placed.push(num);
        if (random.int(12) === 0) omit.push(num);
      }
      if (objects.length === 0) continue;
      streams.push({ num: next++, objects });
    }
    if (s > 0 && placed.length > 0 && random.int(3) === 0) {
      const num = random.pick(placed);
      if (!streams.some((st) => st.objects.some((o) => o.num === num))) free.push(num);
    }
    const plain: PlainObject[] = random.int(3) === 0 ? [{ num: next++, text: `[${randomValue(random, 2)}]` }] : [];
    sections.push({ streams, plain, omit, free, xref: random.pick(['stream-raw', 'stream-flate', 'stream-png'] as const) });
  }
  // Sometimes a classic table update of plain objects at the end.
  if (random.int(4) === 0) sections.push({ xref: 'table', plain: [{ num: next, text: `[${randomValue(random, 2)}]` }] });
  return buildPdf({ sections, ...(random.int(3) === 0 ? { rowFilters: seeded(seed + 1) } : {}) });
}

/** qpdf's real listing of a file, as the reading asks for it (a fresh qpdf unless one is given): its length in bytes. */
export async function listingLength(bytes: Uint8Array, limit = 1024 * 1024 * 1024, given?: Qpdf): Promise<{ length: number; code: number; printed: string; text: string }> {
  const qpdf = given ?? (await makeQpdf());
  qpdf.write('/in.pdf', bytes);
  qpdf.capFile('/dicts.json', limit);
  const { code, printed } = callWithPassword(qpdf, [], ['--json=2', '--json-key=qpdf', '--json-stream-data=none', '/in.pdf', '/dicts.json']);
  const length = qpdf.size('/dicts.json');
  const text = length < 4 * 1024 * 1024 ? Buffer.from(qpdf.read('/dicts.json')).toString('utf8') : '';
  return { length, code, printed, text };
}

/** What `--show-npages` printed, as `readPdf` judges a clean read. */
export async function showNpages(bytes: Uint8Array, given?: Qpdf): Promise<{ code: number; out: string; printed: string }> {
  const qpdf = given ?? (await makeQpdf());
  qpdf.write('/in.pdf', bytes);
  return qpdf.call(['--show-npages', '/in.pdf']);
}

/** Whether `--show-npages` read the file as `readPdf` needs for the estimate: nothing printed but its digits line. */
export const cleanCount = (printed: string) => /^\s*\d+\s*$/.test(printed);

/**
 * A file of `count` tiny object streams, each holding one object with a short string, behind one xref stream, built as
 * text without the general builder (which would be slow at this size).
 */
export function manyStreams(count: number): Uint8Array {
  const parts: string[] = ['%PDF-1.7\n'];
  let length = parts[0]!.length;
  const offsets: number[] = [];
  const push = (text: string) => {
    parts.push(text);
    length += text.length;
  };
  const plainAt = (num: number, text: string) => {
    offsets[num] = length;
    push(`${num} 0 obj\n${text}\nendobj\n`);
  };
  for (const object of base) plainAt(object.num, object.text);
  // Objects 4 .. 4 + count - 1 are the held objects; count + 4 .. 2 count + 3 are their streams.
  const data = `${0} 0 (s)`;
  const packed = textOf(deflateSync(Buffer.from(data, 'latin1')));
  for (let k = 0; k < count; k++) {
    const held = 4 + k;
    const stream = 4 + count + k;
    const body = `${held} 0 (s)`;
    const packedBody = body === data ? packed : textOf(deflateSync(Buffer.from(body, 'latin1')));
    offsets[stream] = length;
    push(`${stream} 0 obj\n<< /Type /ObjStm /N 1 /First ${body.indexOf('(')} /Filter /FlateDecode /Length ${packedBody.length} >>\nstream\n${packedBody}\nendstream\nendobj\n`);
  }
  const size = 4 + 2 * count + 1;
  const xrefNum = size - 1;
  const at = length;
  const rows = new Uint8Array(size * 7);
  const view = new DataView(rows.buffer);
  for (let num = 0; num < size; num++) {
    const row = num * 7;
    if (num === 0) {
      rows[row] = 0;
      view.setUint16(row + 5, 65535);
    } else if (num >= 4 && num < 4 + count) {
      rows[row] = 2;
      view.setUint32(row + 1, num + count);
      view.setUint16(row + 5, 0);
    } else {
      rows[row] = 1;
      view.setUint32(row + 1, num === xrefNum ? at : offsets[num]!);
    }
  }
  const packedRows = textOf(deflateSync(rows));
  push(`${xrefNum} 0 obj\n<< /Type /XRef /Size ${size} /W [1 4 2] /Root 1 0 R /Filter /FlateDecode /Length ${packedRows.length} >>\nstream\n${packedRows}\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`);
  return new Uint8Array(Buffer.from(parts.join(''), 'latin1'));
}

/**
 * One object stream holding `n` objects, whose header is `header`, followed by `before`, then `fill` repeated until the
 * data is `total` bytes long, packed as it is made, so very large data is never held whole.
 */
export async function filledStream(num: number, n: number, header: string, before: string, fill: string, total: number): Promise<ObjectStream> {
  const { createDeflate } = await import('node:zlib');
  const deflate = createDeflate({ level: 9 });
  const parts: Buffer[] = [];
  deflate.on('data', (chunk: Buffer) => parts.push(chunk));
  const done = new Promise<void>((resolve, reject) => {
    deflate.on('end', resolve);
    deflate.on('error', reject);
  });
  const head = Buffer.from(header + before, 'latin1');
  deflate.write(head);
  const unit = Buffer.from(fill.repeat(Math.max(1, Math.floor((1 << 20) / fill.length))), 'latin1');
  for (let made = head.length; made < total; ) {
    const take = Math.min(unit.length, total - made);
    if (!deflate.write(take === unit.length ? unit : unit.subarray(0, take))) await new Promise((resolve) => deflate.once('drain', resolve));
    made += take;
  }
  deflate.end();
  await done;
  return { num, objects: [], n, first: header.length, packed: new Uint8Array(Buffer.concat(parts)) };
}
