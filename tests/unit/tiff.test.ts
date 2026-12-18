// The TIFF reader and unpackers (add-heic-webp-tiff-to-pdf, design decisions 5 and 9): every coding against the same
// picture stored uncompressed, every refusal, every bound counted from the headers, and loops that stay linear.

import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeBudget, packWeight, workBudget } from '../../src/widget/budget';
import { deflateFits, pageCost, readTiff, tiffBounds, TiffDamaged, unpackLzw, unpackPackBits, unpackPage, type TiffPage } from '../../src/engines/tiff';
import { buildTiff, plainEntries } from './tiff-helpers';

const dir = 'tests/fixtures/webp-tiff/';
const fixture = (name: string) => new Uint8Array(readFileSync(dir + name));
const fflate = { Inflate };

function pagesOf(bytes: Uint8Array): TiffPage[] {
  const read = readTiff(bytes);
  if (read.kind !== 'ok') throw new Error(`not ok: ${JSON.stringify(read)}`);
  return read.pages;
}

/** Every output row of a page's first band set joined, with its alpha. */
function unpacked(bytes: Uint8Array, page = pagesOf(bytes)[0]!): { colour: Buffer; alpha: Buffer } {
  const colour: Uint8Array[] = [];
  const alpha: Uint8Array[] = [];
  unpackPage(bytes, page, fflate, (band) => {
    colour.push(band.colour);
    if (band.alpha) alpha.push(band.alpha);
  });
  return { colour: Buffer.concat(colour), alpha: Buffer.concat(alpha) };
}

describe('every coding gives the pixels stored uncompressed', () => {
  const rgb = unpacked(fixture('none.tif')).colour;
  for (const name of ['packbits.tif', 'lzw.tif', 'deflate.tif', 'lzw-predictor.tif', 'deflate-predictor.tif', 'planar.tif', 'tiled.tif', 'turn-6.tif']) {
    it(name, () => expect(unpacked(fixture(name)).colour.equals(rgb)).toBe(true));
  }
  const bilevel = unpacked(fixture('bilevel-none.tif')).colour;
  for (const name of ['g4.tif', 'g4-strips.tif', 'g3-1d.tif', 'g3-2d.tif', 'mh.tif', 'g4-fill-lsb.tif']) {
    it(name, () => expect(unpacked(fixture(name)).colour.equals(bilevel)).toBe(true));
  }
  it('a WhiteIsZero page, stored one bit for each dot with the values read the other way round', () => {
    const [page] = pagesOf(fixture('g4-white-is-zero.tif'));
    expect(page).toMatchObject({ whiteIsZero: true, colour: 'grey', bits: 1 });
    expect(unpacked(fixture('g4-white-is-zero.tif')).colour.equals(unpacked(fixture('bilevel-white-is-zero.tif')).colour)).toBe(true);
  });
});

describe('depths, colours and alpha', () => {
  it('widens 2- and 4-bit grey to 8, and stores 16-bit by its high byte', () => {
    const grey8 = unpacked(fixture('grey8.tif')).colour;
    expect(unpacked(fixture('grey16.tif')).colour.length).toBe(grey8.length);
    const grey4 = unpacked(fixture('grey4.tif')).colour;
    expect(grey4.length).toBe(64 * 48);
    for (const value of grey4) expect(value % 17).toBe(0);
    const grey2 = unpacked(fixture('grey2.tif')).colour;
    for (const value of grey2) expect(value % 85).toBe(0);
  });

  it('keeps a palette index as it is stored, and RGB 16-bit at 8', () => {
    const [page] = pagesOf(fixture('palette.tif'));
    expect(page).toMatchObject({ colour: 'palette', bits: 8 });
    expect(page!.palette!.length).toBe(3 * 256);
    expect(unpacked(fixture('rgb16.tif')).colour.equals(unpacked(fixture('none.tif')).colour)).toBe(true);
  });

  it('reads CMYK, and alpha as a soft mask, associated alpha divided out', () => {
    expect(pagesOf(fixture('cmyk.tif'))[0]).toMatchObject({ colour: 'cmyk', samples: 4 });
    const unassociated = unpacked(fixture('rgba-unassociated.tif'));
    const associated = unpacked(fixture('rgba-associated.tif'));
    expect(unassociated.alpha.length).toBe(64 * 48);
    expect(associated.alpha.equals(unassociated.alpha)).toBe(true);
    // Divided out, the colours of opaque-enough pixels come back to within rounding.
    let far = 0;
    for (let index = 0; index < unassociated.colour.length; index++) {
      if (unassociated.alpha[Math.floor(index / 3)]! > 64 && Math.abs(unassociated.colour[index]! - associated.colour[index]!) > 4) far++;
    }
    expect(far).toBe(0);
  });

  it('takes every main page of a file, in order', () => {
    expect(pagesOf(fixture('three-pages.tif')).map((page) => page.colour)).toEqual(['rgb', 'rgb', 'grey']);
  });

  it('reads the TIFF turn, 1 to 8', () => {
    for (let turn = 1; turn <= 8; turn++) expect(pagesOf(fixture(`turn-${turn}.tif`))[0]!.orientation).toBe(turn);
  });

  it('keeps a 600 dpi A4 Group 4 page at one bit and its full size', () => {
    const [page] = pagesOf(fixture('g4-a4-600dpi.tif'));
    expect(page).toMatchObject({ width: 4960, height: 7016, bits: 1, path: 'lossless' });
    expect(unpacked(fixture('g4-a4-600dpi.tif'), page).colour.length).toBe(620 * 7016);
  });
});

