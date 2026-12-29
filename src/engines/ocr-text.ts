// The invisible text OCR lays over a scanned page: what one page's words
// become in the new file. Pure: words in, a string of drawing instructions out.
//
// Each line of words is written as Tesseract's own PDF writer does it: text
// drawn in no colour at all (text mode 3), in a font whose one shape is blank
// (GlyphLessFont), each word stretched to the width it has on the page, along
// the line's own slope. Each letter's code is its Unicode number, and the
// font's /ToUnicode map says so, so a reader can find and copy the words in
// any script with no font for that script in the file.

import type * as PdfLib from '@cantoo/pdf-lib';

/** One word as it was read: its text, and its base line from start to end in points of the page as shown, from the bottom left. */
export type PlacedWord = { text: string; from: [number, number]; to: [number, number]; size: number; endsLine: boolean };

/** The width of every letter of the blank font, as a part of the size. */
export const letterWidth = 0.5;

/** The name the layer's resources give the font. */
export const fontName = 'GlyphLessFont';

/** Characters never written: controls, and marks that turn the direction of the text around them. */
const unwanted = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/gu;

/** A word's text as it is written: no controls and no space around it. Empty means the word is left out. */
export function cleanWord(text: string): string {
  return text.toWellFormed().replace(unwanted, '').trim();
}

/** A string's UTF-16 numbers in hexadecimal, as the font's two-byte codes. */
function hexOf(text: string): string {
  let hex = '';
  for (let at = 0; at < text.length; at++) hex += text.charCodeAt(at).toString(16).padStart(4, '0');
  return hex;
}

/** A number with at most three decimals, never with an exponent; a number that is not finite is refused. */
function short(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 1e7) throw new Error('A word was placed off the page.');
  return String(Math.round(value * 1000) / 1000 || 0);
}

/**
 * The drawing instructions of one page's words, in reading order. A word with no length, no size or no text is left
 * out. Every word but the last of its line is followed by a space, so words do not run together when they are copied.
 */
export function textLayer(words: readonly PlacedWord[]): string {
  const parts: string[] = [];
  for (const word of words) {
    const dx = word.to[0] - word.from[0];
    const dy = word.to[1] - word.from[1];
    const length = Math.hypot(dx, dy);
    if (word.text.length === 0 || !(length > 0.01) || !(word.size > 0.01)) continue;
    const cos = dx / length;
    const sin = dy / length;
    const stretch = (100 * length) / (word.size * letterWidth * word.text.length);
    parts.push(
      `${short(stretch)} Tz /${fontName} ${short(word.size)} Tf ` +
        `${short(cos)} ${short(sin)} ${short(-sin)} ${short(cos)} ${short(word.from[0])} ${short(word.from[1])} Tm ` +
        `<${hexOf(word.text)}${word.endsLine ? '' : '0020'}> Tj\n`,
    );
  }
  return parts.length === 0 ? '' : `BT 3 Tr\n${parts.join('')}ET`;
}

/**
 * The blank font, 572 bytes: `pdf.ttf` of the Tesseract project (Apache-2.0), byte for byte as Tesseract 5.1's PDF
 * writer puts it in a file. It holds one empty shape and nothing drawn from any document.
 */
const blankFont =
  'AAEAAAAKAIAAAwAgT1MvMlbeyJQAAAEoAAAAYGNtYXAACgA0AAABkAAAAB5nbHlmFSJBJAAAAbgAAAAYaGVhZAt48WUAAACsAAAANmhoZWEMAgQCAAAA5AAAACRobXR4BAAAAAAAAYgAAAAIbG9jYQAMAAAAAAGwAAAABm1heHAABAAFAAABCAAAACBuYW1l8usW2gAAAdAAAABLcG9zdAABAAEAAAIcAAAAIAABAAAAAQAAsJRxEF8PPPUEBwgAAAAAAM+a/G4AAAAA1MOn8gAAAAAEAAgAAAAAEAACAAAAAAAAAAEAAAgA//8AAAQAAAAAAAQAAAEAAAAAAAAAAAAAAAAAAAACAAEAAAACAAQAAQAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAwAAAZAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAQABAAAAAAAAAAAAAAAAAAAAAAAAAAAAR09PRwBAAAAAAAAB//8AAAABAAGAAAAAAAAAAAAAAAAAAAABAAAAAAAABAAAAAAAAAIAAQAAAAAAFAADAAAAAAAUAAYACgAAAAAAAAAAAAAAAAAMAAAAAQAAAAAEAAgAAAMAADEhESEEAPwACAAAAAADACoAAAADAAAABQAWAAAAAQAAAAAABQALABYAAwABBAkABQAWAAAAVgBlAHIAcwBpAG8AbgAgADEALgAwVmVyc2lvbiAxLjAAAAEAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAA=';

const toUnicode = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo
<<
  /Registry (Adobe)
  /Ordering (UCS)
  /Supplement 0
>> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 beginbfrange
<0000> <FFFF> <0000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end
`;

const plainBytes = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

/** Adds the blank font to a layer document, laid out as Tesseract's own PDF writer lays it out, and gives its reference. */
export function addBlankFont(doc: PdfLib.PDFDocument, lib: typeof PdfLib): PdfLib.PDFRef {
  const { context } = doc;
  const file = plainBytes(atob(blankFont));
  // Every code draws the same blank shape, number 1.
  const shapes = new Uint8Array(0x20000);
  for (let at = 1; at < shapes.length; at += 2) shapes[at] = 1;
  const info = { Registry: lib.PDFString.of('Adobe'), Ordering: lib.PDFString.of('Identity'), Supplement: 0 };
  const descriptor = context.register(
    context.obj({
      Type: 'FontDescriptor',
      FontName: fontName,
      Flags: 5,
      FontBBox: [0, 0, 500, 1000],
      ItalicAngle: 0,
      Ascent: 1000,
      Descent: -1,
      CapHeight: 1000,
      StemV: 80,
      FontFile2: context.register(context.stream(file, { Length1: file.length })),
    }),
  );
  const letters = context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'CIDFontType2',
      BaseFont: fontName,
      CIDSystemInfo: info,
      FontDescriptor: descriptor,
      DW: 500,
      CIDToGIDMap: context.register(context.flateStream(shapes)),
    }),
  );
  return context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: fontName,
      Encoding: 'Identity-H',
      DescendantFonts: [letters],
      ToUnicode: context.register(context.stream(plainBytes(toUnicode))),
    }),
  );
}

/** Puts one page's instructions on its layer page, as they are. */
export function drawTextLayer(page: PdfLib.PDFPage, font: PdfLib.PDFRef, instructions: string, lib: typeof PdfLib): void {
  page.node.setFontDictionary(lib.PDFName.of(fontName), font);
  // pdf-lib writes an operator's name as it is: the whole page's text is given as one, already made.
  page.pushOperators(lib.PDFOperator.of(instructions as PdfLib.PDFOperatorNames));
}
