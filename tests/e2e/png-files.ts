// PNGs built for the browser tests of the shared PNG step and Image to PDF's picture work budget (bound-png-embedding,
// tasks 6.1 and 7.1). Small helpers of their own, so the browser tests do not load the unit tests' engine helpers.

import { crc32, deflateSync } from 'node:zlib';

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Uint8Array = new Uint8Array(0)): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function ihdr(width: number, height: number, colourType: number): Buffer {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data[8] = 8;
  data[9] = colourType;
  return chunk('IHDR', data);
}

/** An 8-bit PNG of `colourType` whose one IDAT chunk holds `zlib`. */
export const pngOf = (width: number, height: number, colourType: number, zlib: Uint8Array) =>
  Buffer.concat([signature, ihdr(width, height, colourType), chunk('IDAT', zlib), chunk('IEND')]);

const channels = (colourType: number) => ({ 0: 1, 2: 3, 4: 2, 6: 4 })[colourType as 0 | 2 | 4 | 6];

/** Rows of zeros, each with filter byte 0, packed by Node's zlib: a PNG of one colour, a few hundred KB for a large one. */
export function zerosPng(width: number, height: number, colourType: number): Buffer {
  return pngOf(width, height, colourType, deflateSync(Buffer.alloc((width * channels(colourType) + 1) * height), { level: 9 }));
}

/** A zlib stream of 1 MiB of zeros with its end cut off: a stream that never ends. */
export function cutShort(): Uint8Array {
  const whole = deflateSync(Buffer.alloc(1024 * 1024));
  return whole.subarray(0, whole.length - 10);
}

/** An RGB PNG of `width` × `height` with varied rows (filter 0), so its unpacked data is not one value. */
export function variedRgbPng(width: number, height: number, junkAfterStream = false): Buffer {
  const rowBytes = width * 3 + 1;
  const raw = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y++) for (let x = 1; x < rowBytes; x++) raw[y * rowBytes + x] = (x * 7 + y * 13 + ((x * y) >> 3)) & 255;
  const zlib = deflateSync(raw);
  // One byte after the zlib stream's checksum: the data read counts it (`read.trailing !== 4`), so the passed-through
  // path is not taken and the picture is decoded.
  return pngOf(width, height, 2, junkAfterStream ? Buffer.concat([zlib, Buffer.from([0x41])]) : zlib);
}

/** An RGB PNG of zeros with one byte after its zlib stream: a candidate to pass through, turned back at `read.trailing !== 4` and decoded. */
export function zerosRgbWithJunk(width: number, height: number): Buffer {
  const zlib = deflateSync(Buffer.alloc((width * 3 + 1) * height), { level: 9 });
  return pngOf(width, height, 2, Buffer.concat([zlib, Buffer.from([0x41])]));
}
