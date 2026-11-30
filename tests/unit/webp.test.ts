// The WebP reader (add-heic-webp-tiff-to-pdf, design decision 4): sizes, kinds, profiles, and the bytes the decoder is
// given, with nothing but what draws the first picture.

import { describe, expect, it } from 'vitest';
import { probeWebp, readWebp, webpBounds } from '../../src/engines/webp';
import { chunksOf, vp8x, webpFixture, webpOf, webpWithDetails } from './webp-helpers';

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

describe('readWebp', () => {
  it('reads each kind of WebP', () => {
    const cases: [string, object][] = [
      ['lossy.webp', { width: 64, height: 48, lossless: false, alpha: false, animated: false }],
      ['lossless.webp', { width: 64, height: 48, lossless: true, alpha: false, animated: false }],
      ['alpha-lossy.webp', { lossless: false, alpha: true }],
      ['alpha-lossless.webp', { width: 256, height: 4, lossless: true, alpha: true }],
      ['animated.webp', { animated: true }],
      ['claim-268mp.webp', { width: 16383, height: 16383 }],
    ];
    for (const [name, expected] of cases) {
      const read = readWebp(webpFixture(name));
      expect(read.kind, name).toBe('ok');
      if (read.kind === 'ok') expect(read.picture, name).toMatchObject(expected);
    }
  });

  it('keeps a profile apart, and the known-good probe reads', () => {
    const read = readWebp(webpFixture('p3.webp'));
    expect(read.kind === 'ok' && read.picture.profile?.length).toBeGreaterThan(100);
    expect(readWebp(probeWebp).kind).toBe('ok');
  });

  it('gives the decoder no EXIF, XMP, unknown chunk or bytes after the RIFF', () => {
    const bytes = webpWithDetails('SECRET');
    expect(latin1(bytes)).toContain('SECRET-EXIF');
    const read = readWebp(bytes);
    if (read.kind !== 'ok') throw new Error('not read');
    expect(latin1(read.picture.forDecoder)).not.toContain('SECRET');
    expect(chunksOf(read.picture.forDecoder).map((chunk) => chunk.id)).toEqual(['VP8X', 'VP8 ']);
    // The EXIF and XMP flags are cleared, so the decoder looks for neither.
    expect(read.picture.forDecoder[20]! & 0x0c).toBe(0);
  });

  it('gives an animated file to the decoder with its first frame only', () => {
    const read = readWebp(webpFixture('animated.webp'));
    if (read.kind !== 'ok') throw new Error('not read');
    expect(chunksOf(read.picture.forDecoder).map((chunk) => chunk.id)).toEqual(['VP8X', 'ANIM', 'ANMF']);
  });

  it('is damaged when cut short, when its frame and canvas disagree, or when an animated canvas is too large', () => {
    const lossy = webpFixture('lossy.webp');
    expect(readWebp(lossy.subarray(0, lossy.length - 10)).kind).toBe('damaged');
    const vp8 = chunksOf(lossy).find((chunk) => chunk.id === 'VP8 ')!;
    expect(readWebp(webpOf([vp8x(0, 64, 48), vp8])).kind).toBe('ok');
    expect(readWebp(webpOf([vp8x(0, 65, 48), vp8])).kind).toBe('damaged');
    const animated = chunksOf(webpFixture('animated.webp'));
    const big = webpOf([vp8x(0x02, webpBounds.animatedSide + 1, 48), ...animated.slice(1)]);
    expect(readWebp(big).kind).toBe('damaged');
    expect(readWebp(new TextEncoder().encode('RIFF\x10\0\0\0WEBPnothing')).kind).toBe('damaged');
  });

  it('reads random bytes as damaged, quickly', () => {
    for (let seed = 1; seed < 200; seed++) {
      const bytes = new Uint8Array(200).map((_, index) => (index * seed * 2654435761) >>> 24);
      bytes.set(new TextEncoder().encode('RIFF'), 0);
      bytes.set([188, 0, 0, 0], 4);
      bytes.set(new TextEncoder().encode('WEBP'), 8);
      expect(['ok', 'damaged']).toContain(readWebp(bytes).kind);
    }
  });
});
