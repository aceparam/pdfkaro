// Reads a TIFF for WebP and TIFF to PDF, with no library (add-heic-webp-tiff-to-pdf, design decisions 5 and 9).
// `readTiff` walks the directories and checks every bound from the headers before anything is unpacked: sizes,
// codings, strips and tiles, and the work a job would do. `unpackPage` then unpacks one page's lossless data in
// bands of a fixed size, never holding the whole page. A pure module: fflate's streaming inflater comes in as an
// argument; JPEG strips are decoded by the browser, in the engine.
//
// Every loop is capped, every offset checked against the file, and every unpacker stops at the size the header gives.

import type { FileCost } from './types';
import { CcittDamaged, ccittScratch, decodeCcitt, type CcittMode, type CcittScratch } from './ccitt';
import { walkJpeg } from './picture';
import { decodeBudget, packWeight, pixelBudget, workBudget } from '../widget/budget';
import { isZlib, pushPieces, type InflateClass } from './zlib';

/** The bounds of a TIFF, counted before any work (the spec's "Bounds on TIFF structure" and "size and work"). */
export const tiffBounds = {
  directories: 100_000,
  entriesPerDirectory: 1_000,
  entries: 2_000_000,
  stripsAndTiles: 1_000_000,
  /** The widest and tallest page. */
  side: 65_535,
  /** The most a page may unpack to, at the depth it is stored in the PDF: 256 MiB. */
  pageBytes: 256 * 1024 * 1024,
  /** The most a strip, tile, row of tiles or JPEG strip that must be held whole may unpack to: 64 MiB. */
  heldBytes: 64 * 1024 * 1024,
  /** The largest `JPEGTables`. */
  jpegTables: 64 * 1024,
  /** The fixed size of a band of rows handed on at a time. */
  bandBytes: 4 * 1024 * 1024,
  /** The least a browser decode is charged against the work budget. */
  decodeCharge: 64 * 1024,
  /** The least any page is charged against the work budget, whatever its size or path, so a job holds at most 32,768 pages. */
  pageCharge: 64 * 1024,
  /** The longest colour profile read (tag 34675, or inside a JPG): 4 MiB, as `maxProfileBytes` in picture.ts. */
  profileBytes: 4 * 1024 * 1024,
  /** The most pixels the browser may decode for one page (the owner's limit of 30 Nov 2026), written once in budget.ts. */
  browserPixels: pixelBudget,
} as const;

/** How a page's pixels go into the PDF. */
export type TiffColour = 'grey' | 'rgb' | 'cmyk' | 'palette';

export type TiffPage = {
  width: number;
  height: number;
  /** 1 to 8, as EXIF counts. */
  orientation: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  colour: TiffColour;
  /** Bits per sample as stored: 1, 2, 4, 8 or 16. */
  bits: number;
  /** Samples per pixel as stored, the alpha sample included. */
  samples: number;
  /** The last sample's alpha: associated (premultiplied) or unassociated, or none. */
  alpha?: 'associated' | 'unassociated';
  whiteIsZero: boolean;
  /** Photometric YCbCr (with JPEG only): the JPG's own decoder turns its colours into RGB. */
  ycbcr: boolean;
  planar: boolean;
  compression: number;
  predictor: boolean;
  littleEndian: boolean;
  /** FillOrder 2: bits lowest first (CCITT data). */
  reversed: boolean;
  /** T4Options bit 0: two-dimensional Group 3 rows. */
  twoD: boolean;
  /** 16-bit palette entries, red then green then blue. */
  palette?: Uint16Array;
  /** Strips (rows per strip) or tiles; offsets and byte counts, planes one after another when planar. */
  layout: { kind: 'strips'; rowsPerStrip: number } | { kind: 'tiles'; tileWidth: number; tileHeight: number };
  offsets: number[];
  counts: number[];
  /** JPEG: the tables to put in front of each strip, without their end marker; and whether the whole page is one JPG. */
  jpegTables?: Uint8Array;
  /** How the page goes in: unpacked without loss, one whole JPG put in as it is, or JPEG strips redrawn by the browser. */
  path: 'lossless' | 'jpeg-whole' | 'jpeg-redraw';
  /** The colour profile (tag 34675), raw: checked and cleaned by the engine. */
  profile?: Uint8Array;
  /** What the page unpacks to, at the depth the PDF stores it, alpha included. */
  outputBytes: number;
};

export type TiffRead =
  | { kind: 'ok'; pages: TiffPage[]; cost: FileCost; largestPixels: number }
  | { kind: 'damaged' }
  | { kind: 'unsupported' }
  | { kind: 'too-large'; reason: 'page'; width: number; height: number; limit: 'side' } | { kind: 'too-large'; reason: 'page'; width: number; height: number; limit: 'memory'; bytes: number }
  | { kind: 'too-large'; reason: 'work' }
  | { kind: 'too-large'; reason: 'pixels'; pixels: number };

class Refused extends Error {
  constructor(readonly outcome: Exclude<TiffRead, { kind: 'ok' }>) {
    super('The TIFF was refused.');
  }
}
const damaged = (): never => {
  throw new Refused({ kind: 'damaged' });
};
const unsupported = (): never => {
  throw new Refused({ kind: 'unsupported' });
};

const typeSizes: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };

