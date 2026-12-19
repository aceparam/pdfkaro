// Crafted shapes for the opening count's tests (bound-object-streams, task 3.1), built in memory and never committed:
// object streams and cross-reference streams of chosen sizes, filters and predictors, and the shapes the design names
// (A6, DICT, ARR, KEA, W, WT, DUP, T1, junk after a clean end). Ported from the measurement scripts of the plan.

import { deflateRawSync, deflateSync } from 'node:zlib';
import { countFile, md5, objectKey, rc4, type OpeningTools } from '../../src/engines/opening';
import { nodeDecryptAesCbc } from './listing-estimate-helpers';

export const MiB = 1024 * 1024;
const latin1 = (text: string) => Buffer.from(text, 'latin1');

/** The count's tools as the worker gives them, in Node. */
export const openingTools: OpeningTools = { start: () => new DecompressionStream('deflate') as never, decryptAesCbc: nodeDecryptAesCbc };
export const count = (file: Uint8Array, tools: OpeningTools = openingTools) => countFile(file, tools);

const deflated = new Map<string, Buffer>();
/** `prefix` then `count` bytes of `byte`, deflated at level 9 (cached by its shape: building A-shapes is slow). */
export function deflatePadded(prefix: string, byte: number, count: number): Buffer {
  const key = `${prefix}|${byte}|${count}`;
  const hit = deflated.get(key);
  if (hit) return hit;
  const body = Buffer.alloc(prefix.length + count, byte);
  body.write(prefix, 0, 'latin1');
  const packed = deflateSync(body, { level: 9 });
  deflated.set(key, packed);
  return packed;
}

/** One object stream: its number, packed data, header numbers, the dictionary's filter text and extra keys. */
export type ObjStm = { num: number; packed: Uint8Array; n: number; first: number; filter?: string; dictExtra?: string; members: [number, number][] };

/** An object stream holding `objects` ([number, text]), then `pad` bytes of `padByte`, deflated. */
export function objstm(num: number, objects: [number, string][], pad = 0, padByte = 32, options: { filter?: string; dictExtra?: string; raw?: Uint8Array } = {}): ObjStm {
  let header = '';
  let body = '';
  for (const [object, text] of objects) {
    header += `${object} ${body.length} `;
    body += `${text} `;
  }
  const first = header.length + 1;
  const prefix = `${header}\n${body}`;
  const packed = options.raw ?? deflatePadded(prefix, padByte, pad);
  return { num, packed, n: objects.length, first, filter: options.filter, dictExtra: options.dictExtra, members: objects.map(([object], index) => [object, index]) };
}

