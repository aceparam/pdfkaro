// Shared by Extract images' unit, end-to-end and no-upload tests: what a picture file it gives may hold. A JPG holds
// only the parts needed to draw it (add-extract-images, design decision 6); a PNG only its four chunk types
// (decision 7, `readPng` in png-helpers.ts checks each chunk and CRC).

/** The markers a JPG may hold, beside restart markers inside scan data, and an APP14 Adobe segment of exactly 14 bytes. */
const allowed = new Set([0xd8, 0xdb, 0xc4, 0xcc, 0xdd, 0xc0, 0xc1, 0xc2, 0xda, 0xd9]);

/**
 * The problems with a JPG against the allowed-marker list: every segment from SOI to the one EOI must be SOI, DQT,
 * DHT, DAC, DRI, SOF0 to SOF2, SOS (whose data may hold FF00 and RST0 to RST7), an APP14 of exactly 14 bytes, or EOI,
 * and nothing may follow the EOI. An empty list means it passes.
 */
export function jpegProblems(jpeg: Uint8Array): string[] {
  const problems: string[] = [];
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return ['no start of image'];
  let at = 2;
  for (let count = 0; count < 100_000; count++) {
    if (jpeg[at] !== 0xff) return [...problems, `no marker at ${at}`];
    const marker = jpeg[at + 1]!;
    if (marker === 0xd9) {
      if (at + 2 !== jpeg.length) problems.push(`${jpeg.length - at - 2} bytes after the end of image`);
      return problems;
    }
    const length = (jpeg[at + 2]! << 8) | jpeg[at + 3]!;
    if (marker === 0xee) {
      if (length !== 14) problems.push(`an APP14 segment of ${length + 2} bytes`);
    } else if (!allowed.has(marker)) problems.push(`marker ${marker.toString(16)}`);
    let end = at + 2 + length;
    if (marker === 0xda) {
      while (end + 1 < jpeg.length && !(jpeg[end] === 0xff && jpeg[end + 1] !== 0 && !(jpeg[end + 1]! >= 0xd0 && jpeg[end + 1]! <= 0xd7))) end++;
    }
    at = end;
  }
  return [...problems, 'too many segments'];
}

/** Whether a file holds this text, as bytes. */
export const holds = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(Buffer.from(text, 'latin1'));

/**
 * Texts no picture this tool gives may hold: marker texts and the names of the parts that carry details, each long
 * enough that compressed picture data will not hold it by chance (the marker check finds the shorter ones' segments).
 */
export const detailTexts = ['SECRET-', 'Exif\0\0', 'ICC_PROFILE', 'http://ns.adobe.com', 'Photoshop 3.0'];

/** The kind of picture file, by its first bytes, as the worker names it. */
export const pictureKind = (bytes: Uint8Array) => (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'jpg' : bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : 'other');
