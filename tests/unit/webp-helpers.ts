// Builds WebP files for the tests: chunks put together by hand around a real bitstream from the fixtures.

import { readFileSync } from 'node:fs';

export const webpFixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/webp-tiff/${name}`));

/** The chunks of a WebP file, in order. */
export function chunksOf(bytes: Uint8Array): { id: string; data: Uint8Array }[] {
  const out: { id: string; data: Uint8Array }[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = 8 + view.getUint32(4, true);
  for (let at = 12; at + 8 <= end; ) {
    const size = view.getUint32(at + 4, true);
    out.push({ id: String.fromCharCode(...bytes.subarray(at, at + 4)), data: bytes.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  return out;
}

/** A RIFF WEBP file of the given chunks, then `after` (bytes past the RIFF). */
export function webpOf(chunks: { id: string; data: Uint8Array }[], after: Uint8Array = new Uint8Array()): Uint8Array {
  const body: number[] = [...new TextEncoder().encode('WEBP')];
  for (const chunk of chunks) {
    body.push(...new TextEncoder().encode(chunk.id), chunk.data.length & 0xff, (chunk.data.length >> 8) & 0xff, (chunk.data.length >> 16) & 0xff, chunk.data.length >>> 24, ...chunk.data);
    if (chunk.data.length & 1) body.push(0);
  }
  const size = body.length;
  return Uint8Array.from([...new TextEncoder().encode('RIFF'), size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, size >>> 24, ...body, ...after]);
}

/** A VP8X header chunk: flags and canvas size. */
export function vp8x(flags: number, width: number, height: number): { id: string; data: Uint8Array } {
  const w = width - 1;
  const h = height - 1;
  return { id: 'VP8X', data: Uint8Array.from([flags, 0, 0, 0, w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff]) };
}

/** A lossy WebP with marker texts in EXIF (with a MakerNote), XMP, an unknown chunk and bytes after the RIFF. */
export function webpWithDetails(marker: string): Uint8Array {
  const vp8 = chunksOf(webpFixture('lossy.webp')).find((chunk) => chunk.id === 'VP8 ')!;
  const exif = Uint8Array.from([...new TextEncoder().encode('MM\0*\0\0\0\x08'), ...new TextEncoder().encode(`${marker}-EXIF-MAKERNOTE ${marker}-GPS-12.34`)]);
  return webpOf(
    [vp8x(0x08 | 0x04, 64, 48), vp8, { id: 'EXIF', data: exif }, { id: 'XMP ', data: new TextEncoder().encode(`<x:xmpmeta>${marker}-XMP</x:xmpmeta>`) }, { id: 'ZZZZ', data: new TextEncoder().encode(`${marker}-UNKNOWN`) }],
    new TextEncoder().encode(`${marker}-AFTER-RIFF`),
  );
}
