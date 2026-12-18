// Shared by the re-pack count's tests (bound-stream-unpacking): encoders for every counted shape, one-page files whose
// drawing has a chosen filter, a protected file whose drawing keeps its own /Crypt step, and what qpdf stores.

import { deflateSync } from 'node:zlib';
import { expect } from 'vitest';
import { finished } from '../../src/engines/qpdf';
import { makeQpdf, writePdf, type Objects } from './page-tree-helpers';

export const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
export const password = 'open-sesame';

/** Shapes of task 1.1: the stream's dictionary keys and its raw data, each unpacking to `drawing`. */
export const drawing = Buffer.from('0 0 m 100 100 l S\n'.repeat(40));
export const hex = (bytes: Buffer) => Buffer.from(`${bytes.toString('hex')}>`);
export function ascii85(bytes: Buffer): Buffer {
  let out = '';
  for (let at = 0; at < bytes.length; at += 4) {
    const chunk = Buffer.alloc(4);
    bytes.copy(chunk, 0, at, Math.min(at + 4, bytes.length));
    let value = chunk.readUInt32BE(0);
    const take = Math.min(4, bytes.length - at);
    if (value === 0 && take === 4) {
      out += 'z';
      continue;
    }
    const digits: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      digits.unshift(String.fromCharCode(33 + (value % 85)));
      value = Math.floor(value / 85);
    }
    out += digits.slice(0, take + 1).join('');
  }
  return Buffer.from(`${out}~>`);
}
export const runLength = (bytes: Buffer) => {
  const parts: Buffer[] = [];
  for (let at = 0; at < bytes.length; at += 128) {
    const chunk = bytes.subarray(at, at + 128);
    parts.push(Buffer.from([chunk.length - 1]), chunk);
  }
  parts.push(Buffer.from([128]));
  return Buffer.concat(parts);
};
/** LZW of `bytes` with 9-bit codes only (a clear code every 200 entries), early change 1. */
export function lzw(bytes: Buffer): Buffer {
  const codes: number[] = [256];
  let entries = 0;
  for (const byte of bytes) {
    codes.push(byte);
    entries += 1;
    if (entries === 200) {
      codes.push(256);
      entries = 0;
    }
  }
  codes.push(257);
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const code of codes) {
    value = (value << 9) | code;
    bits += 9;
    while (bits >= 8) {
      out.push((value >> (bits - 8)) & 0xff);
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out.push((value << (8 - bits)) & 0xff);
  return Buffer.from(out);
}
export const flate = deflateSync(drawing, { level: 1 });
export const predicted = deflateSync(Buffer.concat(Array.from({ length: 40 }, (_, row) => Buffer.from([0, ...Buffer.from(`row ${String(row).padStart(3, '0')} ....`)]))), { level: 1 });
export const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

export const shapes: { name: string; dict: string; data: Buffer; counted: boolean }[] = [
  { name: '/FlateDecode', dict: '/Filter /FlateDecode', data: flate, counted: false },
  { name: '/Fl', dict: '/Filter /Fl', data: flate, counted: false },
  { name: '/LZW', dict: '/Filter /LZW', data: lzw(drawing), counted: true },
  { name: '[/LZW]', dict: '/Filter [/LZW]', data: lzw(drawing), counted: true },
  { name: '/A85', dict: '/Filter /A85', data: ascii85(drawing), counted: true },
  { name: '/AHx', dict: '/Filter /AHx', data: hex(drawing), counted: true },
  { name: '[/AHx /Fl]', dict: '/Filter [/AHx /Fl]', data: hex(flate), counted: true },
  { name: '[/LZWDecode] with predictor parameters', dict: '/Filter [/LZWDecode] /DecodeParms [<< /Predictor 2 /Columns 4 >>]', data: lzw(drawing), counted: true },
  { name: '/FlateDecode with predictor parameters', dict: '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 12 >>', data: predicted, counted: false },
  { name: '[/FlateDecode]', dict: '/Filter [/FlateDecode]', data: flate, counted: true },
  { name: '[/Fl]', dict: '/Filter [/Fl]', data: flate, counted: true },
  { name: '[/FlateDecode] with predictor parameters', dict: '/Filter [/FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 12 >>]', data: predicted, counted: true },
  { name: '/LZWDecode', dict: '/Filter /LZWDecode', data: lzw(drawing), counted: true },
  { name: '/ASCII85Decode', dict: '/Filter /ASCII85Decode', data: ascii85(drawing), counted: true },
  { name: '/ASCIIHexDecode', dict: '/Filter /ASCIIHexDecode', data: hex(drawing), counted: true },
  { name: '[/ASCIIHexDecode /FlateDecode]', dict: '/Filter [/ASCIIHexDecode /FlateDecode]', data: hex(flate), counted: true },
  { name: '[/ASCII85Decode /FlateDecode]', dict: '/Filter [/ASCII85Decode /FlateDecode]', data: ascii85(flate), counted: true },
  { name: '[/FlateDecode /ASCII85Decode]', dict: '/Filter [/FlateDecode /ASCII85Decode]', data: deflateSync(ascii85(drawing), { level: 1 }), counted: true },
  { name: '/RunLengthDecode', dict: '/Filter /RunLengthDecode', data: runLength(drawing), counted: false },
  { name: '[/ASCIIHexDecode /RunLengthDecode]', dict: '/Filter [/ASCIIHexDecode /RunLengthDecode]', data: hex(runLength(drawing)), counted: false },
  { name: '/DCTDecode', dict: '/Filter /DCTDecode', data: jpeg, counted: false },
  { name: '[/FlateDecode /DCTDecode]', dict: '/Filter [/FlateDecode /DCTDecode]', data: deflateSync(jpeg, { level: 1 }), counted: false },
];

/** A one-page file whose drawing is object 4 with this shape; `metadata` adds a Flate catalog `/Metadata` (object 5). */
export function shapeFile(dict: string, data: Buffer, metadata?: string): Uint8Array {
  const objects: Objects = new Map([
    [1, `<< /Type /Catalog /Pages 2 0 R${metadata ? ' /Metadata 5 0 R' : ''} >>`],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'],
    [4, `<< ${dict} /Length ${data.length} >>\nstream\n${latin1(data)}\nendstream`],
  ]);
  if (metadata) {
    const xmp = deflateSync(Buffer.from(metadata), { level: 1 });
    objects.set(5, `<< /Type /Metadata /Subtype /XML /Filter /FlateDecode /Length ${xmp.length} >>\nstream\n${latin1(xmp)}\nendstream`);
  }
  return writePdf(objects);
}

/** Every stream of a file as qpdf reads it (decrypted, never unpacked): its dictionary and raw data, by object id. */
export async function storedStreams(bytes: Uint8Array, passwordArgs: string[]): Promise<{ id: string; dict: Record<string, unknown>; raw: Buffer }[]> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { code } = qpdf.call([...passwordArgs, '--json=2', '--json-key=qpdf', '--decode-level=none', '--json-stream-data=inline', '/in.pdf', '/s.json']);
  expect(finished(code)).toBe(true);
  const parsed = JSON.parse(new TextDecoder().decode(qpdf.read('/s.json'))) as { qpdf: [unknown, Record<string, { stream?: { dict: Record<string, unknown>; data?: string } }>] };
  return Object.entries(parsed.qpdf[1])
    .filter(([key, entry]) => key.startsWith('obj:') && entry.stream)
    .map(([key, entry]) => ({ id: key.slice(4), dict: entry.stream!.dict, raw: Buffer.from(entry.stream!.data ?? '', 'base64') }));
}