/** The codings this tool unpacks itself, and JPEG, which the browser decodes. */
const takenCompressions = new Set([1, 2, 3, 4, 5, 7, 8, 32946, 32773]);

type Entry = { type: number; count: number; at: number };

/** Whether a file starts like a TIFF this tool reads (BigTIFF is not). */
export function isTiff(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0) || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 0x2a));
}

/**
 * Reads a TIFF's structure and every bound, unpacking nothing. Gives the main pages (reduced-size copies, masks and
 * sub-pictures skipped), the file's own cost against the shared budget, or why it is refused.
 */
export function readTiff(bytes: Uint8Array): TiffRead {
  try {
    return walk(bytes);
  } catch (error) {
    if (error instanceof Refused) return error.outcome;
    throw error;
  }
}

function walk(bytes: Uint8Array): TiffRead {
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2b) || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[3] === 0x2b))) unsupported();
  if (!isTiff(bytes)) damaged();
  const little = bytes[0] === 0x49;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, little) : damaged());
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, little) : damaged());

  const seen = new Set<number>();
  let entriesSeen = 0;
  let stripsSeen = 0;
  // Browser decodes the file's redrawn pages need, counted across every directory before any JPEG is looked at.
  let redraws = 0;
  // Work counted page by page as directories are read, so a file of very many pages stops at once.
  let work = 0;
  let decodes = 0;
  let largestPixels = 0;
  const pages: TiffPage[] = [];
  const ranges: [number, number][] = [];
  let offset = u32(4);
  while (offset !== 0) {
    if (seen.has(offset) || seen.size >= tiffBounds.directories) damaged();
    seen.add(offset);
    if (offset < 8 || offset + 2 > bytes.length) damaged();
    const count = u16(offset);
    if (count === 0 || count > tiffBounds.entriesPerDirectory) damaged();
    entriesSeen += count;
    if (entriesSeen > tiffBounds.entries) damaged();
    if (offset + 2 + count * 12 + 4 > bytes.length) damaged();
    const entries = new Map<number, Entry>();
    for (let index = 0; index < count; index++) {
      const at = offset + 2 + index * 12;
      const tag = u16(at);
      const type = u16(at + 2);
      const items = u32(at + 4);
      const size = typeSizes[type];
      if (size === undefined) continue;
      const total = size * items;
      if (!Number.isSafeInteger(total)) damaged();
      const valueAt = total <= 4 ? at + 8 : u32(at + 8);
      if (valueAt + total > bytes.length) damaged();
      entries.set(tag, { type, count: items, at: valueAt });
    }
    const next = u32(offset + 2 + count * 12);
    const read = (entry: Entry | undefined, limit: number): number[] => {
      if (!entry) return [];
      if (entry.count > limit) damaged();
      const values: number[] = [];
      for (let index = 0; index < entry.count; index++) {
        if (entry.type === 3) values.push(u16(entry.at + index * 2));
        else if (entry.type === 4 || entry.type === 13) values.push(u32(entry.at + index * 4));
        else if (entry.type === 1 || entry.type === 7) values.push(bytes[entry.at + index]!);
        else damaged();
      }
      return values;
    };
    const one = (tag: number, otherwise?: number): number => {
      const values = read(entries.get(tag), 1);
      if (values.length === 0) return otherwise === undefined ? damaged() : otherwise;
      return values[0]!;
    };
    const subfile = one(254, 0);
    const oldSubfile = one(255, 1);
    if (!(subfile & 1) && !(subfile & 4) && oldSubfile !== 2) {
      const page = pageOf(bytes, entries, read, one, little, stripsSeen);
      stripsSeen += page.offsets.length;
      if (stripsSeen > tiffBounds.stripsAndTiles) damaged();
      for (let index = 0; index < page.offsets.length; index++) ranges.push([page.offsets[index]!, page.counts[index]!]);
      if (page.path === 'jpeg-redraw') {
        redraws += page.offsets.length;
        if (redraws > decodeBudget) throw new Refused({ kind: 'too-large', reason: 'work' });
      }
      const cost = pageCost(page);
      work += cost.work;
      decodes += cost.decodes;
      if (work > workBudget) throw new Refused({ kind: 'too-large', reason: 'work' });
      largestPixels = Math.max(largestPixels, page.width * page.height);
      pages.push(page);
    }
    offset = next;
  }
  if (pages.length === 0) damaged();
  // Strip and tile ranges must not overlap (sorted, then one pass), so together they are never more than the file.
  ranges.sort((a, b) => a[0] - b[0]);
  for (let index = 1; index < ranges.length; index++) if (ranges[index]![0] < ranges[index - 1]![0] + ranges[index - 1]![1]) damaged();
  // Only now, with every bound counted, is any JPEG looked at.
  for (const page of pages) if (page.compression === 7) checkJpegPieces(bytes, page);
  return { kind: 'ok', pages, cost: { work, decodes }, largestPixels };
}

/** The bytes one row of a page unpacks to as stored, for one plane or all samples. */
function storedRowBytes(width: number, samples: number, bits: number): number {
  return Math.ceil((width * samples * bits) / 8);
}

