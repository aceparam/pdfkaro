// The strict zlib helpers (fix-zlib-writer, task 2.1), checked on a stream fflate 0.8.3's streaming Deflate writes with
// a distance past its start, which Node's zlib refuses, and on a good one.

import { deflateSync, inflateSync } from 'node:zlib';
import { Deflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { fflateZlib, maxCheckedBytes, strictPdf, strictPng, twoValued } from './strict-flate';
import { fixture } from './thumbnail-helpers';
import { picturePdf } from './target-helpers';
import { crc32 } from 'node:zlib';

/** The first seed whose two-valued data fflate's streaming Deflate writes refused, and the stream. */
function faulty(level: 1 | 6 | 9, length: number): { data: Uint8Array; stream: Uint8Array } {
  for (let seed = 1; seed < 200; seed++) {
    const data = twoValued(seed, length);
    const stream = fflateZlib(data, level, Deflate);
    try {
      inflateSync(stream);
    } catch {
      return { data, stream };
    }
  }
  throw new Error('No seed gave a refused stream.');
}

function png(width: number, height: number, idat: Uint8Array): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))]));
}

describe('the strict zlib helpers', () => {
  it('counts every Flate stream of a PDF and names the one Node refuses', async () => {
    const bad = faulty(9, 64 * 64);
    const good = new Uint8Array(deflateSync(Buffer.from(bad.data)));
    const pdf = picturePdf(100, 100, [
      { entries: '/Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', data: good },
      { entries: '/Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter [/FlateDecode]', data: bad.stream },
    ]);
    const report = await strictPdf(pdf);
    expect(report.streams).toBe(2);
    expect(report.refused).toBe(1);
    expect(report.first).toMatch(/^7 0 R: .*invalid distance too far back/);
    const clean = await strictPdf(picturePdf(100, 100, [{ entries: '/Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', data: good }]));
    expect(clean).toEqual({ streams: 1, refused: 0 });
  });

  it('reads a PNG’s rows strictly, and refuses a faulty IDAT', () => {
    const width = 64;
    const height = 64;
    const bad = faulty(1, (width + 1) * height);
    const refused = strictPng(png(width, height, bad.stream));
    expect(refused).toMatchObject({ ok: false, message: expect.stringMatching(/invalid distance too far back/) });
    const rows = new Uint8Array((width + 1) * height);
    for (let row = 0; row < height; row++) rows.set(bad.data.subarray(row * (width + 1) + 1, (row + 1) * (width + 1)), row * (width + 1) + 1);
    const good = png(width, height, new Uint8Array(deflateSync(Buffer.from(rows))));
    expect(strictPng(good, rows)).toEqual({ ok: true, data: rows });
    expect(strictPng(good, new Uint8Array(rows.length))).toEqual({ ok: false, message: 'The rows are not the rows written.' });
    expect(strictPng(png(width, height, new Uint8Array(deflateSync(Buffer.alloc(10)))))).toMatchObject({ ok: false });
  });

  it('decrypts an encrypted PDF first, with its password or the empty one, and stops a bomb at its cap unrefused', { timeout: 60_000 }, async () => {
    const withPassword = await strictPdf(fixture('password.pdf'), 'open-sesame');
    expect(withPassword.streams).toBeGreaterThan(0);
    expect(withPassword.refused).toBe(0);
    const restricted = await strictPdf(fixture('restricted.pdf'));
    expect(restricted.streams).toBeGreaterThan(0);
    expect(restricted.refused).toBe(0);
    await expect(strictPdf(fixture('password.pdf'))).rejects.toThrow(/could not decrypt/);
    const bomb = await strictPdf(fixture('compress-flate-bomb.pdf'));
    expect(maxCheckedBytes).toBe(64 * 1024 * 1024);
    expect(bomb.large).toBeGreaterThan(0);
    expect(bomb.refused).toBe(0);
  });
});
