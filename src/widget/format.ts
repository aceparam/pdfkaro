// Words and numbers every tool shows. Plain functions, tested in Node.
// A tool's own words come from the registry, not from here.

import type { Progress } from '../engines/types';
import { isJpeg, isPng } from './accept';

export function pageCount(pages: number): string {
  return pages === 1 ? '1 page' : `${pages} pages`;
}

export function fileCount(files: number): string {
  return files === 1 ? '1 file' : `${files} files`;
}

/** A size in plain units, counted in 1024s: "820 bytes", "512 KB", "6.1 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/**
 * The line shown above the progress bar. `writingLabel` comes from the tool,
 * such as "Writing the merged file". Writing has no unit a visitor can count,
 * so its line gives no number; the bar shows how far the whole job has come,
 * and a second percentage beside it would not agree with the bar.
 */
export function progressLine(progress: Progress, writingLabel: string): string {
  if (progress.stage === 'writing') return writingLabel;
  // One file read before the work starts, with nothing counted yet (Compress PDF).
  if (progress.stage === 'reading' && progress.unit === 'file' && progress.done === 0 && progress.total === 1) return 'Reading the file';
  if (progress.unit === 'picture') return `Picture ${number(progress.done)} of ${number(progress.total)}`;
  if (progress.unit === 'file') {
    return progress.stage === 'reading'
      ? `Reading file ${progress.done} of ${progress.total}`
      : `File ${progress.done} of ${progress.total}`;
  }
  return `Page ${progress.done} of ${progress.total}`;
}

/**
 * How full the bar is, from 0 to 1. Reading fills the first fifth; the rest is the work.
 * Pictures fill 0.2 to 0.8, leaving the last fifth for writing, which an engine that
 * works on pictures reports from 75% (Compress PDF), so the bar is never full while it writes.
 * Pages counted by an engine that writes after them (`writesAfter`, Add page numbers) fill as pictures do.
 */
export function progressFraction(progress: Progress): number {
  const share = (part: number, whole: number) => (whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0);
  if (progress.stage === 'reading') return 0.2 * share(progress.done, progress.total);
  if (progress.stage === 'writing') return 0.2 + 0.8 * share(progress.percent, 100);
  if (progress.unit === 'picture' || progress.writesAfter) return 0.2 + 0.6 * share(progress.done, progress.total);
  return 0.2 + 0.8 * share(progress.done, progress.total);
}

/**
 * The line under a result's name: "4.2 MB, was 11.8 MB, 64 pages". A zip says
 * how many files it holds first; `was`, for a tool that makes files smaller, is
 * the input's size. Whether a file counts as smaller is the engine's to say;
 * the page shows any file it gives.
 */
export function resultDetail(result: { size: number; pages?: number; parts?: number; was?: number }): string {
  let size = formatSize(result.size);
  let was = result.was === undefined ? undefined : formatSize(result.was);
  // Sizes that would read the same are both said one unit finer, so the difference shows: "1,676 bytes, was 2,064 bytes".
  if (result.was !== undefined && was === size) {
    size = finerSize(result.size, result.was);
    was = finerSize(result.was, result.was);
  }
  return [
    result.parts ? fileCount(result.parts) : null,
    size,
    was !== undefined ? `was ${was}` : null,
    result.pages ? pageCount(result.pages) : null,
  ]
    .filter(Boolean)
    .join(', ');
}

// Characters a file name must not carry: control characters, marks that
// change the direction text is shown in, and characters that Windows refuses
// in file names.
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const unsafe = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069:*?"<>|]/g;

/**
 * The cleaned base of an input file's name, used for every output name:
 * "report.pdf" gives "report". No folder, no extension, no unsafe character,
 * no leading or trailing dot or space, at most 100 characters; "document"
 * when nothing is left.
 */
