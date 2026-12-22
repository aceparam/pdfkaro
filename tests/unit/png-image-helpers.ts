// Shared by the tests of the shared PNG step (bound-png-embedding): PNGs built chunk by chunk, with the shapes the
// design names (plain, palette, tRNS, interlaced, profiles, junk after the stream, one-byte IDAT chunks, header bombs).

import { crc32, deflateSync } from 'node:zlib';
import { Deflate, Inflate } from 'fflate';
import { allTools } from './engine-loads-helpers';
import type { EngineTools, InflateStart } from '../../src/engines/types';

export const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** One chunk with its length and CRC. */
export function chunk(type: string, data: Uint8Array = new Uint8Array(0)): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let at = 0; at < 4; at++) out[4 + at] = type.charCodeAt(at);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export function ihdr(width: number, height: number, depth: number, colourType: number, interlace = 0): Uint8Array {
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  data[8] = depth;
  data[9] = colourType;
  data[12] = interlace;
  return chunk('IHDR', data);
}

export const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

/** IDAT chunks holding `data`, split into chunks of `size` bytes (the whole data in one chunk when not given). */
export function idats(data: Uint8Array, size = data.length || 1): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let at = 0; at < data.length; at += size) out.push(chunk('IDAT', data.subarray(at, at + size)));
  if (out.length === 0) out.push(chunk('IDAT'));
  return out;
}

const channelsOf: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Filtered rows (filter 0 unless `filter` says) of a picture whose samples `sample(x, y, c)` gives, packed to `depth`. */
export function rows(width: number, height: number, colourType: number, depth: number, sample: (x: number, y: number, c: number) => number, filter = 0): Uint8Array {
  const channels = channelsOf[colourType]!;
  const rowBytes = Math.ceil((width * channels * depth) / 8);
  const out = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const base = y * (rowBytes + 1);
    out[base] = filter;
    let bit = 0;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        const value = sample(x, y, c) & ((1 << depth) - 1 || 0xffff);
        if (depth === 16) {
          out[base + 1 + (bit >> 3)] = (value >> 8) & 255;
          out[base + 2 + (bit >> 3)] = value & 255;
        } else out[base + 1 + (bit >> 3)]! |= value << (8 - depth - (bit & 7));
        bit += depth;
      }
    }
  }
  return out;
}

export type PngShape = {
  width: number;
  height: number;
  colourType: number;
  depth?: number;
  interlace?: number;
  /** The zlib stream as stored: made from `raw` at `level` when not given. */
  zlib?: Uint8Array;
  raw?: Uint8Array;
  level?: number;
  palette?: Uint8Array;
  trns?: Uint8Array;
  /** An iCCP chunk's whole data (name, zero, method, zlib data). */
  iccp?: Uint8Array;
  /** Bytes put after the zlib stream, inside the last IDAT. */
  junk?: Uint8Array;
  /** IDAT chunks of this many bytes. */
  split?: number;
  /** Chunks put after IHDR, before PLTE. */
  before?: Uint8Array[];
};

/** A PNG of the given shape; samples default to a gradient. */
export function png(shape: PngShape): Uint8Array {
  const depth = shape.depth ?? 8;
  const raw = shape.raw ?? rows(shape.width, shape.height, shape.colourType, depth, (x, y, c) => (x * 7 + y * 3 + c * 50) % 256);
  const stream = shape.zlib ?? deflateSync(raw, { level: shape.level ?? 6 });
  const data = shape.junk ? join(stream, shape.junk) : stream;
  return new Uint8Array(Buffer.concat([
    signature,
    ihdr(shape.width, shape.height, depth, shape.colourType, shape.interlace ?? 0),
    ...(shape.before ?? []),
    ...(shape.iccp ? [chunk('iCCP', shape.iccp)] : []),
    ...(shape.palette ? [chunk('PLTE', shape.palette)] : []),
    ...(shape.trns ? [chunk('tRNS', shape.trns)] : []),
    ...idats(data, shape.split),
    chunk('IEND'),
  ]));
}

/** A palette of `entries` colours. */
export function palette(entries: number): Uint8Array {
  const out = new Uint8Array(entries * 3);
  for (let at = 0; at < out.length; at++) out[at] = (at * 37) % 256;
  return out;
}

/** An iCCP chunk's data holding `profile`. */
export const iccpOf = (profile: Uint8Array, name = 'icc') => join(new TextEncoder().encode(name), new Uint8Array([0, 0]), deflateSync(profile));

/** fflate as the engines get it. */
export const fflate = { Inflate, Deflate };

/** Tools with the browser's decompressor (Node's), each start counted. */
export function countedTools(): { tools: EngineTools; starts: () => number; inflates: () => number } {
  let starts = 0;
  let inflates = 0;
  class CountedInflate extends Inflate {
    constructor(...given: ConstructorParameters<typeof Inflate>) {
      super(...given);
      inflates += 1;
    }
  }
  const start: InflateStart = () => {
    starts += 1;
    return new DecompressionStream('deflate') as unknown as ReturnType<InflateStart>;
  };
  return {
    tools: { ...allTools, fflate: async () => ({ Inflate: CountedInflate, Deflate }), inflateStream: async () => ({ start }) },
    starts: () => starts,
    inflates: () => inflates,
  };
}

/** Node's decompressor as `start`. */
export const nodeStart: InflateStart = () => new DecompressionStream('deflate') as unknown as ReturnType<InflateStart>;

/** Reads a big-endian Adler-32 of `data`. */
export function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** A zlib stream made only of stored blocks of at most 65,535 bytes, the last marked final. */
export function storedZlib(raw: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  for (let at = 0; at < raw.length || at === 0; at += 65535) {
    const part = raw.subarray(at, at + 65535);
    const last = at + 65535 >= raw.length;
    parts.push(new Uint8Array([last ? 1 : 0, part.length & 255, part.length >> 8, ~part.length & 255, (~part.length >> 8) & 255]), part);
    if (raw.length === 0) break;
  }
  const tail = new Uint8Array(4);
  new DataView(tail.buffer).setUint32(0, adler32(raw));
  parts.push(tail);
  return join(...parts);
}
