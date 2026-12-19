// Reads a JPG or a PNG from its bytes, without decoding a pixel: its size, its
// camera turn, whether it can be converted, and the parts of it that may go
// into a PDF. Shared by the Image to PDF engine and its thumbnails, and by
// Sign PDF, which reads its signature picture with it (`readPicture`,
// `pictureOutcome`, `acceptedPicture`, `jpegForPdf`, `pngForPdf`) and draws
// it upright at its `shownSize` with `orientedMatrix`, the camera-turn table
// Image to PDF's pages use too. A pure module with no library: fflate's
// streaming inflater comes in as an argument.
//
// It also holds `encodeJpeg`, which saves a decoded picture as a JPG for the
// compress tools and WebP and TIFF to PDF, so none of them needs shrink.ts for it.
//
// PNGs go into a PDF through one shared step, `pngImage` (png-image.ts, built
// into this file's chunk): a plain PNG's own data passes through as it is,
// any other is decoded by pdf-lib and packed within a job's budget, and every
// PNG is charged against a work budget from its header before anything is
// inflated (bound-png-embedding).
//
// Every read is bounds-checked and every loop capped. Anything that does not
// add up is `damaged`; a JPG coded in a way many PDF readers cannot draw is
// `unsupported`.

// Types only from option-values.ts: a value imported from it would put that module in this file's chunk graph,
// so Image to PDF's engine and thumbnails, which share this file, would fetch one more file than before.
import type { PictureMime, PictureRule, PictureTable } from '../widget/option-values';
import type * as PdfLib from '@cantoo/pdf-lib';
import { FileDamaged, jpegUnits, PngJob, pngHeader as pngHeaderOf, pngImageFrom, pngUnits, profileMost, type DataRead, type PngHeader, type PngImage, type PngImageOptions } from './png-image';
import type { JpegCanvasMaker } from './thumbnail';
import type { PictureOutcome } from './types';
import { inflateLimited, type InflateClass } from './zlib';

// The shared PNG step (png-image.ts), re-exported here and imported nowhere else: so the bundler builds it into this
// file's chunk, picture-*.js, which Image to PDF, Sign PDF and WebP and TIFF to PDF already fetch. A second importer
// would split it into a file of its own, a new request on three tools (bound-png-embedding, design decision 6).
export { checkedAtReading, FileDamaged, inflateFrom, jpegUnits, OverBudget, PngJob, pngUnits, readingCheckBytes, readingCheckRatio, workLimit, type DataRead, type PngHeader, type PngImage, type PngImageOptions } from './png-image';

type PdfLibContext = PdfLib.PDFContext;

export type { PictureOutcome } from './types';

export type PictureType = 'jpeg' | 'png';

/** The camera turn, as EXIF numbers it: 1 is upright, 2 to 8 turned or mirrored. */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type Picture = {
  type: PictureType;
  /** The size as stored, before the camera turn. */
  width: number;
  height: number;
  /** Colour components as stored: 1, 3 or 4 for a JPG; 1 or 3 for a PNG (3 for a palette). */
  components: number;
  orientation: Orientation;
  /** An animated PNG; only its first picture is converted. */
  animated: boolean;
};

export type PictureRead = { kind: 'ok'; picture: Picture } | { kind: 'damaged' } | { kind: 'unsupported' };

/** Above this many pixels, a PNG gets a notice and no thumbnail: decoding it could use most of a phone's memory. */
export const maxPngPixels = 50_000_000;

/** The largest colour profile kept, joined or inflated: png-image.ts's `profileMost`, written once there (Build decision 19). */
export const maxProfileBytes = profileMost;

