// What one PDF to text job may make and do, written once: read by the engine, the worker's failure kind and the
// tests, as zip-limits.ts is for zips (add-pdf-to-text, design decision 8). A plain file of numbers and one named
// error, so the engine never imports worker or page code.

/**
 * The most bytes the text file may hold, counted as what the engine really holds (the output buffer's capacity and
 * its line records), never an estimate. Over 50,000 dense pages of text. An agent decision, put to the owner.
 */
export const maxTextBytes = 256 * 1024 * 1024;

/**
 * The most work one job may do, in units that are never given back: each piece adds its UTF-8 length plus
 * `pieceWork`, however much of it tidying later drops. Stops files that hand over endless spaces or empty lines,
 * which the output budget alone would never see. Set from the largest ordinary files measured, with at least four
 * times their highest count as margin (task 3.3, recorded in the fixtures README).
 */
export const maxTextWork = 1024 * 1024 * 1024;

/** The work each piece adds besides its bytes. */
export const pieceWork = 16;

/**
 * The work each chunk of pieces adds, however few pieces it holds: PDF.js hands over one chunk for each form it draws,
 * so forms fanning out to single letters are counted at what they cost PDF.js (stage 2: 9 deep and 8 wide would take
 * about 80 minutes to reach the limit at 17 a piece).
 */
export const chunkWork = 256;

/** The bytes each page is charged when it starts, besides its page line. */
export const pageCost = 64;

/** The most pieces of one line kept for putting a right-to-left line in order; past it the line keeps PDF.js's order. */
export const heldLinePieces = 65_536;

/** The most bytes of one line kept for putting it in order, as above. */
export const heldLineBytes = 1024 * 1024;

/** PDF.js's document cache is cleared after every this many pages (thumbnail.ts's `tidy`). */
export const tidyEvery = 50;

/**
 * The document is opened afresh after this many pages, as Crop PDF measures in runs of 2,000: PDF.js keeps every page
 * it has read until the document is closed, so a 120,000-page file grew a job past 1.38 GB without it (task 3.3).
 */
export const documentRunPages = 2_000;

/**
 * Thrown by an engine when its output would pass `maxTextBytes` (`limit` set, the only number sent to the page) or its
 * work would pass `maxTextWork` (no `limit`). The worker recognises it by name, as it does TooManyPictures.
 */
export class OutputTooLarge extends Error {
  override name = 'OutputTooLarge';
  constructor(readonly limit?: number) {
    super(limit === undefined ? 'the work would pass the most one job does' : 'the output would pass the most one job makes');
  }
}