export const basePlain: [number, string][] = [
  [1, '<< /Type /Catalog /Pages 2 0 R >>'],
  [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
  [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>'],
  [4, '<< /Length 14 >>\nstream\n0 0 m 9 9 l S\nendstream'],
];

/**
 * A PDF with plain objects (type 1), object streams and extra type-2 entries ([object, stream, index]), and one
 * cross-reference stream (W [1 4 4], unfiltered unless `packedXref`). `freeRows` adds that many free entries.
 */
export function buildPdf({
  plain = basePlain,
  streams = [],
  extra = [],
  trailerExtra = '',
  packedXref = false,
  freeRows = 0,
  junkAfterEof = '',
}: {
  plain?: [number, string][];
  streams?: ObjStm[];
  extra?: [number, number, number][];
  trailerExtra?: string;
  packedXref?: boolean;
  freeRows?: number;
  junkAfterEof?: string;
}): Uint8Array {
  const parts: Buffer[] = [latin1('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
  let at = parts[0]!.length;
  const entries = new Map<number, [number, number, number]>();
  const push = (bytes: Uint8Array) => {
    parts.push(Buffer.from(bytes));
    at += bytes.length;
  };
  for (const [num, text] of plain) {
    entries.set(num, [1, at, 0]);
    push(latin1(`${num} 0 obj\n${text}\nendobj\n`));
  }
  for (const s of streams) {
    entries.set(s.num, [1, at, 0]);
    push(latin1(`${s.num} 0 obj\n<< /Type /ObjStm /N ${s.n} /First ${s.first} ${s.filter ?? '/Filter /FlateDecode'} ${s.dictExtra ?? ''} /Length ${s.packed.length} >>\nstream\n`));
    push(s.packed);
    push(latin1('\nendstream\nendobj\n'));
    for (const [object, index] of s.members) if (!entries.has(object)) entries.set(object, [2, s.num, index]);
  }
  for (const [object, stream, index] of extra) entries.set(object, [2, stream, index]);
  let top = 0;
  for (const key of entries.keys()) top = Math.max(top, key + 1);
  const xrefNum = top;
  const total = xrefNum + 1 + freeRows;
  entries.set(xrefNum, [1, at, 0]);
  const rows = Buffer.alloc(total * 9);
  for (let n = 0; n < total; n++) {
    const e = entries.get(n);
    if (!e) {
      rows.writeUInt32BE(n === 0 ? 0 : 0, n * 9 + 1);
      rows.writeUInt32BE(n === 0 ? 65535 : 0, n * 9 + 5);
      continue;
    }
    rows[n * 9] = e[0];
    rows.writeUInt32BE(e[1], n * 9 + 1);
    rows.writeUInt32BE(e[2], n * 9 + 5);
  }
  const xrefAt = at;
  const data = packedXref ? deflateSync(rows) : rows;
  push(latin1(`${xrefNum} 0 obj\n<< /Type /XRef /W [1 4 4] /Index [0 ${total}] /Size ${total} /Root 1 0 R ${trailerExtra} ${packedXref ? '/Filter /FlateDecode' : ''} /Length ${data.length} >>\nstream\n`));
  push(data);
  push(latin1(`\nendstream\nendobj\nstartxref\n${xrefAt}\n%%EOF\n${junkAfterEof}`));
  return new Uint8Array(Buffer.concat(parts));
}

/** A6: one object stream of 128 MiB of spaces after one object (over its budget). */
export const a6 = (pad = 128 * MiB) => buildPdf({ streams: [objstm(10, [[11, 'null']], pad)] });

/** A dictionary of `keys` keys, all the same name (`/a 1`), `streams` times, deflated (DICT shapes). */
export function dictShape(keys: number, streams = 1): Uint8Array {
  const text = `<< ${'/a 1 '.repeat(keys)}>>`;
  const list: ObjStm[] = [];
  for (let i = 0; i < streams; i++) list.push(objstm(10 + 2 * i, [[11 + 2 * i, text]]));
  return buildPdf({ streams: list });
}

/** An array of `items` small numbers in one object (ARR shapes). */
export const arrayShape = (items: number) => buildPdf({ streams: [objstm(10, [[11, `[${'0 '.repeat(items)}]`]])] });

/** Runs the count and gives its units, or the answer's kind when it gives none. */
export async function unitsOf(file: Uint8Array, tools: OpeningTools = openingTools): Promise<number | string> {
  const answer = await count(file, tools);
  return answer.kind === 'within' || answer.kind === 'unreadable' ? answer.units : answer.kind;
}

/** A5: `streams` object streams of `pad` zeros each (40 of 128 MiB: 5.2 MB, over its budget many times). */
export const a5 = (streams = 40, pad = 128 * MiB) =>
  buildPdf({ streams: Array.from({ length: streams }, (_, i) => objstm(10 + 2 * i, [[11 + 2 * i, 'null']], pad, 0)) });

/** A plain stream of `bytes` incompressible bytes, numbered 5, to give a shape the file size a test needs. */
export function padding(bytes: number, seed = 1): [number, string] {
  const data = Buffer.alloc(bytes);
  let state = seed >>> 0;
  for (let i = 0; i < bytes; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[i] = state >>> 24;
  }
  return [5, `<< /Length ${bytes} >>\nstream\n${data.toString('latin1')}\nendstream`];
}

/** Dense shapes of stage 1 round 2: one object of `text`, in one object stream, with optional padding. */
export const oneObject = (text: string, pad?: [number, string]) => buildPdf({ plain: pad ? [...basePlain, pad] : basePlain, streams: [objstm(10, [[11, text]])] });

/** KEA: an array of `items` empty arrays. */
export const keaShape = (items: number) => oneObject(`[${'[]'.repeat(items)}]`);

/** UDICT: one dictionary of `keys` unique keys. */
export function udictShape(keys: number): Uint8Array {
  const parts: string[] = [];
  for (let i = 0; i < keys; i++) parts.push(`/k${i.toString(36)} 0`);
  return oneObject(`<< ${parts.join(' ')} >>`);
}

/** B1: `streams` small object streams of one object each. */
export const b1 = (streams: number) => buildPdf({ streams: Array.from({ length: streams }, (_, i) => objstm(10 + 2 * i, [[11 + 2 * i, '<< /A 1 >>']])) });

/** P1: `objects` tiny unreferenced objects, `each` to a stream. */
export function p1(objects: number, each = 100): Uint8Array {
  const streams: ObjStm[] = [];
  let num = 10;
  for (let made = 0; made < objects; made += each) {
    const stream = num++;
    const members: [number, string][] = [];
    for (let k = 0; k < each && made + k < objects; k++) members.push([num++, 'null']);
    streams.push(objstm(stream, members));
  }
  return buildPdf({ streams });
}

/** Adler-32 of `parts`, as zlib writes it. */
function adlerOf(parts: Buffer[]): Buffer {
  let a = 1;
  let b = 0;
  for (const part of parts)
    for (let i = 0; i < part.length; ) {
      const end = Math.min(part.length, i + 3800);
      for (; i < end; i++) {
        a += part[i]!;
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
  const out = Buffer.alloc(4);
  out.writeUInt32BE(((b << 16) | a) >>> 0);
  return out;
}

/** zlib data whose first block stores `stored` as it is (so its words show in the packed bytes), then `rest` deflated. */
export function storedThenDeflated(stored: string, rest: Buffer): Buffer {
  const text = latin1(stored);
  const head = Buffer.alloc(5);
  head.writeUInt16LE(text.length, 1);
  head.writeUInt16LE(~text.length & 0xffff, 3);
  return Buffer.concat([Buffer.from([0x78, 0x01]), head, text, deflateRawSync(rest, { level: 9 }), adlerOf([text, rest])]);
}

/**
 * A file of plain objects (`[number, bytes]`) and one unfiltered cross-reference stream (W [1 4 4]) whose rows give
 * each plain object's place and each `[object, stream, index]` of `packed`; any number not named is free.
 */
export function rawPdf(plain: [number, Buffer][], packed: [number, number, number][] = [], trailerExtra = ''): Uint8Array {
  const parts: Buffer[] = [latin1('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
  let at = parts[0]!.length;
  const entries = new Map<number, [number, number, number]>([[0, [0, 0, 65535]]]);
  for (const [num, body] of plain) {
    entries.set(num, [1, at, 0]);
    const object = Buffer.concat([latin1(`${num} 0 obj\n`), body, latin1('\nendobj\n')]);
    parts.push(object);
    at += object.length;
  }
  for (const [object, stream, index] of packed) entries.set(object, [2, stream, index]);
  const xrefNum = Math.max(...entries.keys()) + 1;
  entries.set(xrefNum, [1, at, 0]);
  const rows = Buffer.alloc((xrefNum + 1) * 9);
  for (const [n, [kind, a, b]] of entries) {
    rows[n * 9] = kind;
    rows.writeUInt32BE(a, n * 9 + 1);
    rows.writeUInt32BE(b, n * 9 + 5);
  }
  parts.push(latin1(`${xrefNum} 0 obj\n<< /Type /XRef /W [1 4 4] /Size ${xrefNum + 1} /Root 1 0 R ${trailerExtra} /Length ${rows.length} >>\nstream\n`), rows, latin1(`\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`));
  return new Uint8Array(Buffer.concat(parts));
}

const pagesObjects: [number, Buffer][] = [
  [1, latin1('<< /Type /Catalog /Pages 2 0 R >>')],
  [3, latin1('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>')],
];

/**
 * D1 (stage 2, security M1): object stream 10, holding the page tree's root as a dictionary of `keys` repeated keys,
 * whose dictionary gives `/Length` twice: a short one first, followed by `endstream` inside its first stored block,
 * then the real one, which qpdf keeps.
 */
export function doubledLength(keys: number, order: 'short-first' | 'real-only' = 'short-first'): Uint8Array {
  const stored = '2 0 %\nendstream\n';
  const packed = storedThenDeflated(stored, latin1(`<< /Type /Pages /Kids [3 0 R] /Count 1 ${'/a 1 '.repeat(keys)}>> `));
  const short = 2 + 5 + '2 0 %'.length;
  const lengths = order === 'short-first' ? `/Length ${short} /Length ${packed.length}` : `/Length ${packed.length}`;
  const stream = Buffer.concat([latin1(`<< /Type /ObjStm /N 1 /First ${stored.length} /Filter /FlateDecode ${lengths} >>\nstream\n`), packed, latin1('\nendstream')]);
  return rawPdf([...pagesObjects, [10, stream]], [[2, 10, 0]]);
}

/**
 * H1d (stage 2, security M2): as D1, but the object stream's `/Length` is a reference to object 9, which holds the real
 * length; `endstream` sits inside its first stored block.
 */
export function indirectLength(keys: number, pad = 0): Uint8Array {
  const stored = '2 0 %endstream\n';
  const packed = storedThenDeflated(stored, latin1(`<< /Type /Pages /Kids [3 0 R] /Count 1 ${'/a 1 '.repeat(keys)}>> `));
  const stream = Buffer.concat([latin1(`<< /Type /ObjStm /N 1 /First ${stored.length} /Filter /FlateDecode /Length 9 0 R >>\nstream\n`), packed, latin1('\nendstream')]);
  // Padding raises the budget, so the few bytes before that `endstream`, charged in doubt, fit it.
  const padded: [number, Buffer][] = pad > 0 ? [[5, latin1(padding(pad)[1])]] : [];
  return rawPdf([...pagesObjects, ...padded, [9, latin1(`${packed.length}`)], [10, stream]], [[2, 10, 0]]);
}

/**
 * The RC4 V 4 security handler qpdf 12.2 writes for `--allow-weak-crypto --encrypt --user-password= --owner-password=o
 * --bits=128 --use-aes=n --force-V4` with this `/ID`: an empty opening password, `/StmF` and `/StrF` `/StdCF` (RC4).
 */
export const rc4V4 = {
  id: '705187882f3e838ac2dfcc3f45619166',
  dict: '<< /CF << /StdCF << /AuthEvent /DocOpen /CFM /V2 /Length 16 >> >> /Filter /Standard /Length 128 /O <77b8fb098022d3ab34237ea5643c08710ea5123fc5f88bf993a68cca5f12b40f> /P -4 /R 4 /StmF /StdCF /StrF /StdCF /U <b0e5ed2015002abf1eb1fa93b11b16970122456a91bae5134273a6db134c87c4> /V 4 >>',
  O: '77b8fb098022d3ab34237ea5643c08710ea5123fc5f88bf993a68cca5f12b40f',
  P: -4,
} as const;

/** The file key of `rc4V4` for the empty opening password (ISO 32000 algorithm 2, R 4). */
export function rc4V4Key(): Uint8Array {
  const pad = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
  const p = Buffer.alloc(4);
  p.writeInt32LE(rc4V4.P);
  let hash = md5(new Uint8Array(Buffer.concat([pad, Buffer.from(rc4V4.O, 'hex'), p, Buffer.from(rc4V4.id, 'hex')])));
  for (let i = 0; i < 50; i++) hash = md5(hash.subarray(0, 16));
  return hash.subarray(0, 16);
}

/**
 * The RC4 V 4 A5 (security S-1): `streams` object streams of `pad` zeros each, in a file under `rc4V4`, each object
 * stream's crypt filter `/Identity` (stored as it is, so qpdf does not decrypt it), `/StdCF` (stored RC4-encrypted with
 * its object's key) or none given (stored as it is, so qpdf's RC4 of the file garbles it). Nothing else in the file is a
 * string or a stream qpdf would decrypt, and the page has no drawing.
 */
export function rc4V4A5(streams: number, pad: number, crypt: 'Identity' | 'StdCF' | 'none', object = 'null'): Uint8Array {
  const filter = crypt === 'none' ? '/Filter /FlateDecode' : `/Filter [/Crypt /FlateDecode] /DecodeParms [<< /Type /CryptFilterDecodeParms /Name /${crypt} >> null]`;
  const key = crypt === 'StdCF' ? rc4V4Key() : undefined;
  const list = Array.from({ length: streams }, (_, i) => {
    const made = objstm(10 + 2 * i, [[11 + 2 * i, object]], pad, 0, { filter });
    return key ? { ...made, packed: rc4(objectKey(key, made.num, 0, false), made.packed) } : made;
  });
  return buildPdf({
    plain: [...pagesObjects.map(([num, body]) => [num, body.toString('latin1')] as [number, string]), [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'], [5, rc4V4.dict]],
    streams: list,
    trailerExtra: `/Encrypt 5 0 R /ID [<${rc4V4.id}> <${rc4V4.id}>]`,
  });
}

/**
 * `base` (a `buildPdf` file) with `sections` cross-reference streams appended, each chained to the one before by
 * `/Prev` (X2, X3, W1, W40, WT2): each section's rows (W [1 4 4]) for `/Index [first count]`, then `pad` zeros, all
 * deflated once and given to every section alike.
 */
export function appendSections(base: Uint8Array, sections: number, { first = 0, count = 1, rows, pad = 0 }: { first?: number; count?: number; rows?: Buffer; pad?: number }): Uint8Array {
  const text = Buffer.from(base).toString('latin1');
  let prev = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
  const size = Number([...text.matchAll(/\/Size (\d+)/g)].pop()![1]);
  const body = Buffer.alloc(count * 9 + pad);
  (rows ?? Buffer.alloc(count * 9)).copy(body);
  const data = deflateSync(body, { level: 9 });
  const top = Math.max(size, first + count) + sections;
  const parts: Buffer[] = [Buffer.from(base)];
  let at = base.length;
  for (let k = 0; k < sections; k++) {
    const num = Math.max(size, first + count) + k;
    const head = latin1(`${num} 0 obj\n<< /Type /XRef /W [1 4 4] /Index [${first} ${count}] /Size ${top} /Root 1 0 R /Prev ${prev} /Filter /FlateDecode /Length ${data.length} >>\nstream\n`);
    const tail = latin1(`\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`);
    parts.push(head, data, tail);
    prev = at;
    at += head.length + data.length + tail.length;
  }
  return new Uint8Array(Buffer.concat(parts));
}

/**
 * OVL (stage 1 round 2): `depth` object streams, each stored unpacked inside the data of the one before, every one
 * placed by its own entry at its own header, each holding one `null`.
 */
export function overlapping(depth: number): Uint8Array {
  let inner = '';
  for (let k = depth - 1; k >= 0; k--) {
    const header = `${11 + 2 * k} 0\n`;
    const content = `${header}null ${inner}`;
    inner = `${10 + 2 * k} 0 obj\n<< /Type /ObjStm /N 1 /First ${header.length} /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`;
  }
  const plain: [number, string][] = [
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'],
  ];
  let file = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
  const entries = new Map<number, [number, number, number]>([[0, [0, 0, 65535]]]);
  for (const [num, text] of plain) {
    entries.set(num, [1, file.length, 0]);
    file += `${num} 0 obj\n${text}\nendobj\n`;
  }
  const start = file.length;
  file += inner;
  for (let k = 0; k < depth; k++) {
    entries.set(10 + 2 * k, [1, file.indexOf(`${10 + 2 * k} 0 obj\n<< /Type /ObjStm`, start), 0]);
    entries.set(11 + 2 * k, [2, 10 + 2 * k, 0]);
  }
  const xrefNum = 10 + 2 * depth;
  entries.set(xrefNum, [1, file.length, 0]);
  const rows = Buffer.alloc((xrefNum + 1) * 9);
  for (const [n, [kind, a, b]] of entries) {
    rows[n * 9] = kind;
    rows.writeUInt32BE(a, n * 9 + 1);
    rows.writeUInt32BE(b, n * 9 + 5);
  }
  const xrefAt = file.length;
  return new Uint8Array(
    Buffer.concat([
      latin1(`${file}${xrefNum} 0 obj\n<< /Type /XRef /W [1 4 4] /Size ${xrefNum + 1} /Root 1 0 R /Length ${rows.length} >>\nstream\n`),
      rows,
      latin1(`\nendstream\nendobj\nstartxref\n${xrefAt}\n%%EOF\n`),
    ]),
  );
}