// Caps on every loop over a file's parts.
const maxJpegSegments = 65_536;
const maxPngChunks = 100_000;
const maxIfdEntries = 200;
const maxProfileTags = 200;

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const u16 = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
const u32 = (bytes: Uint8Array, at: number) => ((bytes[at]! << 24) >>> 0) + ((bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!);
const text = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
const startsWith = (bytes: Uint8Array, at: number, mark: string) => at + mark.length <= bytes.length && text(bytes, at, mark.length) === mark;

/** The size the picture is shown at, after its camera turn: turns 5 to 8 swap width and height. */
export function shownSize(picture: Pick<Picture, 'width' | 'height' | 'orientation'>): { width: number; height: number } {
  return picture.orientation >= 5 ? { width: picture.height, height: picture.width } : { width: picture.width, height: picture.height };
}

/** A `cm` matrix: a b c d e f. */
export type Matrix = [number, number, number, number, number, number];

/**
 * The `cm` matrix that maps the stored picture's unit square (its top-left at (0, 1)) onto a box as shown,
 * turned and mirrored by the camera turn. Shared by Image to PDF's pages and Sign PDF's signature.
 */
export function orientedMatrix(orientation: Orientation, box: { x: number; y: number; width: number; height: number }): Matrix {
  const { x, y, width: w, height: h } = box;
  const matrices: Record<Orientation, Matrix> = {
    1: [w, 0, 0, h, x, y],
    2: [-w, 0, 0, h, x + w, y],
    3: [-w, 0, 0, -h, x + w, y + h],
    4: [w, 0, 0, -h, x, y + h],
    5: [0, -h, -w, 0, x + w, y + h],
    6: [0, -h, w, 0, x, y + h],
    7: [0, h, w, 0, x, y],
    8: [0, h, -w, 0, x + w, y],
  };
  return matrices[orientation];
}

/** Whether the page warns about this picture and draws no thumbnail of it. */
export function isHuge(picture: Picture): boolean {
  return picture.type === 'png' && picture.width * picture.height > maxPngPixels;
}

/**
 * The camera turn from an EXIF block (a TIFF header and its first directory).
 * Only tag 0x0112 is read, and only as one SHORT from 1 to 8; anything else is 1.
 */
export function readOrientation(tiff: Uint8Array): Orientation {
  if (tiff.length < 8) return 1;
  const little = tiff[0] === 0x49 && tiff[1] === 0x49 && tiff[2] === 0x2a && tiff[3] === 0x00;
  const big = tiff[0] === 0x4d && tiff[1] === 0x4d && tiff[2] === 0x00 && tiff[3] === 0x2a;
  if (!little && !big) return 1;
  const read16 = (at: number) => (little ? tiff[at]! | (tiff[at + 1]! << 8) : u16(tiff, at));
  const read32 = (at: number) => (little ? (tiff[at]! | (tiff[at + 1]! << 8) | (tiff[at + 2]! << 16)) + tiff[at + 3]! * 0x1000000 : u32(tiff, at));
  const ifd = read32(4);
  if (ifd < 8 || ifd + 2 > tiff.length) return 1;
  const entries = Math.min(read16(ifd), maxIfdEntries);
  for (let index = 0; index < entries; index++) {
    const at = ifd + 2 + index * 12;
    if (at + 12 > tiff.length) return 1;
    if (read16(at) !== 0x0112) continue;
    const type = read16(at + 2);
    const count = read32(at + 4);
    const value = read16(at + 8);
    return type === 3 && count === 1 && value >= 1 && value <= 8 ? (value as Orientation) : 1;
  }
  return 1;
}

// ---------------------------------------------------------------------------
// JPG

/** One part of a JPG between markers: its marker, where it starts (at FF) and ends, and where its data starts. */
export type Segment = { marker: number; start: number; end: number; data: number };

export type JpegWalk =
  | { kind: 'ok'; segments: Segment[]; frame: { marker: number; precision: number; width: number; height: number; components: number }; eoi: number }
  | { kind: 'damaged' }
  | { kind: 'unsupported' };

const isSof = (marker: number) => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/**
 * Walks a JPG's markers from its start through every scan to the first end of
 * image. Inside scan data, FF00 and FFD0 to FFD7 are data and any other marker
 * starts a segment. Nothing after the first end of image is looked at.
 * Exported for Compress PDF, which compares a JPG's frame with its PDF dictionary before it is decoded.
 */
export function walkJpeg(bytes: Uint8Array): JpegWalk {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return { kind: 'damaged' };
  const segments: Segment[] = [{ marker: 0xd8, start: 0, end: 2, data: 2 }];
  let frame: Extract<JpegWalk, { kind: 'ok' }>['frame'] | undefined;
  let scans = 0;
  let at = 2;
  for (let count = 0; count < maxJpegSegments; count++) {
    if (at >= bytes.length || bytes[at] !== 0xff) return { kind: 'damaged' };
    // Fill bytes: any number of FF before a marker.
    while (at + 1 < bytes.length && bytes[at + 1] === 0xff) at++;
    const start = at;
    if (at + 1 >= bytes.length) return { kind: 'damaged' };
    const marker = bytes[at + 1]!;
    if (marker === 0xd9) {
      if (!frame || scans === 0) return { kind: 'damaged' };
      segments.push({ marker, start, end: at + 2, data: at + 2 });
      return { kind: 'ok', segments, frame, eoi: at + 2 };
    }
    if (marker === 0x00 || marker === 0xd8) return { kind: 'damaged' };
    // Markers with no length: restart markers and TEM.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      segments.push({ marker, start, end: at + 2, data: at + 2 });
      at += 2;
      continue;
    }
    if (at + 4 > bytes.length) return { kind: 'damaged' };
    const length = u16(bytes, at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > bytes.length) return { kind: 'damaged' };
    const data = at + 4;
    const segment: Segment = { marker, start, end, data };
    segments.push(segment);
    // Hierarchical coding starts with DHP.
    if (marker === 0xde) return { kind: 'unsupported' };
    if (isSof(marker)) {
      if (frame) return { kind: 'damaged' };
      if (length < 8) return { kind: 'damaged' };
      const precision = bytes[data]!;
      const height = u16(bytes, data + 1);
      const width = u16(bytes, data + 3);
      const components = bytes[data + 5]!;
      if (length < 8 + 3 * components) return { kind: 'damaged' };
      // Lossless (C3), hierarchical (C5 to C7, CD to CF) and arithmetic (C9 to CB) coding.
      if (marker !== 0xc0 && marker !== 0xc1 && marker !== 0xc2) return { kind: 'unsupported' };
      if (precision === 12) return { kind: 'unsupported' };
      if (precision !== 8) return { kind: 'damaged' };
      // A height of 0 is given later by DNL, which few readers handle.
      if (width === 0 || height === 0 || components === 0) return { kind: 'damaged' };
      if (components !== 1 && components !== 3 && components !== 4) return { kind: 'unsupported' };
      frame = { marker, precision, width, height, components };
    }
    at = end;
    if (marker === 0xda) {
      if (!frame) return { kind: 'damaged' };
      scans++;
      // Scan data runs to the next marker that is not FF00 or a restart marker.
      let scan = end;
      for (;;) {
        if (scan + 1 >= bytes.length) return { kind: 'damaged' };
        if (bytes[scan] !== 0xff) {
          scan++;
          continue;
        }
        const next = bytes[scan + 1]!;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          scan += 2;
          continue;
        }
        if (next === 0xff) {
          scan++;
          continue;
        }
        break;
      }
      segment.end = scan;
      at = scan;
    }
  }
  return { kind: 'damaged' };
}

