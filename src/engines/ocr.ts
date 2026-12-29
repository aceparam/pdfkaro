// Reading the words of a drawn page with Tesseract, compiled to WebAssembly
// (tesseract.js-core). Pure: the module and the language data come in through
// `tools.ocr`, already on hand, so nothing here fetches anything. The same
// steps run in the worker and in a Node test.
//
// Tesseract is driven directly, not through the tesseract.js package, which
// adds a worker, a cache and an address on another host to fetch from.

import type { PlacedWord } from './ocr-text';
import { cleanWord } from './ocr-text';

/** The parts of Tesseract's word walker used here. Levels are Tesseract's own numbers (`levels`). */
type Walker = {
  Begin(): void;
  Next(level: number): boolean;
  Empty(level: number): boolean;
  IsAtFinalElement(level: number, element: number): boolean;
  GetUTF8Text(level: number): string;
  Confidence(level: number): number;
  getBoundingBox(level: number): { x0: number; y0: number; x1: number; y1: number };
  getBaseline(level: number): { x0: number; y0: number; x1: number; y1: number; has_baseline: boolean };
  getRowAttributes(): { row_height: number };
};

type Api = {
  Init(path: null, languages: string, mode: number): number;
  SetVariable(name: string, value: string): boolean;
  /** Reads the picture in `/input`, turned as the EXIF turn number says. 0 when it could be read. */
  SetImageFile(turn: number, angle: number): number;
  Recognize(monitor: null): number;
  GetIterator(): Walker;
  Clear(): void;
  End(): void;
};

/** The parts of the compiled module used here. */
export type TesseractCore = {
  FS: { writeFile(path: string, data: Uint8Array): void; unlink(path: string): void };
  TessBaseAPI: new () => Api;
  destroy(object: unknown): void;
};

/** What `tools.ocr` gives: a fresh Tesseract each time, and one language's data, unpacked. */
export type OcrTools = { core(): Promise<TesseractCore>; data(language: string): Promise<Uint8Array> };

/** Tesseract's levels: a line of text, and a word. */
const lineLevel = 2;
const wordLevel = 3;
/** Tesseract's neural net engine, the only one in this build. */
const neuralNet = 1;

/** Pages are drawn for reading at 300 pixels to the inch, which Tesseract's data was made for. */
export const readingScale = 300 / 72;
/** At most this many pixels a page: A4 at 300 to the inch is 8.7 million. A larger page is drawn smaller. */
export const readingPixels = 9_000_000;

/** A word Tesseract is less sure of than this, of 100, is left out. */
export const leastSure = 30;
/** A page whose words are on average less sure than this, of 100, is read again turned each other way. */
export const sureEnough = 70;
/** Another way up is taken only when it is surer by this much. */
export const clearlySurer = 10;
/** More words than this on one page, and the rest are left out. A full page of small print has about 2,000. */
export const mostWords = 20_000;

/** A word in the picture's own pixels, from the top left, as the page is shown. */
export type ReadWord = { text: string; sure: number; from: [number, number]; to: [number, number]; size: number; endsLine: boolean };

/** Tesseract's EXIF turn numbers for the four ways up, and the way from the turned picture's pixels back to the page's. */
const ways: { turn: 1 | 3 | 6 | 8; back: (x: number, y: number, width: number, height: number) => [number, number] }[] = [
  { turn: 1, back: (x, y) => [x, y] },
  { turn: 6, back: (x, y, _width, height) => [y, height - x] },
  { turn: 8, back: (x, y, width) => [width - y, x] },
  { turn: 3, back: (x, y, width, height) => [width - x, height - y] },
];

/** How sure Tesseract was of a page's words, by their length: 0 when it read none. */
export function sureness(words: readonly ReadWord[]): number {
  let letters = 0;
  let sum = 0;
  for (const word of words) {
    letters += word.text.length;
    sum += word.sure * word.text.length;
  }
  return letters === 0 ? 0 : sum / letters;
}

/**
 * Where a word runs along its line's base line: from its left end to its right, or, on a line that stands more upright
 * than flat, from the end the line starts at. `line` gives the base line's two ends; all in pixels, y down.
 */
