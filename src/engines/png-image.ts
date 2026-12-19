// The one shared step that puts a PNG into a PDF (bound-png-embedding), with the job's picture work budget and the
// header description every PNG budget reads. No engine calls pdf-lib's `embedPng`; only this file uses `PngEmbedder`.
//
// Two paths (design decision 1):
// - Passed through: a PNG that is not interlaced, has colour type 0, 2 or 3, a depth of 8 or less and no tRNS keeps its
//   own IDAT data, byte for byte, as /FlateDecode with PNG predictors, once the browser's strict decompressor has read
//   it to exactly the size its header gives, every row's filter byte is 0 to 4, its Adler-32 matches and the site's own
//   count found its stream ending exactly at the data's end (decision 2). Nothing is decoded or packed. Any doubt sends
//   it to the decode path.
// - Decoded: pdf-lib's own decoder, as before, so every pixel is as before; packed by pdf-lib's own level-6 packing while
//   the job's pdf-lib packing budget (16 MiB a job, whole pictures only) holds the picture, else by our `ZlibWriter` at
//   level 1 into the same dictionaries pdf-lib writes (decision 3).
//
// Imported only by picture.ts, which re-exports it, so the bundler builds it into picture-*.js, which every caller
// already fetches: a second importer would split it into a file of its own, a new request on three tools (decision 6).
// It imports only types from picture.ts (its `walkPng` result comes from picture.ts's wrapper) and pdf-lib as types only:
// every pdf-lib value arrives as `lib`. Nothing here is imported from pack.ts.

import type * as PdfLib from '@cantoo/pdf-lib';
import type { PngWalkOk } from './picture';
import type { EngineTools, InflateStart } from './types';
import { Adler32, isZlib, zlibDeflate, type Fflate } from './zlib';

type Lib = typeof PdfLib;

/** The most a job's decoded pictures may be packed by pdf-lib's own level-6 packing: whole pictures only (decision 3). */
export const pdfLibPacking = 16 * 1024 * 1024;
/** The fixed part of a job's picture work limit, in units (decision 4). */
export const workBase = 640 * 1024 * 1024;
/** Units a charged byte earns up to `steepCap` charged bytes, and past it. */
export const steepGrowth = 48;
export const steepCap = 8 * 1024 * 1024;
export const flatGrowth = 4;
/** Units every PNG is charged a packed (IDAT) byte, for the passes over its packed data. */
export const packedWeight = 3;
/** The largest colour profile kept, joined or inflated: written once here, and picture.ts gives it as `maxProfileBytes` (Build decision 19). */
export const profileMost = 4 * 1024 * 1024;

/**
 * The most a PNG may unpack to for its data to be checked at reading: 64 MiB, and at most 256 times its packed data
 * (design decisions 4 and 8). Reading has no budget shared across a pick, so each read is kept small; a larger PNG's
 * data is checked when the job starts, where its work is charged. Written once here for Image to PDF and WebP and TIFF
 * to PDF (Build decision 19).
 */
export const readingCheckBytes = 64 * 1024 * 1024;
export const readingCheckRatio = 256;

/** Whether a PNG of this header has its data checked at reading. */
export const checkedAtReading = (header: { size: number; charged: number }): boolean => header.size <= readingCheckBytes && header.size <= readingCheckRatio * header.charged;
/** Deflate's largest ratio of unpacked to packed bytes. */
const deflateRatio = 1032;

/**
 * What a PNG's header says, from `walkPng`'s result alone: the path it takes (decision 2), the size its image data
 * inflates to, its pixels, the channels pdf-lib may pack (3, or 4 when it can hold alpha), whether it is interlaced, its
 * charged bytes (the IDAT chunks' bytes) and its colour profile's most inflated size. Each budget weighs it its own way.
 */
export type PngHeader = {
  path: 'candidate' | 'decoded';
  size: number;
  pixels: number;
  channels: 3 | 4;
  interlaced: boolean;
  charged: number;
  profile: number;
};

/** A PNG's header description, from `walkPng`'s result alone (its `size` is picture.ts's `pngDataSize`). */
export function pngHeader(walk: PngWalkOk): PngHeader {
  let charged = 0;
  let trns = false;
  let profile = 0;
  for (const chunk of walk.chunks) {
    if (chunk.type === 'IDAT') charged += chunk.length;
    else if (chunk.type === 'tRNS') trns = true;
    // Only the first iCCP, and only on a colour PNG, is ever inflated (picture.ts's `pngProfile`).
    else if (chunk.type === 'iCCP' && profile === 0 && [2, 3, 6].includes(walk.colourType) && chunk.length <= profileMost) profile = Math.min(profileMost, deflateRatio * chunk.length);
  }
  const plain = !walk.interlaced && [0, 2, 3].includes(walk.colourType) && walk.depth <= 8 && !trns;
  const channels = walk.colourType === 4 || walk.colourType === 6 || trns ? 4 : 3;
  return { path: plain ? 'candidate' : 'decoded', size: walk.size, pixels: walk.width * walk.height, channels, interlaced: walk.interlaced, charged, profile };
}