export function stem(input: string): string {
  const lastPart = input.split(/[\\/]/).pop() ?? '';
  const base = lastPart
    .replace(unsafe, '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 100)
    .replace(/[.\s]+$/, '');
  return base || 'document';
}

/**
 * The name for an output file, built from an input file's name:
 * "report.pdf" and "merged" give "report-merged.pdf". An empty suffix adds no
 * word, for a tool whose result changes the extension: "IMG_2041.jpg" gives "IMG_2041.pdf".
 */
export function outputName(input: string, suffix: string, extension = 'pdf'): string {
  return suffix === '' ? `${stem(input)}.${extension}` : `${stem(input)}-${suffix}.${extension}`;
}

/** The extensions a tool's outputs may have, alone or inside a zip: one closed list, read by the registry, the worker's checks and the download's type. */
export const outputExtensions = ['pdf', 'jpg', 'png', 'txt', 'md', 'docx', 'xlsx', 'pptx'] as const;
export type OutputExtension = (typeof outputExtensions)[number];

/**
 * A tool whose outputs are pictures of either kind (Extract images): `'picture'` in its words means each output is a
 * JPG or a PNG, named `.jpg` or `.png` by its first bytes. Never one of `outputExtensions`, so no page or zip name
 * can carry it.
 */
export type NamedExtension = OutputExtension | 'picture';

/** A picture output's extension from its first bytes, by the same checks a pick is judged by (accept.ts). */
export function pictureExtension(bytes: Uint8Array): 'jpg' | 'png' | undefined {
  if (isJpeg(bytes)) return 'jpg';
  if (isPng(bytes)) return 'png';
  return undefined;
}

/**
 * The extension a download is named and typed by: a zip for several outputs, else the tool's own, or for `'picture'`
 * what the one output holds (undefined when it is neither a JPG nor a PNG, which the page treats as the engine's failure).
 */
export function downloadExtension(extension: NamedExtension, output: Uint8Array, zipped: boolean): OutputExtension | 'zip' | undefined {
  if (zipped) return 'zip';
  return extension === 'picture' ? pictureExtension(output) : extension;
}

/** The type a download is given, from its extension. */
export function outputType(extension: OutputExtension | 'zip'): string {
  switch (extension) {
    case 'jpg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    // PDF to text: UTF-8 with no byte order mark, so the type names the encoding.
    case 'txt':
      return 'text/plain;charset=utf-8';
    case 'md':
      return 'text/markdown;charset=utf-8';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'zip':
      return 'application/zip';
    case 'pdf':
      return 'application/pdf';
  }
}

/**
 * The name of one file inside a zip: "report", "part", 3 of 12 gives
 * "report-part-03.pdf". Numbers are padded so the files sort in order.
 */
export function partName(base: string, suffix: string, number: number, total: number, extension = 'pdf'): string {
  const width = String(Math.max(1, total)).length;
  return `${base}-${suffix}-${String(number).padStart(width, '0')}.${extension}`;
}

/** A number as the page shows it, with a thousands separator: "1,200". */
// Whole numbers are grouped here, with no Intl at all: the browser's first number formatter loads its locale data, a
// single task of 43 to 87 ms at CPU ×4, which made the tool's code arrive as one long task after a pick; and
// `toLocaleString` builds a new formatter on every call, slow on a long form's rows (Fill a form's task 6.3). Other
// numbers (a fraction, or past 2^53) go to one formatter made on first use. The same text as `toLocaleString('en-GB')`
// either way (tested).
let enGB: Intl.NumberFormat | null = null;
export function number(value: number): string {
  if (Number.isSafeInteger(value)) {
    const digits = String(Math.abs(value));
    let grouped = digits.slice(0, ((digits.length - 1) % 3) + 1);
    for (let i = grouped.length; i < digits.length; i += 3) grouped += `,${digits.slice(i, i + 3)}`;
    return value < 0 || Object.is(value, -0) ? `-${grouped}` : grouped;
  }
  enGB ??= new Intl.NumberFormat('en-GB');
  return enGB.format(value);
}

/**
 * The first sentence of the note under every password field, the one SPEC.md asks of a password field
 * ("States every tool handles", Password needed): shared by the field for an input file's password and the
 * fields for a new password, so the two always say it in the same words.
 */
export const passwordStaysSentence = 'The password stays in your browser.';

/** "3", "3 and 7", "3, 7 and 9". */
export function list(values: readonly number[]): string {
  const shown = values.map(number);
  return shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

/** The button that shows the next batch of pages, in real units. */
export function showMoreLabel(shown: number, pages: number, batch: number): string {
  return `Show pages ${number(shown + 1)} to ${number(Math.min(pages, shown + batch))}`;
}

/** What the status region says after more pages are shown. */
export function shownAnnouncement(shown: number, pages: number): string {
  return `Showing ${number(Math.min(shown, pages))} of ${number(pages)} pages`;
}

/**
 * A size one unit finer than `formatSize` gives for `unitOf`, with a thousands
 * separator: bytes for a size in KB, KB for MB, MB for GB.
 */
export function finerSize(bytes: number, unitOf: number): string {
  if (unitOf < 1024 * 1024) return `${number(bytes)} bytes`;
  if (unitOf < 1024 * 1024 * 1024) return `${number(Math.round(bytes / 1024))} KB`;
  return `${number(Math.round(bytes / (1024 * 1024)))} MB`;
}

/**
 * A result's notes: the tool's own, with its kept note first when the engine left some parts of the file as they were
 * (bound-stream-unpacking, design decision 7).
 */
export function resultNotesFor(words: { resultNotes: string[]; keptNote?: string }, kept: true | undefined): string[] {
  return kept && words.keptNote ? [words.keptNote, ...words.resultNotes] : words.resultNotes;
}