export function alongLine(
  box: { x0: number; y0: number; x1: number; y1: number },
  line: { x0: number; y0: number; x1: number; y1: number; has_baseline: boolean },
): { from: [number, number]; to: [number, number] } {
  const dx = line.x1 - line.x0;
  const dy = line.y1 - line.y0;
  if (!line.has_baseline || (dx === 0 && dy === 0)) return { from: [box.x0, box.y1], to: [box.x1, box.y1] };
  if (Math.abs(dx) >= Math.abs(dy)) {
    const at = (x: number): [number, number] => [x, line.y0 + ((x - line.x0) * dy) / dx];
    return dx > 0 ? { from: at(box.x0), to: at(box.x1) } : { from: at(box.x1), to: at(box.x0) };
  }
  const at = (y: number): [number, number] => [line.x0 + ((y - line.y0) * dx) / dy, y];
  return dy > 0 ? { from: at(box.y0), to: at(box.y1) } : { from: at(box.y1), to: at(box.y0) };
}

/** Tesseract, ready in the chosen languages. */
export type Reader = {
  /** The words of a page drawn as a PNG of `width` by `height` pixels, in reading order, whichever way up the page is. */
  read(picture: { bytes: Uint8Array; width: number; height: number }): ReadWord[];
};

/** Starts Tesseract with these languages, in this order. Called before any file is read, so what is fetched never depends on one. */
export async function startReader(ocr: OcrTools, languages: readonly string[]): Promise<Reader> {
  // Side by side, always all of them.
  const [core, ...data] = await Promise.all([ocr.core(), ...languages.map((language) => ocr.data(language))]);
  languages.forEach((language, index) => core.FS.writeFile(`${language}.traineddata`, data[index]!));
  const api = new core.TessBaseAPI();
  if (api.Init(null, languages.join('+'), neuralNet) !== 0) throw new Error('Tesseract could not start.');
  languages.forEach((language) => core.FS.unlink(`${language}.traineddata`));

  const readOnce = (way: (typeof ways)[number], width: number, height: number): ReadWord[] => {
    if (api.SetImageFile(way.turn, 0) !== 0) throw new Error('Tesseract could not read the drawn page.');
    // Given with each picture: Tesseract forgets it when the picture changes.
    api.SetVariable('user_defined_dpi', '300');
    try {
      if (api.Recognize(null) !== 0) throw new Error('Tesseract could not read the page.');
      const words: ReadWord[] = [];
      const walker = api.GetIterator();
      try {
        walker.Begin();
        do {
          if (walker.Empty(wordLevel)) continue;
          const text = cleanWord(walker.GetUTF8Text(wordLevel));
          const last = walker.IsAtFinalElement(lineLevel, wordLevel);
          if (text.length === 0) continue;
          const { from, to } = alongLine(walker.getBoundingBox(wordLevel), walker.getBaseline(lineLevel));
          words.push({
            text,
            sure: walker.Confidence(wordLevel),
            from: way.back(...from, width, height),
            to: way.back(...to, width, height),
            size: walker.getRowAttributes().row_height,
            endsLine: last,
          });
        } while (words.length < mostWords && walker.Next(wordLevel));
      } finally {
        core.destroy(walker);
      }
      return words;
    } finally {
      api.Clear();
    }
  };

  return {
    read({ bytes, width, height }) {
      core.FS.writeFile('/input', bytes);
      try {
        const [upright, ...others] = ways;
        let best = readOnce(upright!, width, height);
        let sure = sureness(best);
        // A page with no words at all is not turned: a blank page or a photograph has none whichever way up it is.
        if (best.length > 0 && sure < sureEnough) {
          for (const way of others) {
            const words = readOnce(way, width, height);
            const now = sureness(words);
            if (now >= sureEnough && now >= sure + clearlySurer) {
              best = words;
              sure = now;
            }
          }
        }
        return best.filter((word) => word.sure >= leastSure);
      } finally {
        core.FS.unlink('/input');
      }
    },
  };
}

/** A page's words in points of the page as shown, from the bottom left: `height` is the page's height in points. */
export function placeWords(words: readonly ReadWord[], perPixel: number, height: number): PlacedWord[] {
  const point = ([x, y]: [number, number]): [number, number] => [x * perPixel, height - y * perPixel];
  return words.map(({ text, from, to, size, endsLine }) => ({ text, from: point(from), to: point(to), size: Math.min(size * perPixel, height), endsLine }));
}