/** A PNG's units on `path` (decision 4): 3 a charged byte, a quarter of its unpacked size, its decoding and packing when decoded, and its profile. */
export function pngUnits(header: PngHeader, path: PngHeader['path'] = header.path): number {
  const decoded = path === 'decoded' ? header.channels * header.pixels : 0;
  return packedWeight * header.charged + Math.ceil(header.size / 4) + decoded + header.profile;
}

/** The units of a JPG: its colour profile's bytes, which are packed at level 1; its data is copied, never decoded. */
export const jpegUnits = (profileBytes: number) => profileBytes;

/** A job's limit from its charged bytes (the IDAT bytes of the PNGs it counts): JPG data and dropped chunks earn nothing. */
export function workLimit(charged: number): number {
  return workBase + steepGrowth * Math.min(charged, steepCap) + flatGrowth * charged;
}

/** Thrown when a job's picture work passes its limit. Known by name by the worker (`over-budget`); its message holds nothing from a file. */
export class OverBudget extends Error {
  constructor() {
    super('These files would pass the picture work budget.');
    this.name = 'OverBudget';
  }
}

/**
 * Thrown when damage inside a file's data is found only while converting: `file` is its place in the job, from 1, so
 * the page can name it. Known by name by the worker (`file-damaged`); its message holds nothing from the file.
 */
export class FileDamaged extends Error {
  constructor(readonly file: number) {
    super('A file is damaged.');
    this.name = 'FileDamaged';
  }
}

/** One job's picture budgets: the work counted from headers before anything is inflated, and pdf-lib's packing. */
export class PngJob {
  readonly limit: number;
  private used = 0;
  private packing = pdfLibPacking;
  /** The files this job has counted (`count`): only these may reach the step (Build decision 19). */
  private readonly files = new WeakSet<Uint8Array>();
  constructor(charged: number) {
    this.limit = workLimit(charged);
  }
  /** Adds `units`; past the limit, throws `OverBudget`. */
  charge(units: number): void {
    this.used += units;
    if (this.used > this.limit) throw new OverBudget();
  }
  /** Charges a file's units from its header and records it as counted; past the limit, throws `OverBudget`. */
  count(file: Uint8Array, units: number): void {
    this.files.add(file);
    this.charge(units);
  }
  /** Whether `file` was counted by this job. */
  counted(file: Uint8Array): boolean {
    return this.files.has(file);
  }
  /** Whether pdf-lib may pack `bytes` of one picture's colour and alpha, taking them from its budget if so. */
  takePacking(bytes: number): boolean {
    if (bytes > this.packing) return false;
    this.packing -= bytes;
    return true;
  }
}

/** What `pngDataRead` found: the data does not fit, or it fits and this many bytes follow its deflate stream. */
export type DataRead = { fits: false } | { fits: true; trailing: number };

/** What the step put in: the image's reference, its size, its colours and whether its colour space is `/Indexed`. */
export type PngImage = { ref: PdfLib.PDFRef; width: number; height: number; colours: 1 | 3; indexed: boolean };

export type PngImageOptions = {
  lib: Lib;
  fflate: Fflate;
  /** The browser's decompressor (`inflateFrom`), or none: then every PNG is decoded. */
  start: InflateStart | undefined;
  job: PngJob;
  /** The caller's `pngDataRead` of this file; it must fit. */
  read: DataRead;
  /** A reference already made for the image, as pdf-lib's `embedPng` makes one; else one is registered. */
  ref?: PdfLib.PDFRef;
};

/**
 * Puts one PNG into `context`, through the path its header and checks allow. `walk` is picture.ts's `walkPng` result,
 * `forPdf` gives the PNG rebuilt from its picture chunks (picture.ts's `pngForPdf`). The caller has counted the file
 * (`PngJob.count`) at its units on its header's path; a candidate that fails a check is charged the difference here, which can throw
 * `OverBudget`.
 */