function readJpeg(bytes: Uint8Array): PictureRead {
  const walk = walkJpeg(bytes);
  if (walk.kind !== 'ok') return walk;
  let orientation: Orientation = 1;
  // Only segments before the first scan, as browsers read them.
  for (const segment of walk.segments) {
    if (segment.marker === 0xda) break;
    if (segment.marker === 0xe1 && startsWith(bytes, segment.data, 'Exif\0\0')) {
      orientation = readOrientation(bytes.subarray(segment.data + 6, segment.end));
      break;
    }
  }
  const { width, height, components } = walk.frame;
  return { kind: 'ok', picture: { type: 'jpeg', width, height, components, orientation, animated: false } };
}

/** The length of an Adobe segment's standard body: "Adobe", version, flags0, flags1, transform. */
const adobeBody = 12;

/** The markers whose segments are kept: tables, the frame, scans and the end. Every other segment is left out. */
const keptJpegMarkers = new Set([0xd8, 0xdb, 0xc4, 0xcc, 0xdd, 0xc0, 0xc1, 0xc2, 0xda, 0xd9]);

export type JpegForPdf = {
  /** The JPG rebuilt from the parts needed to draw it, ending at its first end of image. */
  bytes: Uint8Array;
  /** Its colour profile, joined from its chunks and checked against the picture, if it has a whole one that fits. */
  profile?: Uint8Array;
  /** Whether it has an Adobe segment, which says how a CMYK picture's values are stored. */
  adobe: boolean;
};

/**
 * Rebuilds a JPG from a list of the parts needed to draw it, in order, wherever
 * they appear: the start, quantisation, Huffman and arithmetic tables, the
 * restart interval, the frame, each scan with its data, an Adobe segment, and
 * one end of image. Camera details, places, thumbnails, comments, every other
 * segment, and everything after the first end of image are left out.
 * Gives undefined for a JPG that `readPicture` does not pass.
 */
export function jpegForPdf(bytes: Uint8Array): JpegForPdf | undefined {
  const walk = walkJpeg(bytes);
  if (walk.kind !== 'ok') return undefined;
  const kept: Uint8Array[] = [];
  const chunks: { sequence: number; total: number; data: Uint8Array }[] = [];
  let adobe = false;
  for (const segment of walk.segments) {
    if (keptJpegMarkers.has(segment.marker)) kept.push(bytes.subarray(segment.start, segment.end));
    else if (segment.marker === 0xee && !adobe && startsWith(bytes, segment.data, 'Adobe') && segment.data + adobeBody <= segment.end) {
      // Only the standard body: "Adobe", the version, two flag words and the transform. Whatever more it claims is left out.
      kept.push(new Uint8Array([0xff, 0xee, 0x00, adobeBody + 2, ...bytes.subarray(segment.data, segment.data + adobeBody)]));
      adobe = true;
    } else if (segment.marker === 0xe2 && startsWith(bytes, segment.data, 'ICC_PROFILE\0') && segment.data + 14 <= segment.end) {
      chunks.push({ sequence: bytes[segment.data + 12]!, total: bytes[segment.data + 13]!, data: bytes.subarray(segment.data + 14, segment.end) });
    }
  }
  const size = kept.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of kept) {
    out.set(part, at);
    at += part.length;
  }
  const profile = joinProfile(chunks, walk.frame.components);
  return profile ? { bytes: out, profile, adobe } : { bytes: out, adobe };
}

/** Joins a JPG's ICC_PROFILE chunks in sequence order, only when every one is there once and the whole fits the picture. */
function joinProfile(chunks: { sequence: number; total: number; data: Uint8Array }[], components: number): Uint8Array | undefined {
  if (chunks.length === 0) return undefined;
  const total = chunks[0]!.total;
  if (total === 0 || chunks.length !== total || chunks.some((chunk) => chunk.total !== total)) return undefined;
  const ordered: Uint8Array[] = [];
  for (let sequence = 1; sequence <= total; sequence++) {
    const found = chunks.filter((chunk) => chunk.sequence === sequence);
    if (found.length !== 1) return undefined;
    ordered.push(found[0]!.data);
  }
  const size = ordered.reduce((sum, data) => sum + data.length, 0);
  if (size > maxProfileBytes) return undefined;
  const joined = new Uint8Array(size);
  let at = 0;
  for (const data of ordered) {
    joined.set(data, at);
    at += data.length;
  }
  return profileFits(joined, components) ? joined : undefined;
}