/**
 * What one page costs against the shared budget: unpacking at job time, a Deflate check at read time, or browser
 * decodes; then what our deflate packs for it (its rows and alpha without loss, and its colour profile), at
 * `packWeight` a byte (bound-fflate-packing); and never less than `pageCharge`, as every page costs the PDF writer
 * something (stage 2, security S2).
 */
export function pageCost(page: TiffPage): FileCost {
  const packed = packWeight * profileBytes(page);
  if (page.path === 'jpeg-whole') return { work: Math.max(packed, tiffBounds.pageCharge), decodes: 0 };
  if (page.path === 'jpeg-redraw') {
    let work = packed;
    const pieces = piecesOf(page);
    for (const piece of pieces) work += Math.max(piece.width * piece.rows * 4, tiffBounds.decodeCharge);
    return { work: Math.max(work, tiffBounds.pageCharge), decodes: pieces.length };
  }
  const stored = page.counts.length > 0 ? statedTotal(page) : 0;
  const deflate = page.compression === 8 || page.compression === 32946;
  return { work: Math.max(stored * (deflate ? 2 : 1) + packWeight * page.outputBytes + packed, tiffBounds.pageCharge), decodes: 0 };
}

/**
 * The most colour profile our deflate packs for a page: its own (tag 34675); with none, a whole JPG's page may carry
 * one inside the JPG, which is never longer than the JPG itself nor than the 4 MiB a profile may be.
 */
function profileBytes(page: TiffPage): number {
  if (page.profile) return page.profile.length;
  return page.path === 'jpeg-whole' ? Math.min(page.counts[0] ?? 0, tiffBounds.profileBytes) : 0;
}

/** The sum of every strip's or tile's stated unpacked size. */
function statedTotal(page: TiffPage): number {
  let total = 0;
  for (const piece of piecesOf(page)) total += piece.bytes;
  return total;
}

/** Each strip or tile: where its pixels go, and the size it unpacks to. */
export type Piece = { index: number; plane: number; x: number; y: number; width: number; rows: number; bytes: number };

export function piecesOf(page: TiffPage): Piece[] {
  const planes = page.planar ? page.samples : 1;
  const perPlaneSamples = page.planar ? 1 : page.samples;
  const pieces: Piece[] = [];
  if (page.layout.kind === 'strips') {
    const rps = page.layout.rowsPerStrip;
    const perPlane = Math.ceil(page.height / rps);
    for (let plane = 0; plane < planes; plane++) {
      for (let strip = 0; strip < perPlane; strip++) {
        const y = strip * rps;
        const rows = Math.min(rps, page.height - y);
        pieces.push({ index: plane * perPlane + strip, plane, x: 0, y, width: page.width, rows, bytes: rows * storedRowBytes(page.width, perPlaneSamples, page.bits) });
      }
    }
  } else {
    const { tileWidth, tileHeight } = page.layout;
    const across = Math.ceil(page.width / tileWidth);
    const down = Math.ceil(page.height / tileHeight);
    for (let plane = 0; plane < planes; plane++) {
      for (let row = 0; row < down; row++) {
        for (let col = 0; col < across; col++) {
          pieces.push({
            index: plane * across * down + row * across + col,
            plane,
            x: col * tileWidth,
            y: row * tileHeight,
            width: tileWidth,
            rows: tileHeight,
            bytes: tileHeight * storedRowBytes(tileWidth, perPlaneSamples, page.bits),
          });
        }
      }
    }
  }
  return pieces;
}

