// Reads a WebP for WebP and TIFF to PDF, decoding nothing (add-heic-webp-tiff-to-pdf, design decision 4): its size,
// whether it is lossless, has see-through parts or moves, its colour profile, and the bytes the browser's decoder is
// given, rebuilt from the chunks needed to draw its first picture. EXIF, XMP, unknown chunks, later frames and anything
// after the RIFF never reach the decoder. A WebP's EXIF turn is not read: Chromium does not apply it either (measured).

export type WebpPicture = {
  width: number;
  height: number;
  lossless: boolean;
  alpha: boolean;
  animated: boolean;
  /** The ICCP chunk's bytes, raw: checked and cleaned by the engine. */
  profile?: Uint8Array;
  /** The bytes the decoder is given: a whole WebP of the first picture, with nothing else. */
  forDecoder: Uint8Array;
};

export type WebpRead = { kind: 'ok'; picture: WebpPicture } | { kind: 'damaged' };

/** The most chunks read, and the widest and tallest an animated canvas may be. */
export const webpBounds = { chunks: 10_000, animatedSide: 16_383 } as const;

type Chunk = { id: string; start: number; data: Uint8Array };

const fourcc = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
const u24 = (bytes: Uint8Array, at: number) => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
const u32 = (bytes: Uint8Array, at: number) => (bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24)) >>> 0;

/** The size of a VP8 (lossy) or VP8L (lossless) bitstream's picture, or undefined when its header is not one. */
function bitstreamSize(id: string, data: Uint8Array): { width: number; height: number } | undefined {
  if (id === 'VP8 ') {
    // A key frame (bit 0 of the first byte clear), the start code 9D 01 2A, then 14-bit width and height.
    if (data.length < 10 || (data[0]! & 1) !== 0 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) return undefined;
    const width = (data[6]! | (data[7]! << 8)) & 0x3fff;
    const height = (data[8]! | (data[9]! << 8)) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : undefined;
  }
  if (id === 'VP8L') {
    // The signature 0x2F, then 14 bits of width - 1, 14 of height - 1, one alpha hint bit and a 3-bit version of 0.
    if (data.length < 5 || data[0] !== 0x2f) return undefined;
    const bits = u32(data, 1);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    if (bits >>> 29 !== 0) return undefined;
    return { width, height };
  }
  return undefined;
}

/** Writes a RIFF WEBP file of the given chunks, each padded to an even length. */
function riff(chunks: readonly { id: string; data: Uint8Array }[]): Uint8Array {
  const size = 4 + chunks.reduce((sum, chunk) => sum + 8 + chunk.data.length + (chunk.data.length & 1), 0);
  const out = new Uint8Array(8 + size);
  const set32 = (at: number, value: number) => {
    out[at] = value & 0xff;
    out[at + 1] = (value >>> 8) & 0xff;
    out[at + 2] = (value >>> 16) & 0xff;
    out[at + 3] = (value >>> 24) & 0xff;
  };
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  set32(4, size);
  out.set([0x57, 0x45, 0x42, 0x50], 8);
  let at = 12;
  for (const chunk of chunks) {
    for (let index = 0; index < 4; index++) out[at + index] = chunk.id.charCodeAt(index);
    set32(at + 4, chunk.data.length);
    out.set(chunk.data, at + 8);
    at += 8 + chunk.data.length + (chunk.data.length & 1);
  }
  return out;
}

