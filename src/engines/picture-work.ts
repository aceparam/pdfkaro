// A picture's unpacking work, counted from its header before any of its data is unpacked (fix-sign-picture-budget,
// design decision 1): `pictureWork`, moved from item-pictures.ts and now refusing a second IHDR (decision 8);
// `pdfLibWork`, what pdf-lib holds when it decodes the picture (decision 2); and `workProblem`, a work judged against
// the per-picture budget.
//
// A file of its own, not part of picture.ts, so the six tools that fetch picture-*.js and never count work fetch none of
// this: while Sign PDF is its only published importer it is inlined into Sign PDF's engine file. Values only from
// item-limits.ts (no imports) and `pngDataSize` from picture.ts; no value import from zlib.ts, fflate or option-values.ts
// (check:worker).
//
// Every read is bounds-checked and the chunk walk capped; nothing here inflates or decodes anything.

import { pictureWorkLimit } from '../widget/item-limits';
import { pngDataSize, type PngHeader } from './picture';

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const u32 = (bytes: Uint8Array, at: number) => ((bytes[at]! << 24) >>> 0) + ((bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!);
const isType = (bytes: Uint8Array, at: number, type: string) =>
  bytes[at] === type.charCodeAt(0) && bytes[at + 1] === type.charCodeAt(1) && bytes[at + 2] === type.charCodeAt(2) && bytes[at + 3] === type.charCodeAt(3);
/** The depths each PNG colour type allows, as walkPng in picture.ts checks them. */
const validDepths: Readonly<Record<number, readonly number[]>> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
/** The most chunks walked, as picture.ts caps them. */
const maxChunks = 100_000;
/** Bytes allowed past the size the header implies, as picture.ts's `pngDataMargin`. */
const dataMargin = 1024;

/**
 * The unpacking work a picture's own header implies, in bytes, counted before any of its data is unpacked: for a JPG 0
 * (nothing is inflated: its segments are walked in time linear in the file); for a PNG the size its image data inflates
 * to (`pngDataSize`) plus picture.ts's 1,024-byte margin. `undefined` for anything else, a PNG whose header PNG does not
 * allow (checked here before anything is computed: the signature, an IHDR of length 13, sides from 1 to 2^31 − 1, a
 * colour type and depth PNG allows, compression and filter 0, interlace 0 or 1), a result that is not a safe whole
 * number, chunks that run past the file or past 100,000, a second chunk typed IHDR before the first IEND (pdf-lib's
 * decoder takes the last one it meets, so a picture would be counted by one header and decoded by another), or packed
 * image data longer than any encoder would write for its size (more than its size, plus 1/8,192 of it, plus 4 KiB: a
 * stored block costs 5 bytes per 65,535, zlib's header and check 6), so that inflating any picture handles about its
 * claimed size of input, never megabytes that unpack to nothing.
 */
export function pictureWork(bytes: Uint8Array): number | undefined {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 0;
  if (bytes.length < 8 + 25 || !pngSignature.every((byte, index) => bytes[index] === byte)) return undefined;
  if (u32(bytes, 8) !== 13 || !isType(bytes, 12, 'IHDR')) return undefined;
  const width = u32(bytes, 16);
  const height = u32(bytes, 20);
  const depth = bytes[24]!;
  const colourType = bytes[25]!;
  if (width < 1 || height < 1 || width > 0x7fffffff || height > 0x7fffffff) return undefined;
  if (!Object.hasOwn(validDepths, colourType) || !validDepths[colourType]!.includes(depth)) return undefined;
  if (bytes[26] !== 0 || bytes[27] !== 0 || (bytes[28] !== 0 && bytes[28] !== 1)) return undefined;
  const size = pngDataSize(width, height, colourType, depth, bytes[28] === 1);
  const work = size + dataMargin;
  if (!Number.isSafeInteger(size) || !Number.isSafeInteger(work)) return undefined;
  // The chunks' headers only: their data is never read here.
  const most = size + Math.floor(size / 8192) + 4096;
  let packed = 0;
  let at = 8;
  for (let count = 0; count < maxChunks; count += 1) {
    if (at + 12 > bytes.length) return undefined;
    const length = u32(bytes, at);
    if (length > 0x7fffffff || at + 12 + length > bytes.length) return undefined;
    // The first chunk is the IHDR read above; any later one, whatever its length, is damaged (design decision 8).
    if (count > 0 && isType(bytes, at + 4, 'IHDR')) return undefined;
    if (isType(bytes, at + 4, 'IDAT')) {
      packed += length;
      if (packed > most) return undefined;
    }
    if (isType(bytes, at + 4, 'IEND')) return work;
    at += 12 + length;
  }
  return undefined;
}

/**
 * pdf-lib's work for a picture (fix-sign-picture-budget, design decision 2): what its PNG decoder holds at once, the
 * unpacked data (`pictureWork`) and 8 bytes a pixel (an RGBA copy, then a colour copy and an alpha copy beside it); a JPG
 * 0, as pdf-lib copies its data and never decodes it. `undefined` when `pictureWork` is, or the sum is not a safe whole
 * number. The IHDR is read here; `pdfLibWorkOf` takes the pixels from a header already walked.
 */
export function pdfLibWork(bytes: Uint8Array): number | undefined {
  const work = pictureWork(bytes);
  if (work === undefined || work === 0) return work;
  // pictureWork has checked the header: a PNG whose IHDR is at offset 8.
  return sumOf(work, u32(bytes, 16) * u32(bytes, 20));
}

/**
 * `pdfLibWork` with the pixels taken from `header` (picture.ts's `pngHeader`, bound-png-embedding, design decision 4;
 * Build decision 19 for the explicit form). A PNG given no header (one `walkPng` calls damaged) is `undefined`, so the
 * budget fails closed; a JPG is told by its first bytes, as `pictureWork` tells it, and is 0 whatever `header` is.
 */
export function pdfLibWorkOf(bytes: Uint8Array, header: PngHeader | undefined): number | undefined {
  const work = pictureWork(bytes);
  if (work === undefined || work === 0) return work;
  if (header === undefined) return undefined;
  return sumOf(work, header.pixels);
}

function sumOf(work: number, pixels: number): number | undefined {
  const total = work + 8 * pixels;
  return Number.isSafeInteger(total) ? total : undefined;
}

/** A counted work judged against the per-picture budget: damaged when it could not be counted, over the budget past it, else `undefined`. */
export function workProblem(work: number | undefined): { kind: 'damaged' } | { kind: 'over-budget'; work: number } | undefined {
  if (work === undefined) return { kind: 'damaged' };
  if (work > pictureWorkLimit) return { kind: 'over-budget', work };
  return undefined;
}