function pageOf(
  bytes: Uint8Array,
  entries: Map<number, Entry>,
  read: (entry: Entry | undefined, limit: number) => number[],
  one: (tag: number, otherwise?: number) => number,
  little: boolean,
  stripsSeen: number,
): TiffPage {
  const width = one(256);
  const height = one(257);
  if (width < 1 || height < 1) damaged();
  const compression = one(259, 1);
  const photometric = one(262);
  const samples = one(277, 1);
  if (samples < 1 || samples > 5) unsupported();
  const bitsList = read(entries.get(258), 5);
  const bits = bitsList.length === 0 ? 1 : bitsList[0]!;
  if (bitsList.some((value) => value !== bits)) unsupported();
  if (read(entries.get(339), 5).some((value) => value !== 1)) unsupported();
  if (!takenCompressions.has(compression)) unsupported();
  const planarValue = one(284, 1);
  if (planarValue !== 1 && planarValue !== 2) damaged();
  const predictorValue = one(317, 1);
  if (predictorValue !== 1 && predictorValue !== 2) unsupported();
  const fill = one(266, 1);
  const extras = read(entries.get(338), 5);
  // The base samples of each photometric, and the bits each allows.
  let colour: TiffColour;
  let base: number;
  let allowed: number[];
  switch (photometric) {
    case 0:
    case 1:
      colour = 'grey';
      base = 1;
      allowed = [1, 2, 4, 8, 16];
      break;
    case 2:
      colour = 'rgb';
      base = 3;
      allowed = [8, 16];
      break;
    case 3:
      colour = 'palette';
      base = 1;
      allowed = [1, 2, 4, 8];
      break;
    case 5:
      if (one(332, 1) !== 1 || (entries.has(334) && one(334) !== 4)) unsupported();
      colour = 'cmyk';
      base = 4;
      allowed = [8];
      break;
    case 6:
      if (compression !== 7) unsupported();
      colour = 'rgb';
      base = 3;
      allowed = [8];
      break;
    default:
      return unsupported();
  }
  if (!allowed.includes(bits)) unsupported();
  // At most one extra sample is taken, the last, as alpha; any other shape of extra samples is unsupported.
  if (samples !== base + extras.length && !(extras.length === 0 && samples === base)) unsupported();
  if (extras.length > 1) unsupported();
  let alpha: TiffPage['alpha'];
  if (extras.length === 1) {
    if (extras[0] === 1) alpha = 'associated';
    else if (extras[0] === 2) alpha = 'unassociated';
    else unsupported();
    if (bits < 8 || colour === 'palette') unsupported();
  }
  if (samples !== base + (alpha ? 1 : 0)) unsupported();
  const ccitt = compression === 2 || compression === 3 || compression === 4;
  if (ccitt && (bits !== 1 || samples !== 1 || colour !== 'grey')) unsupported();
  if (compression === 3 && one(292, 0) & 2) unsupported();
  if (compression === 4 && one(293, 0) & 2) unsupported();
  if (predictorValue === 2 && bits < 8) unsupported();
  if (compression === 7 && (bits !== 8 || planarValue !== 1 || alpha)) unsupported();
  if (planarValue === 2 && bits < 8) unsupported();
  if (width > tiffBounds.side || height > tiffBounds.side) throw new Refused({ kind: 'too-large', reason: 'page', width, height, limit: 'side' });

  // Strips or tiles.
  const planes = planarValue === 2 ? samples : 1;
  let layout: TiffPage['layout'];
  let offsetsEntry: Entry | undefined;
  let countsEntry: Entry | undefined;
  let expected: number;
  if (entries.has(322) || entries.has(324)) {
    const tileWidth = one(322);
    const tileHeight = one(323);
    if (tileWidth < 16 || tileHeight < 16 || tileWidth % 16 !== 0 || tileHeight % 16 !== 0) damaged();
    // A tile larger than the picture padded to whole tiles is damage.
    layout = { kind: 'tiles', tileWidth, tileHeight };
    expected = Math.ceil(width / tileWidth) * Math.ceil(height / tileHeight) * planes;
    offsetsEntry = entries.get(324);
    countsEntry = entries.get(325);
  } else {
    const rowsPerStrip = Math.min(one(278, 0xffffffff), height);
    if (rowsPerStrip < 1) damaged();
    layout = { kind: 'strips', rowsPerStrip };
    expected = Math.ceil(height / rowsPerStrip) * planes;
    offsetsEntry = entries.get(273);
    countsEntry = entries.get(279);
  }
  if (!offsetsEntry || !countsEntry) damaged();
  if (expected > tiffBounds.stripsAndTiles - stripsSeen) damaged();
  if (offsetsEntry!.count !== expected || countsEntry!.count !== expected) damaged();
  const offsets = read(offsetsEntry, expected);
  const counts = read(countsEntry, expected);
  for (let index = 0; index < expected; index++) if (offsets[index]! + counts[index]! > bytes.length) damaged();

  let palette: Uint16Array | undefined;
  if (colour === 'palette') {
    const map = read(entries.get(320), 3 * (1 << bits));
    if (map.length !== 3 * (1 << bits)) damaged();
    palette = Uint16Array.from(map);
  }
  const page: TiffPage = {
    width,
    height,
    orientation: ((): TiffPage['orientation'] => {
      const value = one(274, 1);
      return value >= 1 && value <= 8 ? (value as TiffPage['orientation']) : 1;
    })(),
    colour,
    bits,
    samples,
    ...(alpha ? { alpha } : {}),
    whiteIsZero: photometric === 0,
    ycbcr: photometric === 6,
    planar: planarValue === 2,
    compression,
    predictor: predictorValue === 2,
    littleEndian: little,
    reversed: fill === 2,
    twoD: compression === 3 && (one(292, 0) & 1) === 1,
    ...(palette ? { palette } : {}),
    layout,
    offsets,
    counts,
    path: 'lossless',
    outputBytes: 0,
  };
  const profile = entries.get(34675);
  if (profile && profile.count <= tiffBounds.profileBytes) page.profile = bytes.subarray(profile.at, profile.at + profile.count);
  page.outputBytes = outputBytes(page);
  if (compression === 7) {
    const tables = entries.get(347);
    if (tables) {
      if (tables.count > tiffBounds.jpegTables || tables.count < 4) damaged();
      const raw = bytes.subarray(tables.at, tables.at + tables.count);
      // SOI … EOI: kept without its end marker, to go in front of each strip's data after that strip's SOI.
      if (raw[0] !== 0xff || raw[1] !== 0xd8 || raw[raw.length - 2] !== 0xff || raw[raw.length - 1] !== 0xd9) damaged();
      page.jpegTables = raw.subarray(0, raw.length - 2);
    }
    const pieces = piecesOf(page);
    const whole = pieces.length === 1 && pieces[0]!.width === width && pieces[0]!.rows === height;
    page.path = whole ? 'jpeg-whole' : 'jpeg-redraw';
    if (!whole) {
      if (width * height > tiffBounds.browserPixels) throw new Refused({ kind: 'too-large', reason: 'pixels', pixels: width * height });
      // More browser decodes than one job may make: refused by itself before any strip is looked at.
      if (pieces.length > decodeBudget) throw new Refused({ kind: 'too-large', reason: 'work' });
      for (const piece of pieces) if (piece.width * piece.rows * 4 > tiffBounds.heldBytes) unsupported();
    }
  } else {
    if (page.outputBytes > tiffBounds.pageBytes) throw new Refused({ kind: 'too-large', reason: 'page', width, height, limit: 'memory', bytes: page.outputBytes });
    // What must be held whole: a tile row, or one strip of each plane, at most 64 MiB.
    if (layout.kind === 'tiles') {
      if (layout.tileHeight * storedRowBytes(Math.ceil(width / layout.tileWidth) * layout.tileWidth, page.samples, bits) > tiffBounds.heldBytes) unsupported();
    } else if (page.planar) {
      if (layout.rowsPerStrip * storedRowBytes(width, page.samples, bits) > tiffBounds.heldBytes) unsupported();
    }
  }
  return page;
}