export async function pngImageFrom(context: PdfLib.PDFContext, file: Uint8Array, walk: PngWalkOk, header: PngHeader, forPdf: () => Uint8Array | undefined, options: PngImageOptions): Promise<PngImage> {
  const { lib, fflate, job, read } = options;
  // Every PNG is counted before anything is inflated (startPngJob, or the caller's own count): one that was not would
  // reach pdf-lib uncharged (Build decision 19).
  if (!job.counted(file)) throw new Error('A picture reached the picture step without being counted.');
  if (!read.fits) throw new Error('A picture cannot be read.');
  if (header.path === 'candidate') {
    const passed = await passedThrough(context, file, walk, header, options);
    if (passed) return passed;
    job.charge(pngUnits(header, 'decoded') - pngUnits(header, 'candidate'));
  }
  const png = forPdf();
  if (!png) throw new Error('A picture cannot be read.');
  const embedder = await lib.PngEmbedder.for(png);
  if (embedder.width !== walk.width || embedder.height !== walk.height) throw new Error('A PNG is not the size its header says.');
  // pdf-lib's private field (design decision 1, pinned by a test on every picture fixture): the RGB and the alpha it packs.
  const image = (embedder as unknown as { image: { rgbChannel: Uint8Array; alphaChannel?: Uint8Array } }).image;
  const bytes = image.rgbChannel.length + (image.alphaChannel?.length ?? 0);
  let ref: PdfLib.PDFRef;
  if (job.takePacking(bytes)) {
    // pdf-lib packs within its budget: the one embedIntoContext call (the packing guard looks for this comment).
    ref = await embedder.embedIntoContext(context, options.ref);
  } else {
    const { width, height } = walk;
    const mask = image.alphaChannel
      ? context.register(
          lib.PDFRawStream.of(
            context.obj({ Type: 'XObject', Subtype: 'Image', Height: height, Width: width, BitsPerComponent: 8, ColorSpace: 'DeviceGray', Decode: [0, 1], Filter: 'FlateDecode' }),
            zlibDeflate(image.alphaChannel, fflate),
          ),
        )
      : undefined;
    const stream = lib.PDFRawStream.of(
      context.obj({ Type: 'XObject', Subtype: 'Image', BitsPerComponent: 8, Width: width, Height: height, ColorSpace: 'DeviceRGB', SMask: mask, Filter: 'FlateDecode' }),
      zlibDeflate(image.rgbChannel, fflate),
    );
    if (options.ref) {
      context.assign(options.ref, stream);
      ref = options.ref;
    } else ref = context.register(stream);
  }
  return { ref, width: walk.width, height: walk.height, colours: 3, indexed: false };
}

/** The IDAT chunks' data joined: the PNG's zlib stream as stored. */
function joinedData(file: Uint8Array, walk: PngWalkOk, charged: number): Uint8Array {
  const out = new Uint8Array(charged);
  let at = 0;
  for (const chunk of walk.chunks) {
    if (chunk.type !== 'IDAT') continue;
    out.set(file.subarray(chunk.data, chunk.data + chunk.length), at);
    at += chunk.length;
  }
  return out;
}

