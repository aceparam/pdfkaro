// WebP and TIFF to PDF: one page per picture and per TIFF page, in the order given. Served at /webp-to-pdf and
// /tiff-to-pdf (the catalogue's "HEIC, WebP, TIFF to PDF"; HEIC is left out by the owner's decision of 29 Nov 2026).
// JPG and PNG go in as Image to PDF puts them, through picture-pages.ts.
//
// TIFF is read and unpacked by our own code (tiff.ts, ccitt.ts), never scaled, and stored without loss band by band.
// WebP, and JPEG-in-TIFF that must be redrawn, are decoded by the browser in the worker, drawn on a canvas of at most
// 16,777,216 pixels and saved once as JPG at quality 92, or without loss when lossless. A page that is one whole JPG
// goes in as it is. pdf-lib is imported for its types only; every value comes from `tools`.
//
// Limits on decoded pixels and work (the owner's decisions of 30 Nov 2026) are checked from headers before anything
// is decoded; the total for a job is checked again here before the first picture is decoded.

import type * as PdfLib from '@cantoo/pdf-lib';
import { decodeBudget, fitsBudget, packWeight, workBudget } from '../../widget/budget';
import { FileDamaged, inflateFrom, isHuge, jpegForPdf, jpegUnits, orientedMatrix, OverBudget, pngDataFits, pngDataRead, pngHeader, PngJob, pngUnits, profileColourOnly, profileFits, readPicture, walkJpeg, type DataRead, type Decoded, type PngHeader } from '../picture';
import { addPicturePage, place } from '../picture-pages';
import type { CanvasMaker, JpegCanvasMaker } from '../thumbnail';
import { componentsOf, deflateFits, frameFits, jpegPiece, piecesOf, readTiff, storedBits, tiffBounds, TiffDamaged, unpackPage, type TiffPage } from '../tiff';
import type { DeclaredOutcome, Engine, EngineModule, EngineTools, FileCost, InspectOutcome, Inspector } from '../types';
import { probeWebp, readWebp, type WebpPicture } from '../webp';
import { ZlibWriter, zlibDeflate, type Fflate } from '../zlib';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['fflate'], job: ['fflate', 'pdflib'] };

/** This tool's thumbnails are pictures: WebP and TIFF drawn by `drawThumbnail`, JPG and PNG by the shared drawer. */
export const thumbnails = 'picture';

/** The reading outcomes beyond the shared ones this engine gives, each worded in the registry. */
export const outcomes: readonly DeclaredOutcome[] = ['too-large', 'unsupported-browser', 'shared-budget'];

/** The most pixels a picture drawn on a canvas keeps: Safari's canvas limit (owner question 2b). */
export const canvasPixels = 16_777_216;
/** The JPG quality pictures drawn on a canvas are saved at (owner question 1). */
export const jpegQuality = 0.92;
/** Above this many pixels a picture gets the large-picture notice and no thumbnail. */
export const noticePixels = 50_000_000;

type Kind = 'jpeg' | 'png' | 'webp' | 'tiff';

/** The kind of a picture, from its first bytes. */
function kindOf(bytes: Uint8Array): Kind | undefined {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49) || (bytes[0] === 0x4d && bytes[1] === 0x4d))) return 'tiff';
  return undefined;
}

async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/** The browser's image decoder, with the options this tool asks for. */
type Decoder = { decode(bytes: Uint8Array, width: number, height: number, options?: { colours?: 'none'; orientation?: 'none' }): Promise<Decoded> };
type Drawing2d = {
  drawImage(image: unknown, x: number, y: number, width: number, height: number): void;
  fillStyle: unknown;
  fillRect(x: number, y: number, width: number, height: number): void;
  imageSmoothingQuality?: string;
  createImageData?(width: number, height: number): { data: Uint8ClampedArray };
  putImageData?(data: unknown, x: number, y: number): void;
};

/**
 * A WebP's own cost against the shared budget: one browser decode, charged at 4 bytes a pixel, at least 64 KiB; and what
 * our deflate packs for it, at `packWeight` a byte (bound-fflate-packing): exactly what `addWebp` deflates, at the size it
 * draws on the canvas (`canvasSize`): a lossless picture's colour (3 bytes a pixel, never a lossy one's, saved as JPG),
 * a see-through picture's alpha as a soft mask (1 byte a pixel, lossy or lossless), and its colour profile.
 */
export function webpCost(picture: Pick<WebpPicture, 'width' | 'height' | 'profile' | 'lossless' | 'alpha'>): FileCost {
  const pixels = picture.width * picture.height;
  const drawn = canvasSize(picture.width, picture.height);
  const deflated = drawn.width * drawn.height;
  const packed = (picture.lossless ? 3 * deflated : 0) + (picture.alpha ? deflated : 0) + (picture.profile?.length ?? 0);
  return { work: Math.max(pixels * 4, tiffBounds.decodeCharge) + packWeight * packed, decodes: 1 };
}