/**
 * Checks every strip or tile of a JPEG page: baseline (SOF0, SOF1) and 8-bit, or it is saved in a way this tool cannot
 * read; its frame the page's size (one whole JPG) or the piece's width and at most its rows, or it is damaged. Each
 * piece is joined with the tables into one buffer kept for the whole page.
 */
function checkJpegPieces(bytes: Uint8Array, page: TiffPage): void {
  const scratch = joinScratch(page);
  for (const piece of piecesOf(page)) {
    let joined: Uint8Array;
    try {
      joined = jpegPiece(bytes, page, piece, scratch);
    } catch {
      return damaged();
    }
    const walked = walkJpeg(joined);
    if (walked.kind !== 'ok') return walked.kind === 'damaged' ? damaged() : unsupported();
    if ((walked.frame.marker !== 0xc0 && walked.frame.marker !== 0xc1) || walked.frame.precision !== 8) unsupported();
    if (!frameFits(page, piece, walked.frame)) damaged();
  }
}

/**
 * Whether a JPEG's frame matches where it goes: one whole JPG the page's size, a strip or tile the piece's width and
 * at most its rows. Checked when the file is read, and again before any piece is given to the browser's decoder.
 */
export function frameFits(page: Pick<TiffPage, 'width' | 'height' | 'path'>, piece: Pick<Piece, 'width' | 'rows'>, frame: { width: number; height: number }): boolean {
  if (page.path === 'jpeg-whole') return frame.width === page.width && frame.height === page.height;
  return frame.width === piece.width && frame.height >= 1 && frame.height <= piece.rows;
}

/** What a page unpacks to at the depth the PDF stores it: 1-bit and palette rows as they are, 2- and 4-bit widened to 8, 16 to 8, alpha apart. */
function outputBytes(page: Pick<TiffPage, 'width' | 'height' | 'colour' | 'bits' | 'alpha'>): number {
  const { width, height } = page;
  let row: number;
  if (page.colour === 'palette' || (page.colour === 'grey' && page.bits === 1)) row = Math.ceil((width * page.bits) / 8);
  else if (page.colour === 'grey') row = width;
  else if (page.colour === 'rgb') row = width * 3;
  else row = width * 4;
  return row * height + (page.alpha ? width * height : 0);
}

/** How many colour components a page stores in the PDF (a palette's index counts as one). */
export function componentsOf(page: Pick<TiffPage, 'colour'>): number {
  return page.colour === 'rgb' ? 3 : page.colour === 'cmyk' ? 4 : 1;
}

/** The bits per component the PDF stores: 1-bit grey and palette indexes as they are, everything else 8. */
export function storedBits(page: Pick<TiffPage, 'colour' | 'bits'>): number {
  return page.colour === 'palette' || (page.colour === 'grey' && page.bits === 1) ? page.bits : 8;
}

// ---------------------------------------------------------------------------
// Unpacking.

/** Thrown when a page's data cannot be unpacked: found at job time. */
export class TiffDamaged extends Error {
  constructor() {
    super('The TIFF data is damaged.');
    this.name = 'TiffDamaged';
  }
}

/** Unpacks one strip or tile, streaming its bytes to `onData` as they come, never past `limit`. Short data is padded by the caller. */
function unpack(page: TiffPage, piece: Piece, data: Uint8Array, fflate: { Inflate: InflateClass }, onData: (chunk: Uint8Array) => void, scratch?: CcittScratch): void {
  const limit = piece.bytes;
  let given = 0;
  const give = (chunk: Uint8Array) => {
    if (given >= limit) return;
    const take = chunk.length > limit - given ? chunk.subarray(0, limit - given) : chunk;
    given += take.length;
    onData(take);
  };
  switch (page.compression) {
    case 1:
      give(data);
      return;
    case 32773:
      unpackPackBits(data, limit, give);
      return;
    case 5:
      unpackLzw(data, limit, give);
      return;
    case 8:
    case 32946: {
      // zlib data: its two-byte header, then raw deflate, pushed in small pieces so an inflater past its limit stops early.
      if (!isZlib(data)) throw new TiffDamaged();
      let made = 0;
      let over = false;
      // An error from what takes the rows (the band, the deflate after it, the output limit) is not damage: it is kept
      // and thrown as itself. Only fflate's own errors become damage (stage 2 round 2).
      let downstream: { error: unknown } | undefined;
      const inflater = new fflate.Inflate((chunk) => {
        made += chunk.length;
        if (made > limit + 1024) over = true;
        try {
          give(chunk);
        } catch (error) {
          downstream = { error };
          throw error;
        }
      });
      try {
        pushPieces(inflater, data.subarray(2), () => made, () => over);
      } catch {
        if (downstream) throw downstream.error;
        throw new TiffDamaged();
      }
      if (over) throw new TiffDamaged();
      return;
    }
    case 2:
    case 3:
    case 4: {
      const mode: CcittMode = { kind: page.compression === 2 ? 'mh' : page.compression === 3 ? 't4' : 't6', twoD: page.twoD, reversed: page.reversed };
      try {
        decodeCcitt(data, piece.width, piece.rows, mode, (row) => give(row), scratch);
      } catch (error) {
        if (error instanceof CcittDamaged) throw new TiffDamaged();
        throw error;
      }
      return;
    }
    default:
      throw new TiffDamaged();
  }
}