describe('what is refused when the file is read', () => {
  it('codings and colours this tool does not read', () => {
    expect(readTiff(fixture('float.tif')).kind).toBe('unsupported');
    expect(readTiff(fixture('cielab.tif')).kind).toBe('unsupported');
    for (const compression of [6, 34712, 34925, 50000, 50001]) {
      expect(readTiff(buildTiff([{ entries: plainEntries(4, 4, { compression }), strips: [new Uint8Array(16)] }])).kind, String(compression)).toBe('unsupported');
    }
    expect(readTiff(Uint8Array.from([0x49, 0x49, 0x2b, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).kind).toBe('unsupported');
  });

  it('a page claiming 60,000 by 60,000 pixels, refused in pixels within 0.1 s', () => {
    const start = performance.now();
    // 60,000 a side is within 65,535; its 450 MB at one bit is over the memory limit.
    expect(readTiff(fixture('claim-60000-g4.tif'))).toEqual({ kind: 'too-large', reason: 'page', width: 60000, height: 60000, limit: 'memory', bytes: 450_000_000 });
    expect(performance.now() - start).toBeLessThan(100);
  });

  it('a page wider than 65,535 pixels is refused for its side', () => {
    expect(readTiff(buildTiff([{ entries: plainEntries(70_000, 1, { samples: 1, bits: 1 }), strips: [new Uint8Array(8750)] }]))).toEqual({
      kind: 'too-large',
      reason: 'page',
      width: 70_000,
      height: 1,
      limit: 'side',
    });
  });

  it('a colour page over 256 MiB decoded within 65,535 a side', () => {
    const bytes = buildTiff([{ entries: plainEntries(12000, 9000, { samples: 3, compression: 32773 }), strips: [new Uint8Array(4)] }]);
    expect(readTiff(bytes)).toEqual({ kind: 'too-large', reason: 'page', width: 12000, height: 9000, limit: 'memory', bytes: 324_000_000 });
  });

  it('pages that each fit but together pass 2 GiB of work, by themselves', () => {
    const page = { entries: plainEntries(16384, 16000, { compression: 32773 }), strips: [new Uint8Array(4)] };
    // Each page is charged its stored rows once and, at packWeight a byte, what our deflate packs (bound-fflate-packing).
    const each = 262_144_000 * (1 + packWeight);
    expect(pageCost(pagesOf(buildTiff([page]))[0]!).work).toBe(each);
    const fitting = Math.floor(workBudget / each);
    const bytes = buildTiff(Array.from({ length: fitting + 1 }, () => ({ ...page, strips: [new Uint8Array(4)] })));
    // Refused by the reader itself once its running total passes the budget, before the last pages are looked at.
    expect(readTiff(bytes)).toEqual({ kind: 'too-large', reason: 'work' });
    const fits = readTiff(buildTiff(Array.from({ length: fitting }, () => ({ ...page, strips: [new Uint8Array(4)] }))));
    expect(fits.kind).toBe('ok');
    if (fits.kind === 'ok') expect(fits.cost.work).toBe(fitting * each);
  });

  it('charges what our deflate packs: a Deflate page twice its stored rows, then its output and profile at packWeight (bound-fflate-packing)', () => {
    const profile = new Uint8Array(5000);
    const flate = { entries: plainEntries(1000, 1000, { compression: 8 }), strips: [new Uint8Array(4)] };
    expect(pageCost(pagesOf(buildTiff([flate]))[0]!).work).toBe(2 * 1_000_000 + packWeight * 1_000_000);
    const withProfile = { entries: plainEntries(1000, 1000, { compression: 8, extra: [{ tag: 34675, type: 7, bytes: profile }] }), strips: [new Uint8Array(4)] };
    expect(pageCost(pagesOf(buildTiff([withProfile]))[0]!).work).toBe(2 * 1_000_000 + packWeight * (1_000_000 + profile.length));
    // RGB with alpha: every output byte packed, the alpha included.
    const [page] = pagesOf(fixture('rgba-associated.tif'));
    expect(page!.alpha).toBe('associated');
    expect(page!.outputBytes).toBe(page!.width * page!.height * 4);
    // Past the 64 KiB least charge, each more byte the page unpacks to costs packWeight more.
    expect(pageCost({ ...page!, outputBytes: 2_000_000 }).work - pageCost({ ...page!, outputBytes: 1_000_000 }).work).toBe(packWeight * 1_000_000);
  });

  it('more JPEG strips than one job may decode, before any strip is looked at', () => {
    const height = decodeBudget + 1;
    const bytes = buildTiff([
      {
        entries: [
          ...plainEntries(16, height, { samples: 3, compression: 7 }).filter((entry) => entry.tag !== 278),
          { tag: 278, type: 4, values: [1] },
        ],
        strips: Array.from({ length: height }, () => new Uint8Array(2)),
      },
    ]);
    expect(readTiff(bytes)).toEqual({ kind: 'too-large', reason: 'work' });
  });

  it('JPEGTables over 64 KiB is damaged, read no further; at 64 KiB it is read', async () => {
    const strip = new Uint8Array(readFileSync('tests/fixtures/pictures/tall.jpg'));
    const { readPicture } = await import('../../src/engines/picture');
    const read = readPicture(strip);
    if (read.kind !== 'ok') throw new Error('fixture');
    const tables = (size: number) => {
      // SOI, one COM segment filling the rest, EOI: valid marker structure at any size.
      const out = new Uint8Array(size);
      out.set([0xff, 0xd8], 0);
      let at = 2;
      while (at < size - 2) {
        const length = Math.min(65535, size - 2 - at - 2);
        if (length < 2) break;
        out.set([0xff, 0xfe, length >> 8, length & 0xff], at);
        at += 2 + length;
      }
      out.set([0xff, 0xd9], size - 2);
      return out;
    };
    const page = (size: number) =>
      buildTiff([{ entries: [...plainEntries(read.picture.width, read.picture.height, { samples: 3, compression: 7 }), { tag: 347, type: 7, bytes: tables(size) }], strips: [strip] }]);
    expect(readTiff(page(tiffBounds.jpegTables + 1)).kind).toBe('damaged');
    expect(readTiff(page(tiffBounds.jpegTables)).kind).toBe('ok');
  });

  it('a JPEG whose frame does not match the page or its strip is damaged when read (security S1)', async () => {
    const { readPicture } = await import('../../src/engines/picture');
    const jpeg = new Uint8Array(readFileSync('tests/fixtures/pictures/tall.jpg'));
    const read = readPicture(jpeg);
    if (read.kind !== 'ok') throw new Error('fixture');
    /** The JPG with its frame's size rewritten. */
    const claiming = (width: number, height: number) => {
      const out = jpeg.slice();
      for (let at = 2; at + 9 < out.length; at++) {
        if (out[at] === 0xff && (out[at + 1] === 0xc0 || out[at + 1] === 0xc1)) {
          out[at + 5] = height >> 8;
          out[at + 6] = height & 0xff;
          out[at + 7] = width >> 8;
          out[at + 8] = width & 0xff;
          return out;
        }
      }
      throw new Error('no frame');
    };
    const one = (width: number, height: number, strip: Uint8Array) => buildTiff([{ entries: plainEntries(width, height, { samples: 3, compression: 7 }), strips: [strip] }]);
    // A whole page: the frame must be the page's size.
    expect(readTiff(one(read.picture.width, read.picture.height, jpeg)).kind).toBe('ok');
    expect(readTiff(one(64, 64, claiming(20_000, 20_000))).kind).toBe('damaged');
    expect(readTiff(one(read.picture.width, read.picture.height, claiming(read.picture.width, read.picture.height + 1))).kind).toBe('damaged');
    // Strips: the frame's width must be the strip's, its height at most the strip's rows.
    const strips = (frame: Uint8Array, width: number, rows: number) =>
      buildTiff([
        {
          entries: [...plainEntries(width, rows * 2, { samples: 3, compression: 7 }).filter((entry) => entry.tag !== 278), { tag: 278, type: 4, values: [rows] }],
          strips: [frame, frame.slice()],
        },
      ]);
    const w = read.picture.width;
    const h = read.picture.height;
    expect(readTiff(strips(jpeg, w, h)).kind).toBe('ok');
    expect(readTiff(strips(claiming(20_000, h), w, h)).kind).toBe('damaged');
    expect(readTiff(strips(claiming(w, h + 1), w, h)).kind).toBe('damaged');
    expect(readTiff(strips(claiming(w, h - 1), w, h)).kind).toBe('ok');
  });

  it('counts redraw pieces across every page and refuses past the cap before looking at any JPEG (security S4)', () => {
    // Two pages of half the cap plus one: neither is over by itself; together they are, and the second page's
    // pieces are never joined or walked. Their data is not JPEG at all, so a walk would call them damaged.
    const half = decodeBudget / 2 + 1;
    const pageOfPieces = () => ({
      entries: [...plainEntries(16, half, { samples: 3, compression: 7 }).filter((entry) => entry.tag !== 278), { tag: 278, type: 4 as const, values: [1] }],
      strips: Array.from({ length: half }, () => new Uint8Array(2)),
    });
    const start = performance.now();
    expect(readTiff(buildTiff([pageOfPieces(), pageOfPieces()]))).toEqual({ kind: 'too-large', reason: 'work' });
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('a progressive JPEG strip is saved in a way this tool cannot read', async () => {
    const progressive = new Uint8Array(readFileSync('tests/fixtures/pictures/progressive.jpg'));
    const { readPicture } = await import('../../src/engines/picture');
    const read = readPicture(progressive);
    if (read.kind !== 'ok') throw new Error('fixture');
    const bytes = buildTiff([{ entries: plainEntries(read.picture.width, read.picture.height, { samples: 3, compression: 7 }), strips: [progressive] }]);
    expect(readTiff(bytes).kind).toBe('unsupported');
  });
});

describe('bounds on structure', () => {
  const page = () => ({ entries: plainEntries(2, 2), strips: [new Uint8Array(4)] });

  it('a directory loop is damaged at once, each directory read once', () => {
    expect(readTiff(buildTiff([page(), page()], { loop: true })).kind).toBe('damaged');
  });

  it('an offset past the end, strips that overlap, and a wrong number of strips are damaged', () => {
    expect(readTiff(buildTiff([{ ...page(), counts: [100_000] }])).kind).toBe('damaged');
    const two = { entries: [...plainEntries(2, 2).filter((entry) => entry.tag !== 278), { tag: 278, type: 4 as const, values: [1] }], strips: [new Uint8Array(4), new Uint8Array(4)] };
    const built = buildTiff([two]);
    const read = readTiff(built);
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    const offsets = read.pages[0]!.offsets;
    expect(readTiff(buildTiff([{ ...two, offsets: [offsets[0]!, offsets[0]! + 2] }])).kind).toBe('damaged');
    expect(readTiff(buildTiff([{ ...two, strips: [new Uint8Array(4)] }])).kind).toBe('damaged');
  });

  it('a wrong number of tiles is damaged', () => {
    const entries = [...plainEntries(40, 40).filter((entry) => entry.tag !== 278), { tag: 322, type: 3 as const, values: [16] }, { tag: 323, type: 3 as const, values: [16] }];
    expect(readTiff(buildTiff([{ entries, tiles: true, strips: Array.from({ length: 9 }, () => new Uint8Array(256)) }])).kind).toBe('ok');
    expect(readTiff(buildTiff([{ entries, tiles: true, strips: Array.from({ length: 8 }, () => new Uint8Array(256)) }])).kind).toBe('damaged');
  });

  it('more than 1,000 entries in a directory, or 2,000,000 in all, is damaged', () => {
    const many = (count: number) => [...plainEntries(2, 2), ...Array.from({ length: count }, (_, index) => ({ tag: 40000 + index, type: 1 as const, values: [1] }))];
    // 7 usual entries and the 2 strip entries: 991 more make 1,000, 992 more make 1,001.
    expect(readTiff(buildTiff([{ entries: many(991), strips: [new Uint8Array(4)] }])).kind).toBe('ok');
    expect(readTiff(buildTiff([{ entries: many(992), strips: [new Uint8Array(4)] }])).kind).toBe('damaged');
    expect(tiffBounds.entries).toBe(2_000_000);
  });

  it('skips a reduced-size copy and a sub-picture: one page', () => {
    const reduced = { entries: [...plainEntries(1, 1), { tag: 254, type: 4 as const, values: [1] }], strips: [new Uint8Array(1)] };
    const main = { entries: [...plainEntries(2, 2), { tag: 330, type: 4 as const, values: [8] }], strips: [new Uint8Array(4)] };
    expect(pagesOf(buildTiff([main, reduced]))).toHaveLength(1);
  });

  it('every page is charged at least 64 KiB, so 20,001 small pages fit and 32,769 do not (security S2)', () => {
    expect(tiffBounds.pageCharge).toBe(64 * 1024);
    expect(Math.floor(workBudget / tiffBounds.pageCharge)).toBe(32_768);
    const small = (count: number) => buildTiff(Array.from({ length: count }, () => ({ entries: plainEntries(1, 1, { samples: 1 }), strips: [new Uint8Array(1)] })));
    const fits = readTiff(small(20_001));
    expect(fits.kind).toBe('ok');
    if (fits.kind === 'ok') expect(fits.cost.work).toBe(20_001 * 64 * 1024);
    const start = performance.now();
    expect(readTiff(small(32_769))).toEqual({ kind: 'too-large', reason: 'work' });
    expect(readTiff(small(32_768)).kind).toBe('ok');
    expect(performance.now() - start).toBeLessThan(10_000);
  });

  it('20,001 pages are read, for the shared notice', () => {
    const pages = Array.from({ length: 20_001 }, () => page());
    const start = performance.now();
    expect(pagesOf(buildTiff(pages))).toHaveLength(20_001);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe('only damage is damage (stage 2 round 2)', () => {
  it('an error from the band callback inside a Deflate strip comes out as itself, not as damage', () => {
    const read = readTiff(fixture('deflate.tif'));
    if (read.kind !== 'ok') throw new Error(read.kind);
    class OutputLimit extends Error {
      override name = 'OutputLimit';
    }
    expect(() =>
      unpackPage(fixture('deflate.tif'), read.pages[0]!, { Inflate }, () => {
        throw new OutputLimit('the new file would pass its size limit');
      }),
    ).toThrow(OutputLimit);
    expect(() =>
      unpackPage(fixture('deflate.tif'), read.pages[0]!, { Inflate }, () => {
        throw new RangeError('Array buffer allocation failed');
      }),
    ).toThrow(RangeError);
  });

  it('Deflate data that fflate cannot read is still damage', () => {
    const read = readTiff(fixture('deflate.tif'));
    if (read.kind !== 'ok') throw new Error(read.kind);
    const page = read.pages[0]!;
    const bytes = fixture('deflate.tif').slice();
    const at = page.offsets[0]!;
    // Keep the zlib header; make the deflate data itself invalid (a reserved block type).
    bytes.fill(0xff, at + 2, at + page.counts[0]!);
    expect(() => unpackPage(bytes, page, { Inflate }, () => {})).toThrow(TiffDamaged);
  });
});

describe('unpacking stays within its size and linear in its input', () => {
  it('a Deflate strip that unpacks past its size is damaged before the main button, stopping within one 1 KiB piece of input past its size and 1 KB', () => {
    const bomb = new Uint8Array(deflateSync(Buffer.alloc(20 * 1024 * 1024)));
    const bytes = buildTiff([{ entries: plainEntries(1, 1, { compression: 8 }), strips: [bomb] }]);
    const [page] = pagesOf(bytes);
    let made = 0;
    class Counting extends Inflate {
      constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
        super((chunk, final) => {
          made += chunk.length;
          ondata(chunk, final);
        });
      }
    }
    expect(deflateFits(bytes, page!, { Inflate: Counting as never })).toBe(false);
    // Deflate makes at most about 1,032 bytes from each byte, so one 1 KiB piece makes at most about 1.06 MB.
    expect(made).toBeLessThan(1 + 1024 + 1032 * 1024);
    expect(made).toBeLessThan(20 * 1024 * 1024);
  });

  it('PackBits of only no-op bytes, and LZW of only clear codes, end at once', () => {
    const out: Uint8Array[] = [];
    const start = performance.now();
    unpackPackBits(new Uint8Array(4_000_000).fill(0x80), 100, (chunk) => out.push(chunk));
    // 9-bit clear codes (256) back to back: 0x80 0x40 0x20 … one each 9 bits.
    const clears = new Uint8Array(4_000_000);
    for (let bit = 0; bit + 9 <= clears.length * 8; bit += 9) clears[bit >> 3]! |= 0x80 >> (bit & 7);
    unpackLzw(clears, 100, (chunk) => out.push(chunk));
    expect(out.length).toBe(0);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('band by band, never more than the fixed band size at a time', () => {
    const bytes = fixture('g4-a4-600dpi.tif');
    let largest = 0;
    unpackPage(bytes, pagesOf(bytes)[0]!, fflate, (band) => (largest = Math.max(largest, band.colour.length)));
    expect(largest).toBeLessThanOrEqual(tiffBounds.bandBytes);
  });
});
