// The one rule for marking characters that must not reach a reader as they
// are: control characters, direction controls, line and paragraph separators
// and unpaired surrogates become U+FFFD. Written for PDF to text (add-pdf-to-text)
// and moved here so an engine, the worker's message guard and the page can share
// it (design decision 2a of add-fill-pdf-form). A plain function, no page and no
// file access.

// Every control character but tab and the line ends, which are split first (C0, DEL, C1), U+FFFE and U+FFFF, the
// direction controls U+202A-U+202E and U+2066-U+2069, the line and paragraph separators U+2028 and U+2029, and
// unpaired surrogates.
// eslint-disable-next-line no-control-regex -- marking control characters is the point
export const toMark = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
// eslint-disable-next-line no-control-regex -- as above
export const hasToMark = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069\uFFFE\uFFFF\uD800-\uDFFF]/;

/**
 * The text with every letter PDF.js could not name (U+0000), every other control character but tab, LF and CR (which
 * the engine splits into lines before this), the direction controls and the line and paragraph separators (so a file
 * cannot reorder or split what an editor shows), and every unpaired surrogate as U+FFFD.
 */
export function markUnnamed(text: string): string {
  return hasToMark.test(text) ? text.replace(toMark, '\uFFFD') : text;
}