/** PackBits: a count byte then a literal run or one repeated byte; -128 is a no-op. Every step reads at least one byte. */
export function unpackPackBits(data: Uint8Array, limit: number, give: (chunk: Uint8Array) => void): void {
  const out = new Uint8Array(Math.min(limit, 65536));
  let filled = 0;
  let made = 0;
  const flush = () => {
    if (filled > 0) give(out.slice(0, filled));
    made += filled;
    filled = 0;
  };
  const put = (value: number) => {
    out[filled++] = value;
    if (filled === out.length) flush();
  };
  let at = 0;
  while (at < data.length && made + filled < limit) {
    const n = data[at++]!;
    if (n < 128) {
      for (let index = 0; index <= n && at < data.length && made + filled < limit; index++) put(data[at++]!);
    } else if (n > 128) {
      if (at >= data.length) break;
      const value = data[at++]!;
      for (let index = 0; index < 257 - n && made + filled < limit; index++) put(value);
    }
  }
  flush();
}

/**
 * TIFF LZW, highest bit first, with the code width growing one code early (TIFF 6). The table is held as prefix and
 * suffix pairs; each code is written by walking its prefixes into a fixed buffer. Every code read writes at least one
 * byte or is a clear code, which reads 9 bits. The old LZW of TIFF 5 (lowest bit first) is refused as damage.
 */
export function unpackLzw(data: Uint8Array, limit: number, give: (chunk: Uint8Array) => void): void {
  if (data.length >= 2 && data[0] === 0 && (data[1]! & 1) === 1) throw new TiffDamaged();
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const length = new Uint16Array(4096);
  const first = new Uint8Array(4096);
  for (let code = 0; code < 256; code++) {
    prefix[code] = -1;
    suffix[code] = code;
    length[code] = 1;
    first[code] = code;
  }
  const out = new Uint8Array(65536);
  let filled = 0;
  let made = 0;
  const flush = () => {
    if (filled > 0) give(out.slice(0, filled));
    made += filled;
    filled = 0;
  };
  const scratch = new Uint8Array(4096);
  const write = (code: number) => {
    const size = length[code]!;
    let at = size;
    for (let walk = code; walk >= 0; walk = prefix[walk]!) scratch[--at] = suffix[walk]!;
    for (let index = 0; index < size; index++) {
      out[filled++] = scratch[index]!;
      if (filled === out.length) flush();
    }
  };
  let width = 9;
  let next = 258;
  let previous = -1;
  let bitAt = 0;
  const totalBits = data.length * 8;
  while (made + filled < limit && bitAt + width <= totalBits) {
    let code = 0;
    for (let index = 0; index < width; index++) {
      const bit = (data[(bitAt + index) >> 3]! >> (7 - ((bitAt + index) & 7))) & 1;
      code = (code << 1) | bit;
    }
    bitAt += width;
    if (code === 256) {
      width = 9;
      next = 258;
      previous = -1;
      continue;
    }
    if (code === 257) break;
    if (previous < 0) {
      if (code > 255) throw new TiffDamaged();
      write(code);
      previous = code;
      continue;
    }
    if (code > next) throw new TiffDamaged();
    if (next < 4096) {
      prefix[next] = previous;
      suffix[next] = code === next ? first[previous]! : first[code]!;
      length[next] = length[previous]! + 1;
      first[next] = first[previous]!;
      next++;
    }
    write(code);
    previous = code;
    if (next + 1 >= 1 << width && width < 12) width++;
  }
  flush();
}

/** A band of a page's rows, in the depth the PDF stores: colour rows and, for a page with alpha, its alpha rows. */
export type Band = { y: number; rows: number; colour: Uint8Array; alpha?: Uint8Array };

/** The bytes one output row holds. */
export function outputRowBytes(page: Pick<TiffPage, 'width' | 'colour' | 'bits'>): number {
  return Math.ceil((page.width * componentsOf(page) * storedBits(page)) / 8);
}

/**
 * Unpacks a lossless page in bands of about `bandBytes`, handing each to `onBand` before the next is made. Strips are
 * streamed; a row of tiles, or one strip of each plane, is held whole (at most 64 MiB, checked by `readTiff`).
 * Damage inside the data throws `TiffDamaged`; data that ends early leaves the rest of its strip white.
 */
