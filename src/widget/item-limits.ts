// The limits on placed items and their pictures (add-placement-pictures, design decision 1), written once. No imports, so
// the worker's message guard, the registry test, the page and the engine-side picture checks (src/engines/item-pictures.ts)
// all read the same numbers without pulling in anything else.

/** The most items any placement may hold: the cap on each placement's `maxItems`, and on a run's item pictures. */
export const maxPlacedItems = 1_000;

/** The most unpacked picture data one item's picture may take, counted from its header before anything is unpacked. */
export const pictureWorkLimit = 512 * 1024 * 1024;

/** The most unpacked picture data all of a job's item pictures may take together (WebP and TIFF to PDF's job budget). */
export const pictureJobWorkLimit = 2 * 1024 * 1024 * 1024;

/** The most distinct item picture bytes the worker reads for one job; past it the job stops for lack of memory. */
export const itemPicturesHoldLimit = 4 * 1024 * 1024 * 1024;

/** The largest certificate file the page hands on to be read: the engine's own limit (src/engines/certificate.ts; a test holds the two equal). */
export const maxCertificateFile = 1024 * 1024;