/** Reads a WebP's chunks and the size and kind of its first picture, and rebuilds the bytes its decoder is given. */
export function readWebp(bytes: Uint8Array): WebpRead {
  if (bytes.length < 20 || fourcc(bytes, 0) !== 'RIFF' || fourcc(bytes, 8) !== 'WEBP') return { kind: 'damaged' };
  const riffSize = u32(bytes, 4);
  // A file smaller than its RIFF says is damaged; bytes after the RIFF are ignored and never reach the decoder.
  if (riffSize < 4 || 8 + riffSize > bytes.length) return { kind: 'damaged' };
  const end = 8 + riffSize;
  const chunks: Chunk[] = [];
  for (let at = 12; at < end; ) {
    if (at + 8 > end || chunks.length >= webpBounds.chunks) return { kind: 'damaged' };
    const size = u32(bytes, at + 4);
    if (at + 8 + size > end) return { kind: 'damaged' };
    chunks.push({ id: fourcc(bytes, at), start: at, data: bytes.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  const first = chunks[0];
  if (!first) return { kind: 'damaged' };
  // A simple file: one bitstream.
  if (first.id === 'VP8 ' || first.id === 'VP8L') {
    const size = bitstreamSize(first.id, first.data);
    if (!size) return { kind: 'damaged' };
    const lossless = first.id === 'VP8L';
    return { kind: 'ok', picture: { ...size, lossless, alpha: lossless && (first.data[4]! & 0x10) !== 0, animated: false, forDecoder: riff([first]) } };
  }
  if (first.id !== 'VP8X' || first.data.length < 10) return { kind: 'damaged' };
  const flags = first.data[0]!;
  const canvas = { width: u24(first.data, 4) + 1, height: u24(first.data, 7) + 1 };
  const profileChunk = flags & 0x20 ? chunks.find((chunk) => chunk.id === 'ICCP') : undefined;
  const profile = profileChunk ? profileChunk.data : undefined;
  // VP8X with the EXIF, XMP and ICC flags cleared, so the decoder looks for none of them.
  const header = first.data.slice();
  header[0] = flags & ~(0x20 | 0x08 | 0x04);
  const animated = (flags & 0x02) !== 0;
  if (animated) {
    if (canvas.width > webpBounds.animatedSide || canvas.height > webpBounds.animatedSide) return { kind: 'damaged' };
    const anim = chunks.find((chunk) => chunk.id === 'ANIM');
    const frame = chunks.find((chunk) => chunk.id === 'ANMF');
    if (!anim || !frame || frame.data.length < 16) return { kind: 'damaged' };
    // The first frame: its place and size, inside the canvas, and its own bitstream.
    const x = u24(frame.data, 0) * 2;
    const y = u24(frame.data, 3) * 2;
    const frameWidth = u24(frame.data, 6) + 1;
    const frameHeight = u24(frame.data, 9) + 1;
    if (x + frameWidth > canvas.width || y + frameHeight > canvas.height) return { kind: 'damaged' };
    let inner = 16;
    let lossless = false;
    let found = false;
    while (inner + 8 <= frame.data.length) {
      const id = fourcc(frame.data, inner);
      const size = u32(frame.data, inner + 4);
      if (inner + 8 + size > frame.data.length) return { kind: 'damaged' };
      if (id === 'VP8 ' || id === 'VP8L') {
        const size2 = bitstreamSize(id, frame.data.subarray(inner + 8, inner + 8 + size));
        if (!size2 || size2.width !== frameWidth || size2.height !== frameHeight) return { kind: 'damaged' };
        lossless = id === 'VP8L';
        found = true;
        break;
      }
      inner += 8 + size + (size & 1);
    }
    if (!found) return { kind: 'damaged' };
    return {
      kind: 'ok',
      picture: {
        ...canvas,
        lossless,
        alpha: (flags & 0x10) !== 0,
        animated: true,
        ...(profile ? { profile } : {}),
        forDecoder: riff([{ id: 'VP8X', data: header }, { id: 'ANIM', data: anim.data }, { id: 'ANMF', data: frame.data }]),
      },
    };
  }
  // A still extended file: exactly one bitstream, the size of the canvas, with its ALPH if any.
  const streams = chunks.filter((chunk) => chunk.id === 'VP8 ' || chunk.id === 'VP8L');
  if (streams.length !== 1) return { kind: 'damaged' };
  const stream = streams[0]!;
  const size = bitstreamSize(stream.id, stream.data);
  if (!size || size.width !== canvas.width || size.height !== canvas.height) return { kind: 'damaged' };
  const alphaChunk = stream.id === 'VP8 ' ? chunks.find((chunk) => chunk.id === 'ALPH') : undefined;
  const kept = [{ id: 'VP8X', data: header }, ...(alphaChunk ? [{ id: 'ALPH', data: alphaChunk.data }] : []), { id: stream.id, data: stream.data }];
  return {
    kind: 'ok',
    picture: {
      ...canvas,
      lossless: stream.id === 'VP8L',
      alpha: (flags & 0x10) !== 0,
      animated: false,
      ...(profile ? { profile } : {}),
      forDecoder: riff(kept),
    },
  };
}

/** A known-good 1 × 1 lossless WebP, decoded before each WebP is read to find whether this browser decodes WebP in a worker. */
export const probeWebp = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x1e, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 0x11, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00, 0x00, 0x07, 0xd0, 0xff, 0xfe,
  0xf7, 0xbf, 0xff, 0x81, 0x88, 0xe8, 0x7f, 0x00, 0x00,
]);