export function unpackPage(bytes: Uint8Array, page: TiffPage, fflate: { Inflate: InflateClass }, onBand: (band: Band) => void): void {
  if (page.path !== 'lossless') throw new TiffDamaged();
  const outRow = outputRowBytes(page);
  const rowsPerBand = Math.max(1, Math.floor(tiffBounds.bandBytes / Math.max(1, outRow + (page.alpha ? page.width : 0))));
  const perPlaneSamples = page.planar ? 1 : page.samples;
  const storedRow = storedRowBytes(page.width, page.samples, page.bits);
  const pieces = piecesOf(page);
  // CCITT's working arrays, once for the whole page (stage 2, security S3).
  const scratch = page.compression >= 2 && page.compression <= 4 ? ccittScratch(page.layout.kind === 'tiles' ? page.layout.tileWidth : page.width) : undefined;
  let bandY = 0;
  let band = newBand(0, Math.min(rowsPerBand, page.height));
  let bandRow = 0;
  function newBand(y: number, rows: number): Band {
    return { y, rows, colour: new Uint8Array(rows * outRow), ...(page.alpha ? { alpha: new Uint8Array(rows * page.width) } : {}) };
  }
  // Takes one whole stored row (all samples interleaved) and writes it into the band in output form.
  const takeRow = (stored: Uint8Array) => {
    convertRow(page, stored, band.colour.subarray(bandRow * outRow, (bandRow + 1) * outRow), band.alpha?.subarray(bandRow * page.width, (bandRow + 1) * page.width));
    bandRow++;
    if (bandRow === band.rows) {
      onBand(band);
      bandY += band.rows;
      bandRow = 0;
      if (bandY < page.height) band = newBand(bandY, Math.min(rowsPerBand, page.height - bandY));
    }
  };
  const unpredicted = (row: Uint8Array) => {
    if (page.predictor) undoPredictor(row, page.planar ? 1 : page.samples, page.bits, page.littleEndian);
    return row;
  };
  if (page.layout.kind === 'strips' && !page.planar) {
    // Streamed: rows are cut from the unpacked bytes as they come.
    const row = new Uint8Array(storedRow);
    let rowFill = 0;
    for (const piece of pieces) {
      let rowsDone = 0;
      const data = bytes.subarray(page.offsets[piece.index]!, page.offsets[piece.index]! + page.counts[piece.index]!);
      unpack(
        page,
        piece,
        data,
        fflate,
        (chunk) => {
          let at = 0;
          while (at < chunk.length) {
            const take = Math.min(chunk.length - at, storedRow - rowFill);
            row.set(chunk.subarray(at, at + take), rowFill);
            rowFill += take;
            at += take;
            if (rowFill === storedRow) {
              takeRow(unpredicted(row));
              rowFill = 0;
              rowsDone++;
            }
          }
        },
        scratch,
      );
      // A short strip: the rest of its rows white (zero for grey 1-bit is black, so the row is filled with what reads white).
      while (rowsDone < piece.rows) {
        row.fill(page.compression >= 2 && page.compression <= 4 ? 0 : whiteByte(page), rowFill);
        rowFill = 0;
        takeRow(row);
        rowsDone++;
      }
    }
    return;
  }
  // Held: a strip of each plane for the same rows, or a row of tiles, unpacked whole and then cut into rows.
  const groups = new Map<number, Piece[]>();
  for (const piece of pieces) {
    const key = piece.y;
    const group = groups.get(key) ?? [];
    group.push(piece);
    groups.set(key, group);
  }
  const ys = [...groups.keys()].sort((a, b) => a - b);
  for (const y of ys) {
    const group = groups.get(y)!;
    const rows = Math.min(group[0]!.rows, page.height - y);
    const held = new Map<Piece, Uint8Array>();
    for (const piece of group) {
      const buffer = new Uint8Array(piece.bytes);
      let filled = 0;
      const data = bytes.subarray(page.offsets[piece.index]!, page.offsets[piece.index]! + page.counts[piece.index]!);
      unpack(
        page,
        piece,
        data,
        fflate,
        (chunk) => {
          buffer.set(chunk, filled);
          filled += chunk.length;
        },
        scratch,
      );
      const pieceRow = storedRowBytes(piece.width, perPlaneSamples, page.bits);
      if (page.predictor) for (let r = 0; r < piece.rows; r++) undoPredictor(buffer.subarray(r * pieceRow, (r + 1) * pieceRow), perPlaneSamples, page.bits, page.littleEndian);
      held.set(piece, buffer);
    }
    const row = new Uint8Array(storedRow);
    const bytesPerSample = page.bits / 8;
    for (let r = 0; r < rows; r++) {
      for (const piece of group) {
        const buffer = held.get(piece)!;
        const pieceRow = storedRowBytes(piece.width, perPlaneSamples, page.bits);
        const source = buffer.subarray(r * pieceRow, (r + 1) * pieceRow);
        const columns = Math.min(piece.width, page.width - piece.x);
        if (!page.planar) {
          row.set(source.subarray(0, storedRowBytes(columns, page.samples, page.bits)), storedRowBytes(piece.x, page.samples, page.bits));
        } else {
          // Interleave this plane's samples into the row.
          for (let x = 0; x < columns; x++) {
            for (let byte = 0; byte < bytesPerSample; byte++) {
              row[((piece.x + x) * page.samples + piece.plane) * bytesPerSample + byte] = source[x * bytesPerSample + byte]!;
            }
          }
        }
      }
      takeRow(row);
    }
  }
}