/**
 * Whether this browser decodes WebP in a worker, from a known-good 1-pixel WebP held here, decoded before each WebP is
 * read (a 1-pixel decode, and no request). A browser that cannot gets the tool's own words, not "damaged".
 */
async function browserDecodesWebp(tools: EngineTools): Promise<boolean> {
  try {
    const decoder = await need<Decoder>(tools, 'decodePicture');
    const decoded = await decoder.decode(probeWebp, 1, 1, { orientation: 'none' });
    decoded.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * A PNG's own cost against the shared budget, from its header alone (bound-png-embedding, design decision 8): its
 * unpacked data; when it is decoded, 4 bytes a pixel and `packWeight` times the colour and alpha pdf-lib may pack; and
 * `packWeight` times its colour profile's most inflated size. No browser decode.
 */
export function pngCost(header: PngHeader): FileCost {
  const decoded = header.path === 'decoded' ? 4 * header.pixels + packWeight * header.channels * header.pixels : 0;
  return { work: header.size + decoded + packWeight * header.profile, decodes: 0 };
}

/** A JPG's own cost: its colour profile's packing, at `packWeight`; its data is copied, never decoded. */
export function jpegCost(file: Uint8Array): FileCost {
  return { work: packWeight * (jpegForPdf(file)?.profile?.length ?? 0), decodes: 0 };
}

/** The most a PNG may unpack to for its data to be checked at reading: 64 MiB, and at most 256 times its packed data (design decisions 4 and 8). */
const readingCheckBytes = 64 * 1024 * 1024;
const readingCheckRatio = 256;

export const inspect: Inspector = async (file, _password, tools) => {
  const kind = kindOf(file);
  if (kind === 'jpeg' || kind === 'png') {
    const read = readPicture(file);
    if (read.kind !== 'ok') return read;
    let cost: FileCost;
    if (read.picture.type === 'png') {
      const header = pngHeader(file);
      if (!header) return { kind: 'damaged' };
      cost = pngCost(header);
      // Charged before anything is inflated: a file past the budget by itself is refused.
      if (!fitsBudget(cost)) return { kind: 'too-large', reason: 'work' };
      if (header.size <= readingCheckBytes && header.size <= readingCheckRatio * header.charged && !pngDataFits(file, await need<Fflate>(tools, 'fflate'))) return { kind: 'damaged' };
    } else {
      cost = jpegCost(file);
      if (!fitsBudget(cost)) return { kind: 'too-large', reason: 'work' };
    }
    return { kind: 'ready', pages: 1, ...(isHuge(read.picture) ? { pixels: read.picture.width * read.picture.height } : {}), cost };
  }
  if (kind === 'webp') {
    const read = readWebp(file);
    if (read.kind !== 'ok') return read;
    const { width, height } = read.picture;
    const pixels = width * height;
    if (pixels > tiffBounds.browserPixels) return { kind: 'too-large', reason: 'pixels', pixels };
    if (!(await browserDecodesWebp(tools))) return { kind: 'unsupported', reason: 'browser' };
    const cost = webpCost(read.picture);
    return { kind: 'ready', pages: 1, ...(pixels > noticePixels ? { pixels } : {}), cost };
  }
  if (kind === 'tiff') {
    const read = readTiff(file);
    if (read.kind !== 'ok') return read as InspectOutcome;
    if (!fitsBudget(read.cost)) return { kind: 'too-large', reason: 'work' };
    const fflate = await need<Fflate>(tools, 'fflate');
    for (const page of read.pages) if (!deflateFits(file, page, fflate)) return { kind: 'damaged' };
    return { kind: 'ready', pages: read.pages.length, ...(read.largestPixels > noticePixels ? { pixels: read.largestPixels } : {}), cost: read.cost };
  }
  return { kind: 'damaged' };
};

/** The cost a file adds to a job, from its headers alone: a JPG's and a PNG's too (bound-png-embedding, design decision 8). */
function costOf(file: Uint8Array): FileCost | undefined {
  const kind = kindOf(file);
  if (kind === 'png') {
    const header = pngHeader(file);
    return header ? pngCost(header) : undefined;
  }
  if (kind === 'jpeg') return readPicture(file).kind === 'ok' ? jpegCost(file) : undefined;
  return webpTiffCost(file);
}

/** The cost of a WebP or a TIFF, or none for any other file. */
function webpTiffCost(file: Uint8Array): FileCost | undefined {
  const kind = kindOf(file);
  if (kind === 'webp') {
    const read = readWebp(file);
    return read.kind === 'ok' ? webpCost(read.picture) : undefined;
  }
  if (kind === 'tiff') {
    const read = readTiff(file);
    return read.kind === 'ok' ? read.cost : undefined;
  }
  return undefined;
}

/** Damage found in a file's data: our readers' own errors, and a picture the browser could not decode. */
const isDamage = (error: unknown) => error instanceof TiffDamaged || (error instanceof Error && (error.name === 'CcittDamaged' || error.message === 'A picture cannot be read.'));

/** The size a canvas picture is drawn at: its own, or scaled down to fit `canvasPixels`, keeping its shape. */
export function canvasSize(width: number, height: number): { width: number; height: number } {
  if (width * height <= canvasPixels) return { width, height };
  const scale = Math.sqrt(canvasPixels / (width * height));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** What one picture adds to the document: an image XObject drawn into a placed box. */
type Writer = {
  pdflib: typeof PdfLib;
  doc: PdfLib.PDFDocument;
  fflate: Fflate;
  /** Counts bytes written against the output limit. */
  spend(bytes: number): void;
  /** What deflating may still make. */
  room(): number;
};

/**
 * Thrown when the new file would pass its size limit. Named as the shared `OutputLimit` (qpdf.ts), which the worker
 * knows by name; not imported, as a shared file holding it would be a new built file every qpdf tool fetches.
 */
export class OutputLimit extends Error {
  constructor() {
    super('The new file would pass its size limit.');
    this.name = 'OutputLimit';
  }
}

/**
 * Deflates rows pushed band by band into one zlib stream, as /FlateDecode reads, at level 1 (design decision 16;
 * bound-fflate-packing, design decision 2: no grant, so never level 6).
 * Nothing holds a whole page of rows: each band is deflated and let go, and the compressed pieces are kept as they
 * come, never joined into one buffer (they are written one after another by `piecesStream`). What it makes is counted
 * against `limit` as it comes; passing it throws the shared `OutputLimit`.
 */
export function deflateBands(fflate: Fflate, limit: number): { push(band: Uint8Array): void; finish(): { pieces: Uint8Array[]; size: number } } {
  const pieces: Uint8Array[] = [];
  let size = 0;
  // The shared writer adds the header and the Adler-32 and checks the start (fix-zlib-writer); every piece is counted.
  const writer = new ZlibWriter(fflate, undefined, (piece) => {
    size += piece.length;
    if (size > limit) throw new OutputLimit();
    pieces.push(piece);
  });
  return {
    push(band) {
      writer.push(band);
    },
    finish() {
      writer.finish();
      return { pieces, size };
    },
  };
}

/**
 * Registers a stream whose data is given in pieces, written one after another when the file is saved, so a large
 * page's compressed data is never joined into one more buffer (design decision 11).
 */
function piecesStream(writer: Writer, data: { pieces: Uint8Array[]; size: number }, dict: Record<string, unknown>): PdfLib.PDFRef {
  writer.spend(data.size);
  const { PDFStream } = writer.pdflib;
  const ascii = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));
  const opening = ascii('\nstream\n');
  const closing = ascii('\nendstream');
  class PiecesStream extends PDFStream {
    override getContentsSize(): number {
      return data.size;
    }
    override getContents(): Uint8Array {
      const joined = new Uint8Array(data.size);
      let at = 0;
      for (const piece of data.pieces) {
        joined.set(piece, at);
        at += piece.length;
      }
      return joined;
    }
    override getContentsString(): string {
      return Array.from(this.getContents(), (byte) => String.fromCharCode(byte)).join('');
    }
    override copyBytesInto(buffer: Uint8Array, offset: number): number {
      this.updateDict();
      const start = offset;
      offset += this.dict.copyBytesInto(buffer, offset);
      buffer.set(opening, offset);
      offset += opening.length;
      for (const piece of data.pieces) {
        buffer.set(piece, offset);
        offset += piece.length;
      }
      buffer.set(closing, offset);
      offset += closing.length;
      return offset - start;
    }
  }
  const stream = new PiecesStream(writer.doc.context.obj(dict as never) as unknown as PdfLib.PDFDict);
  return writer.doc.context.register(stream);
}

/** Registers a stream already deflated (or JPG data) with its dictionary, never deflating anything a second time. */
function stream(writer: Writer, data: Uint8Array, dict: Record<string, unknown>): PdfLib.PDFRef {
  writer.spend(data.length);
  return writer.doc.context.register(writer.doc.context.stream(data, dict as never));
}

/** A colour profile's colour data as an `/ICCBased` space, when it fits the stored components; otherwise the plain device space. */
function colourSpace(writer: Writer, components: number, profile: Uint8Array | undefined): unknown {
  const { PDFName } = writer.pdflib;
  const device = components === 1 ? 'DeviceGray' : components === 3 ? 'DeviceRGB' : 'DeviceCMYK';
  if (profile && profileFits(profile, components)) {
    const colourOnly = profileColourOnly(profile);
    if (colourOnly) {
      const data = zlibDeflate(colourOnly, writer.fflate);
      const ref = stream(writer, data, { Filter: 'FlateDecode', N: components, Alternate: device });
      return writer.doc.context.obj([PDFName.of('ICCBased'), ref]);
    }
  }
  return PDFName.of(device);
}

/** Adds a page holding image `ref`, placed by the picture's original size and turn. */
function addPage(writer: Writer, ref: PdfLib.PDFRef, size: { width: number; height: number }, orientation: TiffPage['orientation']): void {
  const { pushGraphicsState, concatTransformationMatrix, drawObject, popGraphicsState } = writer.pdflib;
  const placement = place({ width: size.width, height: size.height, orientation });
  const page = writer.doc.addPage([placement.page.width, placement.page.height]);
  const name = page.node.newXObject('Image', ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...orientedMatrix(orientation, placement.box)), drawObject(name), popGraphicsState());
}