// ---------------------------------------------------------------------------
// PNG

export type PngChunk = { type: string; start: number; data: number; length: number };

const validDepths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

/** A PNG walked whole: its chunks, its header's values and the size its image data inflates to (`pngDataSize`). */
export type PngWalkOk = { kind: 'ok'; chunks: PngChunk[]; width: number; height: number; colourType: number; depth: number; interlaced: boolean; size: number };
type PngWalk = PngWalkOk | { kind: 'damaged' };

/** Whether a tRNS chunk of `length` bytes is one the PNG standard allows for `colourType`. */
function trnsFits(colourType: number, length: number): boolean {
  if (colourType === 3) return length <= 256;
  if (colourType === 0) return length === 2;
  if (colourType === 2) return length === 6;
  return false;
}

/**
 * Walks a PNG's chunks from IHDR to IEND. CRCs are not checked, as browsers do not refuse on them. A PNG is damaged when,
 * before IEND, a second IHDR, PLTE or tRNS appears, a PLTE or tRNS comes after the first IDAT, or the IDAT chunks are not
 * consecutive (bound-png-embedding, design decision 5): pdf-lib's decoder takes the last of each and joins every IDAT
 * wherever it sits, while the passed-through path takes the first and the joined run, so every reader must agree. The
 * checks are made in the one pass, with flags.
 */
function walkPng(bytes: Uint8Array): PngWalk {
  if (bytes.length < 8 + 25 || !pngSignature.every((byte, index) => bytes[index] === byte)) return { kind: 'damaged' };
  if (u32(bytes, 8) !== 13 || !startsWith(bytes, 12, 'IHDR')) return { kind: 'damaged' };
  const width = u32(bytes, 16);
  const height = u32(bytes, 20);
  const depth = bytes[24]!;
  const colourType = bytes[25]!;
  if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) return { kind: 'damaged' };
  if (!validDepths[colourType]?.includes(depth) || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28]! > 1) return { kind: 'damaged' };
  const chunks: PngChunk[] = [];
  let plte = false;
  let trns = false;
  // 0: no IDAT yet; 1: in the run of IDATs; 2: past it.
  let idat = 0;
  let at = 8;
  for (let count = 0; count < maxPngChunks; count++) {
    if (at + 12 > bytes.length) return { kind: 'damaged' };
    const length = u32(bytes, at);
    if (length > 0x7fffffff || at + 12 + length > bytes.length) return { kind: 'damaged' };
    const type = text(bytes, at + 4, 4);
    if (!/^[A-Za-z]{4}$/.test(type)) return { kind: 'damaged' };
    if (type === 'IHDR' && count > 0) return { kind: 'damaged' };
    // PLTE and tRNS of a size the PNG standard allows only (Build decision 19): pdf-lib's decoder copies both into plain
    // arrays, at about 24 bytes a byte, uncharged.
    if (type === 'PLTE') {
      if (plte || idat > 0 || length > 768 || length % 3 !== 0) return { kind: 'damaged' };
      plte = true;
    } else if (type === 'tRNS') {
      if (trns || idat > 0 || !trnsFits(colourType, length)) return { kind: 'damaged' };
      trns = true;
    }
    if (type === 'IDAT') {
      if (idat === 2) return { kind: 'damaged' };
      idat = 1;
    } else if (idat === 1) idat = 2;
    chunks.push({ type, start: at, data: at + 8, length });
    at += 12 + length;
    if (type === 'IEND') {
      if (idat === 0) return { kind: 'damaged' };
      if (colourType === 3 && !plte) return { kind: 'damaged' };
      const interlaced = bytes[28] === 1;
      return { kind: 'ok', chunks, width, height, colourType, depth, interlaced, size: pngDataSize(width, height, colourType, depth, interlaced) };
    }
  }
  return { kind: 'damaged' };
}

/** A PNG's header description (png-image.ts), or undefined for a PNG `walkPng` calls damaged, or a file that is not a PNG. */
export function pngHeader(bytes: Uint8Array): PngHeader | undefined {
  const walk = walkPng(bytes);
  return walk.kind === 'ok' ? pngHeaderOf(walk) : undefined;
}

/**
 * Puts one PNG into a pdf-lib `context` through the shared bounded step (png-image.ts): passed through when it reads
 * strictly, else decoded by pdf-lib and packed within the job's budgets. Throws for a PNG `walkPng` calls damaged.
 */
export function pngImage(context: PdfLibContext, file: Uint8Array, options: PngImageOptions): Promise<PngImage> {
  const walk = walkPng(file);
  if (walk.kind !== 'ok') throw new Error('A picture cannot be read.');
  return pngImageFrom(context, file, walk, pngHeaderOf(walk), () => pngForPdf(file), options);
}

function readPng(bytes: Uint8Array): PictureRead {
  const walk = walkPng(bytes);
  if (walk.kind !== 'ok') return walk;
  const exif = walk.chunks.find((chunk) => chunk.type === 'eXIf');
  const orientation = exif ? readOrientation(bytes.subarray(exif.data, exif.data + exif.length)) : 1;
  const components = walk.colourType === 0 || walk.colourType === 4 ? 1 : 3;
  const animated = walk.chunks.some((chunk) => chunk.type === 'acTL');
  return { kind: 'ok', picture: { type: 'png', width: walk.width, height: walk.height, components, orientation, animated } };
}