/**
 * A protected file (AES-256) whose drawing is `[/Crypt /FlateDecode]` with the Identity crypt filter over `data`: an
 * incremental update to a file qpdf protected redefines the drawing object (stored as written, as Identity asks), with
 * the trailer's /Encrypt and /ID kept. qpdf will not write a stream's own /Crypt step itself.
 */
export async function withCryptStream(data: Buffer): Promise<Uint8Array> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', shapeFile('/Filter /FlateDecode', data));
  qpdf.call(['--object-streams=disable', '--encrypt', `--user-password=${password}`, `--owner-password=${password}`, '--bits=256', '--', '/in.pdf', '/out.pdf']);
  const text = latin1(qpdf.read('/out.pdf'));
  const contents = /\/Contents (\d+) 0 R/.exec(text)![1];
  const previous = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)![1]);
  const trailer = text.slice(text.lastIndexOf('trailer'));
  const keep = (key: string) => (key === 'ID' ? /\/ID\s*\[[^\]]*\]/ : new RegExp(`/${key} \\d+ \\d+ R`)).exec(trailer)?.[0] ?? '';
  const size = Number(/\/Size (\d+)/.exec(trailer)![1]);
  const at = text.length;
  let update = `${contents} 0 obj\n<< /Filter [/Crypt /FlateDecode] /DecodeParms [<< /Type /CryptFilterDecodeParms /Name /Identity >> null] /Length ${data.length} >>\nstream\n${latin1(data)}\nendstream\nendobj\n`;
  const table = at + update.length;
  update += `xref\n${contents} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size} ${keep('Root')} ${keep('Encrypt')} ${keep('ID')} /Prev ${previous} >>\nstartxref\n${table}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(text + update, 'latin1'));
}

export const isDrawing = (dict: Record<string, unknown>) => dict['/Type'] !== '/Metadata';
export const isMetadata = (dict: Record<string, unknown>) => dict['/Type'] === '/Metadata';


/**
 * LZW codes written as qpdf's decoder reads them (9 to 12 bits, most significant first, early change 1 unless given):
 * `codes` in order; the width follows the entries the decoder adds, and 256 resets it.
 */
export function lzwCodes(codes: readonly number[], earlyChange: 0 | 1 = 1): Buffer {
  let width = 9;
  let size = 0;
  let last = 256;
  let value = 0n;
  let bits = 0;
  const out: number[] = [];
  for (const code of codes) {
    value = (value << BigInt(width)) | BigInt(code);
    bits += width;
    while (bits >= 8) {
      out.push(Number((value >> BigInt(bits - 8)) & 0xffn));
      bits -= 8;
    }
    value &= (1n << BigInt(bits)) - 1n;
    if (code === 256) {
      width = 9;
      size = 0;
    } else if (code !== 257 && last !== 256) {
      const next = 258 + size;
      size += 1;
      const change = next + earlyChange;
      if (change === 511 || change === 1023 || change === 2047) width += 1;
    }
    last = code;
  }
  if (bits > 0) out.push(Number((value << BigInt(8 - bits)) & 0xffn));
  return Buffer.from(out);
}

/** LZW codes for `bytes` zeros: runs of 0, 258, 259, … (each one longer than the last), a clear code before the table fills. */
export function lzwZeroCodes(bytes: number): number[] {
  const codes: number[] = [];
  let made = 0;
  while (made < bytes) {
    codes.push(256, 0);
    made += 1;
    // Entries 258 + 0 … : code 258 + k gives k + 2 zeros; stop before the table's last entry.
    for (let k = 0; 258 + k < 4095 && made < bytes; k += 1) {
      codes.push(258 + k);
      made += k + 2;
    }
  }
  codes.push(257);
  return codes;
}

const built = new Map<string, Uint8Array>();
/** Built once per test file: crafted files are slow to pack. */
export function once(name: string, make: () => Uint8Array): Uint8Array {
  let bytes = built.get(name);
  if (!bytes) {
    bytes = make();
    built.set(name, bytes);
  }
  return bytes;
}

const zeros = (size: number) => Buffer.alloc(size);
/** `size` zeros packed by Flate at level 9 (about a thousandth of their size). */
export const flateZeros = (size: number) => deflateSync(zeros(size), { level: 9 });

/**
 * The crafted files of task 1.2, each past the re-pack budget at reading: one per counted shape that can pass it
 * (256 MiB of zeros), a 1-bit `/Predictor 2` array over 64 MiB, Flate over ASCII85, LZW with clear codes, and the
 * catalog's /Metadata of 512 MiB.
 */
export function craftedRepack(): { name: string; bytes: () => Uint8Array; protected?: true }[] {
  const big = 256 * 1024 * 1024;
  const one = () => once('one', () => new Uint8Array(flateZeros(big)));
  return [
    { name: '[/FlateDecode]', bytes: () => once('[/FlateDecode]', () => shapeFile('/Filter [/FlateDecode]', Buffer.from(one()))) },
    { name: '[/Fl]', bytes: () => once('[/Fl]', () => shapeFile('/Filter [/Fl]', Buffer.from(one()))) },
    { name: '[/ASCIIHexDecode /FlateDecode]', bytes: () => once('hex', () => shapeFile('/Filter [/ASCIIHexDecode /FlateDecode]', hex(Buffer.from(one())))) },
    { name: '[/ASCII85Decode /FlateDecode]', bytes: () => once('a85', () => shapeFile('/Filter [/ASCII85Decode /FlateDecode]', ascii85(Buffer.from(one())))) },
    { name: '[/FlateDecode /ASCII85Decode]', bytes: () => once('fa85', () => shapeFile('/Filter [/FlateDecode /ASCII85Decode]', deflateSync(Buffer.alloc(64 * 1024 * 1024, 'z'), { level: 9 }))) },
    { name: 'LZW with clear codes', bytes: () => once('lzw', () => shapeFile('/Filter /LZWDecode', lzwCodes(lzwZeroCodes(big)))) },
    {
      name: '[/FlateDecode] with /Predictor 2 at 1 bit, 8 columns',
      bytes: () => once('pred', () => shapeFile('/Filter [/FlateDecode] /DecodeParms [<< /Predictor 2 /Colors 1 /BitsPerComponent 1 /Columns 8 >>]', flateZeros(64 * 1024 * 1024))),
    },
    { name: 'the catalog /Metadata of 512 MiB', bytes: () => once('meta', () => metadataFile(flateZeros(512 * 1024 * 1024))) },
  ];
}

/** A one-page file whose catalog's /Metadata (object 5) is `/FlateDecode` over `data`. */
export function metadataFile(data: Buffer): Uint8Array {
  const objects: Objects = new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R /Metadata 5 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'],
    [4, '<< /Length 0 >>\nstream\n\nendstream'],
    [5, `<< /Type /Metadata /Subtype /XML /Filter /FlateDecode /Length ${data.length} >>\nstream\n${latin1(data)}\nendstream`],
  ]);
  return writePdf(objects);
}

/** Two-letter text of `size` bytes (`a` and `b` in a fixed order): hex digits, and slow for Flate at level 9. */
export function twoLetters(size: number): Buffer {
  const out = Buffer.alloc(size);
  let seed = 1;
  for (let at = 0; at < size; at += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    out[at] = (seed >>> 16) & 1 ? 0x61 : 0x62;
  }
  return out;
}

/**
 * Stage 2 security's overlapping shape: `count` stream objects nested one inside the next's data, the innermost over
 * `bulk`, every `/Length` right (direct, or `indirect` as an object after them), and the cross-reference table placing
 * each at its own header inside its parent's data. The catalog names them all. The stated lengths add up to about
 * `count` times the file's size.
 */
export function nestedFile(count: number, bulk: Buffer, filter = '', { indirect = false }: { indirect?: boolean } = {}): Uint8Array {
  const first = 10;
  const lengthOf = (number: number) => first + count + (number - first);
  let data = bulk;
  const headers: number[] = [];
  const lengths = new Map<number, number>();
  for (let number = first + count - 1; number >= first; number -= 1) {
    const length = indirect ? `${lengthOf(number)} 0 R` : String(data.length);
    const head = Buffer.from(`${number} 0 obj\n<< ${filter} /Length ${length} >>\nstream\n`, 'latin1');
    headers.unshift(head.length);
    lengths.set(number, data.length);
    data = Buffer.concat([head, data, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
  }
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n', 'latin1')];
  const offsets = new Map<number, number>();
  let at = parts[0]!.length;
  const add = (number: number, body: string) => {
    offsets.set(number, at);
    const bytes = Buffer.from(`${number} 0 obj\n${body}\nendobj\n`, 'latin1');
    parts.push(bytes);
    at += bytes.length;
  };
  const refs = Array.from({ length: count }, (_, index) => `${first + index} 0 R`).join(' ');
  add(1, `<< /Type /Catalog /Pages 2 0 R /Nested [${refs}] >>`);
  add(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>');
  let inner = at;
  for (let index = 0; index < count; index += 1) {
    offsets.set(first + index, inner);
    inner += headers[index]!;
  }
  parts.push(data);
  at += data.length;
  if (indirect) for (let number = first; number < first + count; number += 1) add(lengthOf(number), String(lengths.get(number)));
  const max = Math.max(...offsets.keys()) + 1;
  let table = `xref\n0 ${max}\n0000000000 65535 f \n`;
  for (let number = 1; number < max; number += 1) table += offsets.has(number) ? `${String(offsets.get(number)).padStart(10, '0')} 00000 n \n` : '0000000000 65535 f \n';
  parts.push(Buffer.from(`${table}trailer\n<< /Size ${max} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
  return new Uint8Array(Buffer.concat(parts));
}