/** Draws a decoded picture on a canvas and saves it as JPG; `white` fills the canvas first, for see-through parts. */
async function canvasJpeg(canvases: JpegCanvasMaker, draw: (context: Drawing2d) => void, width: number, height: number, white: boolean): Promise<{ bytes: Uint8Array; components: number }> {
  const { canvas, context } = canvases.create(width, height);
  let encoded: Uint8Array;
  try {
    const drawing = context as Drawing2d;
    if (white) {
      drawing.fillStyle = '#ffffff';
      drawing.fillRect(0, 0, width, height);
    }
    draw(drawing);
    encoded = await canvases.jpeg(canvas, jpegQuality);
  } finally {
    canvases.release(canvas);
  }
  // What the encoder wrote, without any profile or details it added, checked before it goes in.
  const written = jpegForPdf(encoded);
  const frame = written ? walkJpeg(written.bytes) : undefined;
  if (!written || frame?.kind !== 'ok' || frame.frame.width !== width || frame.frame.height !== height) throw new Error('A picture could not be saved.');
  return { bytes: written.bytes, components: frame.frame.components };
}

/** The RGBA pixels of a picture drawn on a canvas of its size. */
function canvasPixelsOf(canvases: JpegCanvasMaker, image: unknown, width: number, height: number): Uint8ClampedArray {
  const { canvas, context } = canvases.create(width, height);
  try {
    const drawing = context as Drawing2d;
    if (width !== (image as { width?: number }).width) drawing.imageSmoothingQuality = 'high';
    drawing.drawImage(image, 0, 0, width, height);
    if (!canvases.pixels) throw new Error('The canvas cannot give its pixels.');
    return canvases.pixels(canvas, 0, 0, width, height);
  } finally {
    canvases.release(canvas);
  }
}

