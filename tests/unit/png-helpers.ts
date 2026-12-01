// Shared by the PNG writer's and Extract images' tests: a PNG read chunk by chunk, every CRC checked, only IHDR,
// PLTE, IDAT and IEND allowed, and its rows of samples unfiltered.

import { crc32, inflateSync } from 'node:zlib';
import { expect } from 'vitest';
import { unfilterRow } from '../../src/engines/png';

export type ReadPng = { width: number; height: number; depth: number; colourType: number; palette?: Uint8Array; idat: Uint8Array; types: string[]; rows: Uint8Array[] };

/** Reads a PNG chunk by chunk, checking each CRC, the order and the types; gives its rows of samples, unfiltered. */
export function readPng(png: Uint8Array): ReadPng {
  const bytes = Buffer.from(png);
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const types: string[] = [];
  const idats: Buffer[] = [];
  let header: Buffer | undefined;
  let palette: Uint8Array | undefined;
  let at = 8;
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    expect(bytes.readUInt32BE(at + 8 + length), `CRC of ${type}`).toBe(crc32(bytes.subarray(at + 4, at + 8 + length)));
    types.push(type);
    if (type === 'IHDR') header = data;
    if (type === 'PLTE') palette = new Uint8Array(data);
    if (type === 'IDAT') idats.push(data);
    at += 12 + length;
  }
  expect(at).toBe(bytes.length);
  expect(types[0]).toBe('IHDR');
  expect(types.at(-1)).toBe('IEND');
  for (const type of types) expect(['IHDR', 'PLTE', 'IDAT', 'IEND']).toContain(type);
  const width = header!.readUInt32BE(0);
  const height = header!.readUInt32BE(4);
  const depth = header![8]!;
  const colourType = header![9]!;
  expect([header![10], header![11], header![12]]).toEqual([0, 0, 0]);
  if (colourType === 3) expect(palette!.length).toBe(3 * 2 ** depth);
  else expect(palette).toBeUndefined();
  const idat = Buffer.concat(idats);
  const raw = inflateSync(idat);
  const channels = colourType === 2 ? 3 : 1;
  const rowBytes = Math.ceil((width * channels * depth) / 8);
  const bpp = Math.max(1, (channels * depth) >> 3);
  expect(raw.length).toBe((rowBytes + 1) * height);
  const rows: Uint8Array[] = [];
  let previous: Uint8Array = new Uint8Array(rowBytes);
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(raw.subarray(y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1)));
    expect(unfilterRow(raw[y * (rowBytes + 1)]!, row, previous, bpp)).toBe(true);
    rows.push(row);
    previous = row;
  }
  return { width, height, depth, colourType, palette, idat: new Uint8Array(idat), types, rows };
}