class TooLong extends Error {}

/** The chunks pdf-lib's PNG decoder is given. Text, profiles, animation and every other chunk are left out, so it never reads them. */
const pdfPngChunks = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);

/**
 * A PNG rebuilt from its IHDR, PLTE, tRNS, IDAT and IEND chunks only, for
 * pdf-lib. pdf-lib's decoder inflates every text chunk with no limit, and
 * refuses animated PNGs, so nothing else reaches it; an animated PNG gives its
 * default picture. The colour profile is read on its own, by `pngProfile`.
 * Gives undefined for a PNG that `readPicture` does not pass.
 */
export function pngForPdf(bytes: Uint8Array): Uint8Array | undefined {
  const walk = walkPng(bytes);
  if (walk.kind !== 'ok') return undefined;
  const kept = walk.chunks.filter((chunk) => pdfPngChunks.has(chunk.type));
  const out = new Uint8Array(8 + kept.reduce((sum, chunk) => sum + 12 + chunk.length, 0));
  out.set(bytes.subarray(0, 8));
  let at = 8;
  for (const chunk of kept) {
    out.set(bytes.subarray(chunk.start, chunk.start + 12 + chunk.length), at);
    at += 12 + chunk.length;
  }
  return out;
}

const channelsFor: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** How many bytes a PNG's image data inflates to, from its header: each row's bytes and its filter byte, for every Adam7 pass when interlaced. */
export function pngDataSize(width: number, height: number, colourType: number, depth: number, interlaced: boolean): number {
  const bitsPerPixel = channelsFor[colourType]! * depth;
  const rows = (w: number, h: number) => (w === 0 || h === 0 ? 0 : (Math.ceil((w * bitsPerPixel) / 8) + 1) * h);
  if (!interlaced) return rows(width, height);
  // The seven Adam7 passes: start column, start row, column step, row step.
  const passes = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
  ];
  return passes.reduce((sum, [x, y, dx, dy]) => sum + rows(Math.ceil((width - x!) / dx!), Math.ceil((height - y!) / dy!)), 0);
}

/** Bytes allowed past the size the header implies, for encoders that add a little. */
const pngDataMargin = 1024;

/** Packed bytes given to fflate at a time by `pngDataRead`, filled across chunk boundaries (design decision 2). */
const readPiece = 16 * 1024;

/** fflate 0.8.3's `Inflate`, as `pngDataRead` reads it: its state and the input it holds (pinned by tests/unit/picture.test.ts). */
type InflateState = { s: { f?: number; l?: unknown; p?: number }; p: Uint8Array };

/**
 * Whether a PNG's image data inflates to no more than its header says it should, and, when it does, how many bytes
 * follow its deflate stream (bound-png-embedding, design decision 2). One fflate pass: the joined IDAT data after the
 * 2-byte zlib header is given in full pieces of 16 KiB, filled across chunk boundaries through one reused buffer, the
 * output counted and let go; it stops as soon as the final block has ended, read from the `Inflate`'s own state (the
 * one place it is read), so nothing after the stream's end is pushed: fflate copies all its held input on every push
 * after the end, which made junk after a stream quadratic. `trailing` is the bytes not yet pushed, plus the input the
 * `Inflate` holds but has not used. Data that stops before its stream ends, or inflates past the header's size plus
 * 1 KiB, does not fit. A PNG over it is damaged: a small file whose data would fill all memory must never reach pdf-lib.
 */
export function pngDataRead(bytes: Uint8Array, fflate: { Inflate: InflateClass }): DataRead {
  const walk = walkPng(bytes);
  if (walk.kind !== 'ok') return { fits: false };
  const limit = walk.size + pngDataMargin;
  const idat = walk.chunks.filter((chunk) => chunk.type === 'IDAT');
  // The zlib header's two bytes, which may lie in two chunks (a first IDAT of one byte is a sound PNG).
  const head: number[] = [];
  for (let index = 0; index < idat.length && head.length < 2; index++) {
    const chunk = idat[index]!;
    for (let at = chunk.data; at < chunk.data + chunk.length && head.length < 2; at++) head.push(bytes[at]!);
  }
  if (head.length < 2 || (head[0]! & 0x0f) !== 8 || ((head[0]! << 8) | head[1]!) % 31 !== 0) return { fits: false };
  let size = 0;
  const inflater = new fflate.Inflate((chunk) => {
    size += chunk.length;
    if (size > limit) throw new TooLong();
  });
  const state = inflater as unknown as InflateState;
  const ended = () => state.s.f === 1 && !state.s.l;
  let total = 0;
  for (const chunk of idat) total += chunk.length;
  total -= 2;
  const staging = new Uint8Array(readPiece);
  let held = 0;
  let pushed = 0;
  let skip = 2;
  try {
    for (let index = 0; index < idat.length; index++) {
      const chunk = idat[index]!;
      const end = chunk.data + chunk.length;
      let at = chunk.data + Math.min(skip, chunk.length);
      skip -= at - chunk.data;
      while (at < end) {
        const take = Math.min(readPiece - held, end - at);
        staging.set(bytes.subarray(at, at + take), held);
        held += take;
        at += take;
        if (held === readPiece) {
          inflater.push(staging);
          pushed += held;
          held = 0;
          if (ended()) return { fits: true, trailing: total - pushed + state.p.length - Math.ceil((state.s.p ?? 0) / 8) };
        }
      }
    }
    if (held > 0) {
      inflater.push(staging.subarray(0, held));
      pushed += held;
    }
  } catch {
    return { fits: false };
  }
  // Data that stops before its stream ends is damaged, as pdf-lib could not read it either.
  if (!ended()) return { fits: false };
  return { fits: true, trailing: total - pushed + state.p.length - Math.ceil((state.s.p ?? 0) / 8) };
}