/** A soft mask from RGBA pixels' alpha, or none when every pixel is opaque. `matte` marks colours blended over white. */
function softMask(writer: Writer, rgba: Uint8ClampedArray, width: number, height: number, matte: boolean): PdfLib.PDFRef | undefined {
  const alpha = new Uint8Array(width * height);
  let any = false;
  for (let index = 0; index < alpha.length; index++) {
    alpha[index] = rgba[index * 4 + 3]!;
    if (alpha[index] !== 255) any = true;
  }
  if (!any) return undefined;
  const data = zlibDeflate(alpha, writer.fflate);
  return stream(writer, data, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    Filter: 'FlateDecode',
    ...(matte ? { Matte: [1, 1, 1] } : {}),
  });
}

/** One WebP: decoded by the browser, drawn on a canvas, saved as JPG (lossy) or without loss (lossless). */
async function addWebp(writer: Writer, file: Uint8Array, tools: EngineTools): Promise<void> {
  const read = readWebp(file);
  if (read.kind !== 'ok') throw new Error('A picture cannot be read.');
  const picture = read.picture;
  if (picture.width * picture.height > tiffBounds.browserPixels) throw new Error('A picture is too large.');
  const decoder = await need<Decoder>(tools, 'decodePicture');
  const canvases = await need<JpegCanvasMaker>(tools, 'canvas');
  const size = canvasSize(picture.width, picture.height);
  let decoded: Decoded;
  try {
    decoded = await decoder.decode(picture.forDecoder, size.width, size.height, { colours: 'none', orientation: 'none' });
  } catch {
    throw new TiffDamaged();
  }
  try {
    const scaled = size.width !== picture.width || size.height !== picture.height;
    const space = colourSpace(writer, 3, picture.profile);
    let ref: PdfLib.PDFRef;
    if (picture.lossless) {
      const rgba = canvasPixelsOf(canvases, decoded.image, size.width, size.height);
      const rgb = new Uint8Array(size.width * size.height * 3);
      for (let index = 0, out = 0; index < rgba.length; index += 4) {
        rgb[out++] = rgba[index]!;
        rgb[out++] = rgba[index + 1]!;
        rgb[out++] = rgba[index + 2]!;
      }
      const mask = picture.alpha ? softMask(writer, rgba, size.width, size.height, false) : undefined;
      const data = zlibDeflate(rgb, writer.fflate);
      ref = stream(writer, data, { Type: 'XObject', Subtype: 'Image', Width: size.width, Height: size.height, ColorSpace: space, BitsPerComponent: 8, Filter: 'FlateDecode', ...(mask ? { SMask: mask } : {}) });
    } else {
      // See-through parts: colours blended over white, the alpha a soft mask marked /Matte [1 1 1], so no dark fringe.
      const mask = picture.alpha ? softMask(writer, canvasPixelsOf(canvases, decoded.image, size.width, size.height), size.width, size.height, true) : undefined;
      const jpeg = await canvasJpeg(
        canvases,
        (drawing) => {
          if (scaled) drawing.imageSmoothingQuality = 'high';
          drawing.drawImage(decoded.image, 0, 0, size.width, size.height);
        },
        size.width,
        size.height,
        picture.alpha,
      );
      const jpegSpace = jpeg.components === 1 ? writer.pdflib.PDFName.of('DeviceGray') : space;
      ref = stream(writer, jpeg.bytes, { Type: 'XObject', Subtype: 'Image', Width: size.width, Height: size.height, ColorSpace: jpegSpace, BitsPerComponent: 8, Filter: 'DCTDecode', ...(mask ? { SMask: mask } : {}) });
    }
    addPage(writer, ref, picture, 1);
  } finally {
    decoded.close();
  }
}