/** The passed-through path, or undefined when any check fails (decision 2). Keeps no decoded output. */
async function passedThrough(context: PdfLib.PDFContext, file: Uint8Array, walk: PngWalkOk, header: PngHeader, options: PngImageOptions): Promise<PngImage | undefined> {
  const { lib, start, read } = options;
  // The stream ends exactly where the data ends, counted by our own pass (pngDataRead), with only the Adler-32 after it.
  if (!start || !read.fits || read.trailing !== 4) return undefined;
  const { width, height, colourType, depth } = walk;
  let palette: Uint8Array | undefined;
  if (colourType === 3) {
    const plte = walk.chunks.find((chunk) => chunk.type === 'PLTE');
    const entries = (plte?.length ?? 0) / 3;
    if (!plte || !Number.isInteger(entries) || entries < 1 || entries > 2 ** depth) return undefined;
    // Padded with black to 2^depth entries, so an index past the PNG's palette draws black, as pdf-lib draws it.
    palette = new Uint8Array(3 * 2 ** depth);
    palette.set(file.subarray(plte.data, plte.data + plte.length));
  }
  const data = joinedData(file, walk, header.charged);
  if (data.length < 6 || !isZlib(data)) return undefined;
  const colours = colourType === 2 ? 3 : 1;
  const row = Math.ceil((width * colours * depth) / 8) + 1;
  const size = header.size;
  const adler = new Adler32();
  let count = 0;
  let filtersOk = true;
  let ended: boolean;
  try {
    ended = await unpack(start, data, (chunk) => {
      if (count + chunk.length > size) {
        count += chunk.length;
        return false;
      }
      // Each row's filter byte, at its offset in the output.
      const first = Math.ceil(count / row) * row;
      for (let at = first; at < count + chunk.length; at += row) {
        if (chunk[at - count]! > 4) {
          filtersOk = false;
          return false;
        }
      }
      adler.update(chunk);
      count += chunk.length;
      return true;
    });
  } catch {
    return undefined;
  }
  const stored = (((data[data.length - 4]! << 24) >>> 0) | (data[data.length - 3]! << 16) | (data[data.length - 2]! << 8) | data[data.length - 1]!) >>> 0;
  if (!ended || !filtersOk || count !== size || adler.value() !== stored) return undefined;
  // The lookup as its own stream, packed at level 1 with no grant (Build decision 18): at most 768 bytes before packing.
  const lookup = palette ? context.register(lib.PDFRawStream.of(context.obj({ Filter: 'FlateDecode' }), zlibDeflate(palette, options.fflate))) : undefined;
  const colourSpace = lookup
    ? context.obj([lib.PDFName.of('Indexed'), lib.PDFName.of('DeviceRGB'), 2 ** depth - 1, lookup])
    : context.obj(colours === 3 ? 'DeviceRGB' : 'DeviceGray');
  const stream = lib.PDFRawStream.of(
    context.obj({
      Type: 'XObject',
      Subtype: 'Image',
      Width: width,
      Height: height,
      ColorSpace: colourSpace,
      BitsPerComponent: depth,
      Filter: 'FlateDecode',
      DecodeParms: { Predictor: 15, Colors: colours, BitsPerComponent: depth, Columns: width },
    }),
    data,
  );
  let ref: PdfLib.PDFRef;
  if (options.ref) {
    context.assign(options.ref, stream);
    ref = options.ref;
  } else ref = context.register(stream);
  // A palette's colours are its RGB base's: a profile goes on that base (picture-pages.ts).
  return { ref, width, height, colours: palette ? 3 : (colours as 1 | 3), indexed: palette !== undefined };
}

// ---------------------------------------------------------------------------
// Private copies (design decision 2, "The private copies"): `unpack` from listing-estimate.ts and `inflateFrom` from
// inspect.ts, bodies unchanged, so the picture pages fetch neither inspect-*.js nor the estimate. A unit test compares
// each body, comments left out, with its original.

/** Packed bytes written to the decompressor at a time. */
const piece = 4096;

/**
 * Unpacks `data` with the decompressor `start` gives, a piece at a time, while its output is handed to `take`; gives true
 * when the data ended cleanly, false when `take` said to stop; a failure of the decompressor is thrown, after both ends
 * are let go. A copy of listing-estimate.ts's `unpack`.
 */
export async function unpack(start: InflateStart, data: Uint8Array | Iterable<Uint8Array>, take: (chunk: Uint8Array) => boolean, accepted?: (bytes: number) => void): Promise<boolean> {
  const { readable, writable } = start();
  const writer = writable.getWriter();
  const reader = readable.getReader();
  const ignore = () => {};
  writer.closed.catch(ignore);
  reader.closed.catch(ignore);
  let stopped = false;
  let failure: { error: unknown } | undefined;
  const ends: Promise<unknown>[] = [];
  const stop = () => {
    if (stopped) return;
    stopped = true;
    ends.push(reader.cancel().catch(ignore), writer.abort().catch(ignore));
  };
  const pieces: Iterable<Uint8Array> = data instanceof Uint8Array ? [data] : data;
  const writing = (async () => {
    for (const given of pieces) {
      for (let at = 0; at < given.length; at += piece) {
        await writer.ready;
        if (stopped) return;
        const part = given.subarray(at, Math.min(at + piece, given.length));
        const written = writer.write(part);
        if (accepted) written.then(() => accepted(part.length), ignore);
        else written.catch(ignore);
      }
    }
    await writer.ready;
    if (!stopped) await writer.close();
  })().catch((error: unknown) => {
    if (stopped) return;
    failure ??= { error };
    stop();
  });
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        ended = true;
        break;
      }
      if (!take(value)) break;
    }
  } catch (error) {
    failure ??= { error };
  }
  if (!ended || failure) stop();
  await writing;
  await Promise.all(ends);
  if (failure) throw failure.error;
  return ended;
}

/** The browser's decompressor from the tools, or none. A copy of inspect.ts's `inflateFrom`: the one place the picture engines get it. */
export async function inflateFrom(tools: EngineTools): Promise<InflateStart | undefined> {
  const make = tools.inflateStream;
  if (!make) return undefined;
  const given = (await make()) as { start?: unknown } | undefined;
  return typeof given?.start === 'function' ? (given.start as InflateStart) : undefined;
}