/** Whether a PNG's image data inflates to no more than its header says it should (`pngDataRead`). */
export function pngDataFits(bytes: Uint8Array, fflate: { Inflate: InflateClass }): boolean {
  return pngDataRead(bytes, fflate).fits;
}

/**
 * A PNG's colour profile from its iCCP chunk, inflated with limits on what goes
 * in and what comes out, and checked against the picture as pdf-lib stores it:
 * always three-component RGB, so only an RGB profile is kept.
 */
export function pngProfile(bytes: Uint8Array, fflate: { Inflate: InflateClass }): Uint8Array | undefined {
  const walk = walkPng(bytes);
  // Only a colour PNG: pdf-lib stores grey ones as RGB too, but their profile is grey.
  if (walk.kind !== 'ok' || ![2, 3, 6].includes(walk.colourType)) return undefined;
  const chunk = walk.chunks.find((each) => each.type === 'iCCP');
  if (!chunk || chunk.length > maxProfileBytes) return undefined;
  const data = bytes.subarray(chunk.data, chunk.data + chunk.length);
  // A name of 1 to 79 bytes, a zero, the method (0), then zlib data.
  const nameEnd = data.indexOf(0);
  if (nameEnd < 1 || nameEnd > 79 || data[nameEnd + 1] !== 0) return undefined;
  const zlib = data.subarray(nameEnd + 2);
  if (zlib.length < 3 || (zlib[0]! & 0x0f) !== 8 || ((zlib[0]! << 8) | zlib[1]!) % 31 !== 0 || (zlib[1]! & 0x20) !== 0) return undefined;
  const inflated = inflateLimited(zlib.subarray(2), fflate.Inflate, maxProfileBytes);
  return inflated && profileFits(inflated, 3) ? inflated : undefined;
}

// ---------------------------------------------------------------------------
// Colour profiles

const spaceFor: Record<number, string> = { 1: 'GRAY', 3: 'RGB ', 4: 'CMYK' };
const keptClasses = new Set(['mntr', 'scnr', 'prtr', 'spac']);

/**
 * Whether a profile is whole and fits a picture of `components` colours: its
 * own size equals its bytes, it says it is a profile, its colour space matches
 * and its class is display, input, output or colour space.
 */
export function profileFits(profile: Uint8Array, components: number): boolean {
  if (profile.length < 132 || profile.length > maxProfileBytes) return false;
  if (u32(profile, 0) !== profile.length) return false;
  if (!startsWith(profile, 36, 'acsp')) return false;
  if (text(profile, 16, 4) !== spaceFor[components]) return false;
  return keptClasses.has(text(profile, 12, 4));
}

/** The tags that carry colour data. Every other tag, including descriptions, copyright and device names, is left out. */
const colourTags = new Set(['rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC', 'kTRC', 'wtpt', 'bkpt', 'chad', 'A2B0', 'A2B1', 'A2B2', 'B2A0', 'B2A1', 'B2A2', 'gamt', 'chrm']);

const ascii = (value: string) => Uint8Array.from(value, (char) => char.charCodeAt(0));

/** A fixed description and an empty copyright, in the profile's own version's format, as the ICC standard requires both. */
function requiredTexts(major: number): { desc: Uint8Array; cprt: Uint8Array } {
  const description = 'Colour profile';
  if (major >= 4) {
    const mluc = (value: string) => {
      const out = new Uint8Array(28 + value.length * 2);
      out.set(ascii('mluc'));
      out.set([0, 0, 0, 1, 0, 0, 0, 12], 8);
      out.set(ascii('enUS'), 16);
      const view = new DataView(out.buffer);
      view.setUint32(20, value.length * 2);
      view.setUint32(24, 28);
      for (let index = 0; index < value.length; index++) view.setUint16(28 + index * 2, value.charCodeAt(index));
      return out;
    };
    return { desc: mluc(description), cprt: mluc('') };
  }
  // textDescriptionType: ASCII with its count, then an empty Unicode and an empty ScriptCode part.
  const desc = new Uint8Array(12 + description.length + 1 + 4 + 4 + 2 + 1 + 67);
  desc.set(ascii('desc'));
  new DataView(desc.buffer).setUint32(8, description.length + 1);
  desc.set(ascii(description), 12);
  // textType: an empty ASCII string.
  const cprt = new Uint8Array(13);
  cprt.set(ascii('text'));
  return { desc, cprt };
}