/** One TIFF page, by its path: unpacked without loss, one whole JPG as it is, or JPEG strips redrawn by the browser. */
async function addTiffPage(writer: Writer, file: Uint8Array, page: TiffPage, tools: EngineTools): Promise<void> {
  const size = { width: page.width, height: page.height };
  if (page.path === 'jpeg-whole') {
    const piece = piecesOf(page)[0]!;
    const cleaned = jpegForPdf(jpegPiece(file, page, piece));
    const frame = cleaned ? walkJpeg(cleaned.bytes) : undefined;
    // Baseline only, the size the TIFF says.
    if (!cleaned || frame?.kind !== 'ok' || !frameFits(page, piece, frame.frame) || !baseline(frame.frame)) throw new TiffDamaged();
    const components = frame.frame.components;
    if (components !== 1 && components !== 3) throw new TiffDamaged();
    const space = colourSpace(writer, components, page.profile ?? cleaned.profile);
    // An RGB JPG (photometric RGB) is not YCbCr: readers are told not to transform its colours.
    const parms = components === 3 && !page.ycbcr ? { DecodeParms: { ColorTransform: 0 } } : {};
    const ref = stream(writer, cleaned.bytes, { Type: 'XObject', Subtype: 'Image', Width: page.width, Height: page.height, ColorSpace: space, BitsPerComponent: 8, Filter: 'DCTDecode', ...parms });
    addPage(writer, ref, size, page.orientation);
    return;
  }
  if (page.path === 'jpeg-redraw') {
    const decoder = await need<Decoder>(tools, 'decodePicture');
    const canvases = await need<JpegCanvasMaker>(tools, 'canvas');
    const drawn = canvasSize(page.width, page.height);
    const scaleX = drawn.width / page.width;
    const scaleY = drawn.height / page.height;
    const pieces = piecesOf(page);
    {
      // Each strip or tile decoded one at a time and drawn into its place on one canvas, which is saved once.
      const { canvas, context } = canvases.create(drawn.width, drawn.height);
      let encoded: Uint8Array;
      try {
        const drawing = context as Drawing2d;
        drawing.fillStyle = '#ffffff';
        drawing.fillRect(0, 0, drawn.width, drawn.height);
        for (const piece of pieces) {
          const whole = jpegForPdf(jpegPiece(file, page, piece));
          const frame = whole ? walkJpeg(whole.bytes) : undefined;
          if (!whole || frame?.kind !== 'ok' || !baseline(frame.frame) || !frameFits(page, piece, frame.frame)) throw new TiffDamaged();
          let decoded: Decoded;
          try {
            decoded = await decoder.decode(whole.bytes, frame.frame.width, frame.frame.height, { colours: 'none', orientation: 'none' });
          } catch {
            throw new TiffDamaged();
          }
          try {
            if (scaleX !== 1) drawing.imageSmoothingQuality = 'high';
            drawing.drawImage(decoded.image, piece.x * scaleX, piece.y * scaleY, frame.frame.width * scaleX, frame.frame.height * scaleY);
          } finally {
            decoded.close();
          }
        }
        encoded = await canvases.jpeg(canvas, jpegQuality);
      } finally {
        canvases.release(canvas);
      }
      const written = jpegForPdf(encoded);
      const frame = written ? walkJpeg(written.bytes) : undefined;
      if (!written || frame?.kind !== 'ok') throw new Error('A picture could not be saved.');
      const space = colourSpace(writer, frame.frame.components === 1 ? 1 : 3, page.profile);
      const ref = stream(writer, written.bytes, { Type: 'XObject', Subtype: 'Image', Width: drawn.width, Height: drawn.height, ColorSpace: space, BitsPerComponent: 8, Filter: 'DCTDecode' });
      addPage(writer, ref, size, page.orientation);
    }
    return;
  }
  // Without loss: colour rows and alpha rows deflated band by band, never held whole.
  const colour = deflateBands(writer.fflate, writer.room());
  const alpha = page.alpha ? deflateBands(writer.fflate, writer.room()) : undefined;
  unpackPage(file, page, writer.fflate, (band) => {
    colour.push(band.colour);
    if (alpha && band.alpha) alpha.push(band.alpha);
  });
  const colourData = colour.finish();
  const alphaData = alpha?.finish();
  const { PDFName, PDFHexString } = writer.pdflib;
  const mask = alphaData
    ? piecesStream(writer, alphaData, { Type: 'XObject', Subtype: 'Image', Width: page.width, Height: page.height, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' })
    : undefined;
  let space: unknown;
  if (page.colour === 'palette') {
    const entries = 1 << page.bits;
    const table = new Uint8Array(entries * 3);
    for (let index = 0; index < entries; index++) {
      table[index * 3] = page.palette![index]! >> 8;
      table[index * 3 + 1] = page.palette![entries + index]! >> 8;
      table[index * 3 + 2] = page.palette![2 * entries + index]! >> 8;
    }
    space = writer.doc.context.obj([PDFName.of('Indexed'), PDFName.of('DeviceRGB'), entries - 1, PDFHexString.of(hex(table))]);
  } else {
    space = colourSpace(writer, componentsOf(page), page.profile);
  }
  // WhiteIsZero grey: 0 is white, so the values are read the other way round.
  const decode = page.colour === 'grey' && page.whiteIsZero ? { Decode: [1, 0] } : {};
  const ref = piecesStream(writer, colourData, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: page.width,
    Height: page.height,
    ColorSpace: space,
    BitsPerComponent: storedBits(page),
    Filter: 'FlateDecode',
    ...decode,
    ...(mask ? { SMask: mask } : {}),
  });
  addPage(writer, ref, size, page.orientation);
}

/** Baseline JPG only (SOF0 or SOF1), 8-bit: what every PDF reader and browser draws alike. */
function baseline(frame: { marker: number; precision: number }): boolean {
  return (frame.marker === 0xc0 || frame.marker === 0xc1) && frame.precision === 8;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** The new file's limit: twice the inputs, 16 MiB, and the lossless pixels the budget counted, with room for deflate's worst case. */
export function outputLimit(files: readonly Uint8Array[]): number {
  let total = 0;
  let lossless = 0;
  for (const file of files) {
    total += file.length;
    // WebP and TIFF only, as before: a JPG's and a PNG's cost does not widen the limit (bound-png-embedding).
    const cost = webpTiffCost(file);
    if (cost) lossless += cost.work;
  }
  return 2 * total + 16 * 1024 * 1024 + Math.ceil(lossless * 1.001);
}

export const run: Engine<Record<string, unknown>> = async (files, _options, onProgress, tools) => {
  if (files.length < 1) throw new Error('WebP and TIFF to PDF needs at least one picture.');
  // The job's files together, from their headers, before anything is decoded.
  let work = 0;
  let decodes = 0;
  const reads = files.map((file, index) => {
    const kind = kindOf(file);
    const tiff = kind === 'tiff' ? readTiff(file) : undefined;
    // Only damage names the file; a TIFF now too large or unsupported means the page is out of step: the engine failure.
    if (tiff && tiff.kind === 'damaged') throw new FileDamaged(index + 1);
    if (tiff && tiff.kind !== 'ok') throw new Error('A picture cannot be converted.');
    const cost = kind === 'tiff' && tiff?.kind === 'ok' ? tiff.cost : costOf(file);
    if (cost) {
      work += cost.work;
      decodes += cost.decodes;
    }
    return { kind, tiff: tiff?.kind === 'ok' ? tiff : undefined };
  });
  if (work > workBudget || decodes > decodeBudget) throw new OverBudget();
  // The JPGs and PNGs also against the shared picture work budget (bound-png-embedding, design decision 4): whichever comes first applies.
  const headers = files.map((file, index) => (reads[index]!.kind === 'png' ? pngHeader(file) : undefined));
  const pngJob = new PngJob(headers.reduce((sum, header) => sum + (header?.charged ?? 0), 0));
  files.forEach((file, index) => {
    const header = headers[index];
    if (header) pngJob.charge(pngUnits(header));
    else if (reads[index]!.kind === 'jpeg') pngJob.charge(jpegUnits(jpegForPdf(file)?.profile?.length ?? 0));
  });
  const pdflib = await need<typeof PdfLib>(tools, 'pdflib');
  const fflate = await need<Fflate>(tools, 'fflate');
  const start = await inflateFrom(tools);
  // Every PNG's data read once before the first page, so a damaged one stops the job before any picture is decoded.
  const dataReads: (DataRead | undefined)[] = files.map((file, index) => {
    if (!headers[index]) return undefined;
    const read = pngDataRead(file, fflate);
    if (!read.fits) throw new FileDamaged(index + 1);
    return read;
  });
  // No Info dictionary and no XMP: nothing about the pictures or the tool.
  const doc = await pdflib.PDFDocument.create({ updateMetadata: false });
  const limit = outputLimit(files);
  let written = 0;
  const writer: Writer = {
    pdflib,
    doc,
    fflate,
    spend(bytes) {
      written += bytes;
      if (written > limit) throw new OutputLimit();
    },
    room: () => Math.max(0, limit - written),
  };
  const total = reads.reduce((sum, read) => sum + (read.tiff ? read.tiff.pages.length : 1), 0);
  let done = 0;
  for (let index = 0; index < files.length; index++) {
    const file = files[index]!;
    const read = reads[index]!;
    try {
      if (read.kind === 'jpeg' || read.kind === 'png') {
        onProgress({ stage: 'working', unit: 'page', done: ++done, total });
        const data = dataReads[index];
        await addPicturePage(doc, pdflib, fflate, file, data ? { job: pngJob, start, read: data } : undefined);
        writer.spend(file.length);
      } else if (read.kind === 'webp') {
        onProgress({ stage: 'working', unit: 'page', done: ++done, total });
        await addWebp(writer, file, tools);
      } else if (read.tiff) {
        for (const page of read.tiff.pages) {
          onProgress({ stage: 'working', unit: 'page', done: ++done, total });
          await addTiffPage(writer, file, page, tools);
        }
      } else {
        throw new Error('A picture cannot be read.');
      }
    } catch (error) {
      // Damage found only now is named by the file's place, so the page can mark that file and keep the list.
      if (isDamage(error)) throw new FileDamaged(index + 1);
      throw error;
    }
  }
  onProgress({ stage: 'writing', percent: 0 });
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  if (bytes.length > limit) throw new OutputLimit();
  onProgress({ stage: 'writing', percent: 100 });
  return [bytes];
};

// ---------------------------------------------------------------------------
// Thumbnails, drawn here for WebP and TIFF; JPG and PNG go to the shared drawer.

/** The thumbnail's size: the picture as shown, fitted inside `box`, never larger than the picture itself. */
function fitted(shown: { width: number; height: number }, box: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(1, box.width / shown.width, box.height / shown.height);
  return { width: Math.max(1, Math.round(shown.width * scale)), height: Math.max(1, Math.round(shown.height * scale)) };
}

export const drawThumbnail: NonNullable<EngineModule['drawThumbnail']> = async (file, box, tools) => {
  const kind = kindOf(file);
  if (kind !== 'webp' && kind !== 'tiff') return 'shared';
  const canvases = await need<CanvasMaker>(tools, 'canvas');
  if (kind === 'webp') {
    const read = readWebp(file);
    if (read.kind !== 'ok' || read.picture.width * read.picture.height > noticePixels) throw new Error('No thumbnail.');
    const size = fitted(read.picture, box);
    const decoder = await need<Decoder>(tools, 'decodePicture');
    const decoded = await decoder.decode(read.picture.forDecoder, size.width, size.height, { orientation: 'none' });
    try {
      return await drawn(canvases, size, (drawing) => drawing.drawImage(decoded.image, 0, 0, size.width, size.height));
    } finally {
      decoded.close();
    }
  }
  const read = readTiff(file);
  if (read.kind !== 'ok') throw new Error('No thumbnail.');
  const page = read.pages[0]!;
  if (page.width * page.height > noticePixels) throw new Error('No thumbnail.');
  const turned = page.orientation >= 5 ? { width: page.height, height: page.width } : { width: page.width, height: page.height };
  const size = fitted(turned, box);
  // Drawn as stored at the thumbnail's stored size, then turned on the canvas.
  const stored = page.orientation >= 5 ? { width: size.height, height: size.width } : size;
  if (page.path !== 'lossless') {
    const decoder = await need<Decoder>(tools, 'decodePicture');
    return drawn(canvases, size, async () => {}, async (drawing) => {
      for (const piece of piecesOf(page)) {
        const whole = jpegForPdf(jpegPiece(file, page, piece));
        // The frame checked again before the browser decodes it: never a JPEG larger than its place (security S1).
        const frame = whole ? walkJpeg(whole.bytes) : undefined;
        if (!whole || frame?.kind !== 'ok' || !baseline(frame.frame) || !frameFits(page, piece, frame.frame)) throw new Error('No thumbnail.');
        // At its own frame's size, as in the job: a strip's frame may be shorter than the strip (stage 2 round 2).
        const decoded = await decoder.decode(whole.bytes, frame.frame.width, frame.frame.height, { colours: 'none', orientation: 'none' });
        try {
          const sx = stored.width / page.width;
          const sy = stored.height / page.height;
          turn(drawing, page.orientation, size, () => drawing.drawImage(decoded.image, piece.x * sx, piece.y * sy, frame.frame.width * sx, frame.frame.height * sy));
        } finally {
          decoded.close();
        }
      }
    });
  }
  const rgba = shrinkTiff(file, page, stored, await need<Fflate>(tools, 'fflate'));
  return drawn(canvases, size, async () => {}, async (drawing) => {
    const { canvas: small, context: smallContext } = canvases.create(stored.width, stored.height);
    try {
      const image = (smallContext as Drawing2d).createImageData!(stored.width, stored.height);
      image.data.set(rgba);
      (smallContext as Drawing2d).putImageData!(image, 0, 0);
      turn(drawing, page.orientation, size, () => drawing.drawImage(small, 0, 0, stored.width, stored.height));
    } finally {
      canvases.release(small);
    }
  });
};

/** Draws on a white canvas of `size` and gives it as PNG. */
async function drawn(canvases: CanvasMaker, size: { width: number; height: number }, draw: (drawing: Drawing2d) => void | Promise<void>, drawAsync?: (drawing: Drawing2d) => Promise<void>): Promise<Uint8Array> {
  const { canvas, context } = canvases.create(size.width, size.height);
  try {
    const drawing = context as Drawing2d;
    drawing.fillStyle = '#ffffff';
    drawing.fillRect(0, 0, size.width, size.height);
    await draw(drawing);
    if (drawAsync) await drawAsync(drawing);
    return await canvases.png(canvas);
  } finally {
    canvases.release(canvas);
  }
}

type Turnable = Drawing2d & { save?(): void; restore?(): void; setTransform?(a: number, b: number, c: number, d: number, e: number, f: number): void };

/** Draws with the TIFF's turn applied: the stored picture mapped onto the canvas of `size`, as shown. */
function turn(drawing: Drawing2d, orientation: TiffPage['orientation'], size: { width: number; height: number }, draw: () => void): void {
  const t = drawing as Turnable;
  const w = size.width;
  const h = size.height;
  // The transform maps stored (x, y) to shown, as EXIF orientations do.
  const matrices: Record<number, [number, number, number, number, number, number]> = {
    1: [1, 0, 0, 1, 0, 0],
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, w, 0],
    7: [0, -1, -1, 0, w, h],
    8: [0, -1, 1, 0, 0, h],
  };
  t.save?.();
  t.setTransform?.(...matrices[orientation]!);
  try {
    draw();
  } finally {
    t.setTransform?.(1, 0, 0, 1, 0, 0);
    t.restore?.();
  }
}

/** A lossless TIFF page shrunk to `size` by an area average over its bands, as RGBA over white. No full-size buffer is made. */
export function shrinkTiff(file: Uint8Array, page: TiffPage, size: { width: number; height: number }, fflate: Fflate): Uint8ClampedArray {
  const sums = new Float64Array(size.width * size.height * 4);
  const counts = new Float64Array(size.width * size.height);
  const columnOf = new Int32Array(page.width);
  for (let x = 0; x < page.width; x++) columnOf[x] = Math.min(size.width - 1, Math.floor((x * size.width) / page.width));
  const components = componentsOf(page);
  const bits = storedBits(page);
  const rowBytes = Math.ceil((page.width * components * bits) / 8);
  unpackPage(file, page, fflate, (band) => {
    for (let r = 0; r < band.rows; r++) {
      const y = band.y + r;
      const oy = Math.min(size.height - 1, Math.floor((y * size.height) / page.height));
      const row = band.colour.subarray(r * rowBytes, (r + 1) * rowBytes);
      for (let x = 0; x < page.width; x++) {
        let red: number;
        let green: number;
        let blue: number;
        if (bits < 8) {
          const per = 8 / bits;
          const value = (row[Math.floor(x / per)]! >> (8 - bits * ((x % per) + 1))) & ((1 << bits) - 1);
          if (page.colour === 'palette') {
            const entries = 1 << page.bits;
            red = page.palette![value]! >> 8;
            green = page.palette![entries + value]! >> 8;
            blue = page.palette![2 * entries + value]! >> 8;
          } else {
            const grey = Math.round((value * 255) / ((1 << bits) - 1));
            red = green = blue = page.whiteIsZero ? 255 - grey : grey;
          }
        } else if (page.colour === 'palette') {
          const entries = 1 << page.bits;
          const value = row[x]!;
          red = page.palette![value]! >> 8;
          green = page.palette![entries + value]! >> 8;
          blue = page.palette![2 * entries + value]! >> 8;
        } else if (page.colour === 'grey') {
          const grey = page.whiteIsZero ? 255 - row[x]! : row[x]!;
          red = green = blue = grey;
        } else if (page.colour === 'rgb') {
          red = row[x * 3]!;
          green = row[x * 3 + 1]!;
          blue = row[x * 3 + 2]!;
        } else {
          const k = row[x * 4 + 3]!;
          red = ((255 - row[x * 4]!) * (255 - k)) / 255;
          green = ((255 - row[x * 4 + 1]!) * (255 - k)) / 255;
          blue = ((255 - row[x * 4 + 2]!) * (255 - k)) / 255;
        }
        if (band.alpha) {
          const a = band.alpha[r * page.width + x]! / 255;
          red = red * a + 255 * (1 - a);
          green = green * a + 255 * (1 - a);
          blue = blue * a + 255 * (1 - a);
        }
        const at = oy * size.width + columnOf[x]!;
        sums[at * 4] += red;
        sums[at * 4 + 1] += green;
        sums[at * 4 + 2] += blue;
        counts[at] += 1;
      }
    }
  });
  const out = new Uint8ClampedArray(size.width * size.height * 4);
  for (let at = 0; at < counts.length; at++) {
    const count = counts[at] || 1;
    out[at * 4] = sums[at * 4]! / count;
    out[at * 4 + 1] = sums[at * 4 + 1]! / count;
    out[at * 4 + 2] = sums[at * 4 + 2]! / count;
    out[at * 4 + 3] = 255;
  }
  return out;
}