/** The stored byte that reads as white, for padding short strips of uncompressed or LZW data. */
function whiteByte(page: TiffPage): number {
  if (page.colour === 'grey') return page.whiteIsZero ? 0 : 255;
  if (page.colour === 'cmyk') return 0;
  return 255;
}

/** Undoes TIFF's horizontal differencing (Predictor 2) on one row, 8 or 16 bits per sample. */
export function undoPredictor(row: Uint8Array, samples: number, bits: number, little: boolean): void {
  if (bits === 8) {
    for (let index = samples; index < row.length; index++) row[index] = (row[index]! + row[index - samples]!) & 0xff;
    return;
  }
  const count = row.length >> 1;
  const at = (index: number) => (little ? row[index * 2]! | (row[index * 2 + 1]! << 8) : (row[index * 2]! << 8) | row[index * 2 + 1]!);
  const set = (index: number, value: number) => {
    if (little) {
      row[index * 2] = value & 0xff;
      row[index * 2 + 1] = value >> 8;
    } else {
      row[index * 2] = value >> 8;
      row[index * 2 + 1] = value & 0xff;
    }
  };
  for (let index = samples; index < count; index++) set(index, (at(index) + at(index - samples)) & 0xffff);
}

/** Converts one stored row (all samples interleaved) into the PDF's depth, and its alpha apart. */
function convertRow(page: TiffPage, stored: Uint8Array, colour: Uint8Array, alpha: Uint8Array | undefined): void {
  const { width, bits, samples } = page;
  if (page.colour === 'palette' || (page.colour === 'grey' && bits === 1)) {
    colour.set(stored.subarray(0, colour.length));
    return;
  }
  const base = componentsOf(page);
  const sample = (index: number): number => {
    if (bits === 8) return stored[index]!;
    if (bits === 16) return page.littleEndian ? stored[index * 2 + 1]! : stored[index * 2]!;
    // 2 or 4 bits, widened to 8.
    const per = 8 / bits;
    const byte = stored[Math.floor(index / per)]!;
    const shift = 8 - bits * ((index % per) + 1);
    const value = (byte >> shift) & ((1 << bits) - 1);
    return Math.round((value * 255) / ((1 << bits) - 1));
  };
  for (let x = 0; x < width; x++) {
    const a = page.alpha ? sample(x * samples + base) : 255;
    for (let c = 0; c < base; c++) {
      let value = sample(x * samples + c);
      // Associated alpha is divided out, so the soft mask applies it once.
      if (page.alpha === 'associated') value = a === 0 ? 0 : Math.min(255, Math.round((value * 255) / a));
      colour[x * base + c] = value;
    }
    if (alpha) alpha[x] = a;
  }
}

/**
 * Checks, at read time, that every Deflate strip or tile of a page inflates to no more than its stated size plus
 * 1 KB, counting the output without keeping it. Gives false for damage. Charged to the budget by `pageCost`.
 */
export function deflateFits(bytes: Uint8Array, page: TiffPage, fflate: { Inflate: InflateClass }): boolean {
  if (page.compression !== 8 && page.compression !== 32946) return true;
  for (const piece of piecesOf(page)) {
    const data = bytes.subarray(page.offsets[piece.index]!, page.offsets[piece.index]! + page.counts[piece.index]!);
    if (!isZlib(data)) return false;
    let made = 0;
    let over = false;
    const inflater = new fflate.Inflate((chunk) => {
      made += chunk.length;
      if (made > piece.bytes + 1024) over = true;
    });
    try {
      pushPieces(inflater, data.subarray(2), () => made, () => over);
    } catch {
      return false;
    }
    if (over) return false;
  }
  return true;
}

/**
 * One JPEG strip or tile as a whole JPG: the tables (without their end marker), then the strip's own data after its
 * start marker. Gives the strip as it is when there are no tables.
 */
export function jpegPiece(bytes: Uint8Array, page: TiffPage, piece: Piece, scratch?: { buffer: Uint8Array }): Uint8Array {
  const offset = page.offsets[piece.index] ?? 0;
  const data = bytes.subarray(offset, offset + (page.counts[piece.index] ?? 0));
  if (!page.jpegTables) return data;
  if (data.length < 2 || data[0] !== 0xff || data[1] !== 0xd8) throw new TiffDamaged();
  const length = page.jpegTables.length + data.length - 2;
  // Into the page's one buffer when given (read-time checks, which only walk it), otherwise a copy of its own.
  const joined = scratch && scratch.buffer.length >= length ? scratch.buffer.subarray(0, length) : new Uint8Array(length);
  joined.set(page.jpegTables, 0);
  joined.set(data.subarray(2), page.jpegTables.length);
  return joined;
}

/** One buffer for a page's read-time checks, as long as its largest piece joined with the tables. */
function joinScratch(page: TiffPage): { buffer: Uint8Array } | undefined {
  if (!page.jpegTables) return undefined;
  let largest = 0;
  for (const count of page.counts) largest = Math.max(largest, count);
  return { buffer: new Uint8Array(page.jpegTables.length + largest) };
}