/**
 * Rebuilds a profile with only its colour data: a tag table holding only colour
 * tags, each data block copied once, and the header's preferred CMM, date,
 * platform, device maker and model, attributes, creator and profile ID cleared. A fixed description and an
 * empty copyright are written in their place. Gives undefined for a profile
 * that cannot be read or has no colour tags.
 */
export function profileColourOnly(profile: Uint8Array): Uint8Array | undefined {
  if (profile.length < 132 || u32(profile, 0) !== profile.length) return undefined;
  const count = u32(profile, 128);
  if (count > maxProfileTags || 132 + count * 12 > profile.length) return undefined;
  // Blocks by where they sit in the old profile, so tags that share one still share it.
  const blocks = new Map<string, { offset: number; size: number }>();
  const tags: { signature: string; key: string }[] = [];
  for (let index = 0; index < count; index++) {
    const at = 132 + index * 12;
    const signature = text(profile, at, 4);
    if (!colourTags.has(signature) || tags.some((tag) => tag.signature === signature)) continue;
    const offset = u32(profile, at + 4);
    const size = u32(profile, at + 8);
    if (size < 8 || offset < 132 || offset + size > profile.length) continue;
    const key = `${offset}:${size}`;
    blocks.set(key, { offset, size });
    tags.push({ signature, key });
  }
  if (tags.length === 0) return undefined;
  const major = profile[8]!;
  const { desc, cprt } = requiredTexts(major);
  const pad = (value: number) => (value + 3) & ~3;
  const allTags = [...tags.map((tag) => ({ signature: tag.signature, key: tag.key })), { signature: 'desc', key: 'desc' }, { signature: 'cprt', key: 'cprt' }];
  const datas = new Map<string, Uint8Array>([
    ...[...blocks].map(([key, block]) => [key, profile.subarray(block.offset, block.offset + block.size)] as [string, Uint8Array]),
    ['desc', desc],
    ['cprt', cprt],
  ]);
  let at = pad(132 + allTags.length * 12);
  const placed = new Map<string, number>();
  for (const [key, data] of datas) {
    placed.set(key, at);
    at = pad(at + data.length);
  }
  if (at > maxProfileBytes) return undefined;
  const out = new Uint8Array(at);
  const view = new DataView(out.buffer);
  out.set(profile.subarray(0, 128));
  view.setUint32(0, out.length);
  // Cleared: the preferred CMM, date and time, primary platform, device maker and model, attributes,
  // creator, profile ID, and the reserved bytes.
  out.fill(0, 4, 8);
  out.fill(0, 24, 36);
  out.fill(0, 40, 44);
  out.fill(0, 48, 64);
  out.fill(0, 80, 128);
  view.setUint32(128, allTags.length);
  allTags.forEach((tag, index) => {
    const entry = 132 + index * 12;
    const data = datas.get(tag.key)!;
    out.set(ascii(tag.signature), entry);
    view.setUint32(entry + 4, placed.get(tag.key)!);
    view.setUint32(entry + 8, data.length);
  });
  for (const [key, data] of datas) out.set(data, placed.get(key)!);
  return out;
}

// ---------------------------------------------------------------------------

/** Reads a JPG or a PNG from its bytes, without decoding it. */
export function readPicture(bytes: Uint8Array): PictureRead {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return readJpeg(bytes);
  if (bytes.length >= 8 && pngSignature.every((byte, index) => bytes[index] === byte)) return readPng(bytes);
  return { kind: 'damaged' };
}

// ---------------------------------------------------------------------------
// A picture chosen for an option (src/widget/option-values.ts's `optionPictures`).

const mimeFor: Record<PictureType, PictureMime> = { jpeg: 'image/jpeg', png: 'image/png' };

/**
 * Whether a picture's bytes may be used under a rule, read without decoding a pixel, every read
 * bounds-checked: `readPicture` damaged or unsupported is that; a type the rule does not take is
 * damaged (the page sniffed it first, so only a file whose header lies reaches here); a PNG whose
 * data inflates past its header (`pngDataFits`) or a JPG `jpegForPdf` cannot rebuild is damaged; else
 * ready, with its width × height as stored. Size never refuses: a large picture gets a notice on the page.
 * It always takes fflate, JPG or PNG, so the files fetched are the same whatever the picture's type.
 */
export function pictureOutcome(bytes: Uint8Array, rule: PictureRule, fflate: { Inflate: InflateClass }): PictureOutcome {
  const read = readPicture(bytes);
  if (read.kind !== 'ok') return read;
  const { picture } = read;
  if (!rule.types.includes(mimeFor[picture.type])) return { kind: 'damaged' };
  if (picture.type === 'png' ? !pngDataFits(bytes, fflate) : jpegForPdf(bytes) === undefined) return { kind: 'damaged' };
  return { kind: 'ready', pixels: picture.width * picture.height };
}

/**
 * For an engine: the bytes when `value` is bytes whose outcome under the tool's own rule for `key` is
 * ready; else `undefined`, and the engine throws `PictureRefused` before it reads the PDF. Only own keys
 * count, so `__proto__` or `toString` is never taken for a tool or a picture. A large picture is taken.
 * The engine passes `optionPictures` as `table` itself (see the note on the imports above).
 */
export function acceptedPicture(tool: string, key: string, value: unknown, fflate: { Inflate: InflateClass }, table: PictureTable): Uint8Array | undefined {
  if (!(value instanceof Uint8Array) || !Object.hasOwn(table, tool)) return undefined;
  const byKey = table[tool];
  const rule = byKey !== undefined && Object.hasOwn(byKey, key) ? byKey[key] : undefined;
  if (rule === undefined) return undefined;
  return pictureOutcome(value, rule, fflate).kind === 'ready' ? value : undefined;
}

// ---------------------------------------------------------------------------
// Saving a decoded picture as a JPG. Here, beside `walkJpeg` and `jpegForPdf`, so a tool that saves a decoded
// picture as a JPG never fetches the picture steps that make pictures smaller (shrink.ts), which re-exports these.

/** A decoded picture. `close` lets go of its pixels. */
export type Decoded = { image: unknown; close(): void };

/** A JPG decoded at `width` by `height`, ready to be encoded once or more. Its caller closes `picture`. */
export type DecodedJpeg = { picture: Decoded; width: number; height: number };

/** The sentence thrown when a picture step is asked to do what it cannot. */
export const cannotRedo = 'A picture step was given a picture it cannot redo.';

type DrawingContext = { drawImage(image: unknown, x: number, y: number, width: number, height: number): void; imageSmoothingQuality?: string };
const isWhole = (value: unknown, least: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= least;

/**
 * A decoded JPG drawn at `size` and saved at `quality`, as JPG data ready to
 * go in with its number of colours, or undefined when what the encoder wrote
 * is not one 8-bit grey or RGB frame of exactly that size. The drawing is
 * smoothed at high quality only when `size` differs from the decoded size.
 * The decoded picture is not closed here.
 */
export async function encodeJpeg(
  decoded: DecodedJpeg,
  size: { width: number; height: number },
  quality: number,
  canvases: JpegCanvasMaker,
): Promise<{ bytes: Uint8Array; components: 1 | 3 } | undefined> {
  if (!isWhole(size.width, 1) || !isWhole(size.height, 1)) throw new Error(cannotRedo);
  let encoded: Uint8Array;
  const { canvas, context } = canvases.create(size.width, size.height);
  try {
    const drawing = context as DrawingContext;
    if (size.width !== decoded.width || size.height !== decoded.height) drawing.imageSmoothingQuality = 'high';
    drawing.drawImage(decoded.picture.image, 0, 0, size.width, size.height);
    encoded = await canvases.jpeg(canvas, quality);
  } finally {
    canvases.release(canvas);
  }
  // What the encoder wrote, without any profile or details it added, checked before it goes in.
  const written = jpegForPdf(encoded);
  const frame = written ? walkJpeg(written.bytes) : undefined;
  if (!written || frame?.kind !== 'ok' || frame.frame.width !== size.width || frame.frame.height !== size.height) return undefined;
  const components = frame.frame.components;
  if (components !== 1 && components !== 3) return undefined;
  return { bytes: written.bytes, components };
}

/**
 * A file's units and charged bytes against the shared picture work budget, from its header alone: a PNG's on its
 * header's path, a JPG charged its colour profile's bytes (its data earns nothing); undefined for any other file, or one
 * that cannot be read (design decision 4).
 */
export function pictureUnits(file: Uint8Array): { units: number; charged: number } | undefined {
  const read = readPicture(file);
  if (read.kind !== 'ok') return undefined;
  if (read.picture.type === 'jpeg') return { units: jpegUnits(jpegForPdf(file)?.profile?.length ?? 0), charged: 0 };
  const header = pngHeader(file);
  return header ? { units: pngUnits(header), charged: header.charged } : undefined;
}

/**
 * Starts a job's picture work (Build decision 19, shared by Image to PDF, WebP and TIFF to PDF and Sign PDF): counts
 * every file from its header before anything is inflated (`OverBudget` past the limit, before `fflate` is asked for),
 * then reads every PNG's data once, throwing `FileDamaged` with its place from 1 at the first that does not fit, so a
 * damaged PNG anywhere in the list stops the job before any picture is decoded. It lives here, not in png-image.ts,
 * because the PNG walk and `pngDataRead` are here and png-image.ts imports no value from this file.
 */
export async function startPngJob(files: readonly Uint8Array[], fflate: () => Promise<{ Inflate: InflateClass }>): Promise<{ job: PngJob; reads: (DataRead | undefined)[] }> {
  const counts = files.map((file) => pictureUnits(file));
  const job = new PngJob(counts.reduce((sum, each) => sum + (each?.charged ?? 0), 0));
  counts.forEach((each, index) => {
    if (each) job.count(files[index]!, each.units);
  });
  const headers = files.map((file) => pngHeader(file));
  if (!headers.some(Boolean)) return { job, reads: files.map(() => undefined) };
  const given = await fflate();
  const reads = files.map((file, index) => {
    if (!headers[index]) return undefined;
    const read = pngDataRead(file, given);
    if (!read.fits) throw new FileDamaged(index + 1);
    return read;
  });
  return { job, reads };
}

