// Whether a file is of a type a tool accepts, from its first bytes. It runs on
// the page before any engine loads, so a wrong file is turned away at once.

import { startsAsText } from './text-file';

/** How many bytes from the start of a file the check reads. */
export const sniffLength = 1024;

const pdfMark = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

function startsWith(bytes: Uint8Array, mark: number[]): boolean {
  return mark.every((byte, index) => bytes[index] === byte);
}

function contains(bytes: Uint8Array, mark: number[], within: number): boolean {
  const end = Math.min(bytes.length, within) - mark.length;
  for (let start = 0; start <= end; start++) {
    if (mark.every((byte, index) => bytes[start + index] === byte)) return true;
  }
  return false;
}

/** Whether bytes start as a JPG does (`FF D8 FF`); also names a picture output (format.ts). */
export const isJpeg = (bytes: Uint8Array): boolean => startsWith(bytes, [0xff, 0xd8, 0xff]);
/** Whether bytes start with the PNG signature; also names a picture output (format.ts). */
export const isPng = (bytes: Uint8Array): boolean => startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Whether a file starts as plain text and as none of the other types the site knows (some PDFs start with plain letters). */
const isText = (bytes: Uint8Array): boolean => startsAsText(bytes) && !Object.entries(checks).some(([type, check]) => !type.startsWith('text/') && check(bytes));

/** An Office file is a zip ("PK"), or an older or protected one a compound file: which kind it is, its engine says. */
const isOffice = (bytes: Uint8Array): boolean => startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]);
const officeType = 'application/vnd.openxmlformats-officedocument.';

// The first bytes of each type the site knows. A PDF reader allows junk before
// "%PDF-", so a PDF is looked for anywhere in the first 1024 bytes.
const checks: Record<string, (bytes: Uint8Array) => boolean> = {
  'application/pdf': (bytes) => contains(bytes, pdfMark, sniffLength),
  'image/jpeg': isJpeg,
  'image/png': isPng,
  // "RIFF", four size bytes, then "WEBP".
  'image/webp': (bytes) => startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50,
  // "II*\0" (little-endian) or "MM\0*" (big-endian). BigTIFF ("II+\0") is not taken here.
  'image/tiff': (bytes) => startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a]),
  // Text has no mark of its own: whether the first bytes read as text (text-file.ts). Markdown is text too.
  'text/plain': isText,
  'text/markdown': isText,
  // A saved web page is text too, the single file with its pictures included. A Safari web archive ("bplist") is let in
  // so that its engine can say what to do with one.
  'text/html': (bytes) => isText(bytes) || startsWith(bytes, [0x62, 0x70, 0x6c, 0x69, 0x73, 0x74]),
  [`${officeType}wordprocessingml.document`]: isOffice,
  [`${officeType}spreadsheetml.sheet`]: isOffice,
  [`${officeType}presentationml.presentation`]: isOffice,
};

/** Whether the site has a first-bytes check for a media type: every type a tool accepts must have one (the registry test). */
export function hasFirstBytesCheck(type: string): boolean {
  return Object.hasOwn(checks, type);
}

/**
 * The extensions the picker adds for types some systems do not know, so their file dialogs still offer the file.
 * Only WebP, TIFF, text, web page and Office files (a .md file has no type on most systems; an older .doc is offered so the page can say what to do with it): the picker is shared (Sign PDF's picture field too), so JPG, PNG and PDF get none and every
 * other page's `accept` attribute is unchanged. Used only for that attribute; files are still taken by first bytes.
 */
const pickerExtensions: Readonly<Record<string, readonly string[]>> = {
  'image/webp': ['.webp'],
  'image/tiff': ['.tif', '.tiff'],
  'text/plain': ['.txt', '.text'],
  'text/markdown': ['.md', '.markdown'],
  'text/html': ['.html', '.htm', '.xhtml', '.mhtml', '.mht', '.webarchive'],
  [`${officeType}wordprocessingml.document`]: ['.docx', '.docm', '.dotx', '.doc'],
  [`${officeType}spreadsheetml.sheet`]: ['.xlsx', '.xlsm', '.xltx', '.xls'],
  [`${officeType}presentationml.presentation`]: ['.pptx', '.pptm', '.ppsx', '.potx', '.ppt'],
};

/** The picker's `accept` attribute: the tool's types, then the extensions for those that need them. */
export function acceptAttribute(accepts: readonly string[]): string {
  const extensions = accepts.flatMap((type) => (Object.hasOwn(pickerExtensions, type) ? pickerExtensions[type]! : []));
  return [...accepts, ...extensions].join(',');
}

const heifBrands = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

/**
 * Whether a file is a HEIC (HEIF) picture, by its first bytes: "ftyp" at byte 4, then a major or compatible brand of
 * a HEIF still or sequence within the first 32 bytes. An AVIF (brand "avif" alone) is not one. Used only to refuse a
 * HEIC with a tool's own words; no HEIC is ever decoded (the owner's decision of 29 Nov 2026).
 */
export function isHeic(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || !(bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70)) return false;
  const brandAt = (at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
  if (heifBrands.has(brandAt(8))) return true;
  const boxSize = ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
  const end = Math.min(bytes.length, 32, boxSize);
  for (let at = 16; at + 4 <= end; at += 4) if (heifBrands.has(brandAt(at))) return true;
  return false;
}

/**
 * True when the first bytes of a file match one of the types the tool accepts.
 * A type the site has no check for is accepted, and its engine decides.
 */
export function looksAccepted(firstBytes: Uint8Array, accepts: string[]): boolean {
  return accepts.some((type) => {
    const check = checks[type];
    return check ? check(firstBytes) : true;
  });
}

/**
 * Which accepted files a tool takes. A tool that takes several takes them all.
 * A tool that takes one file takes only the first, which replaces any file
 * already listed; the rest are left out. A drop or paste can bring several
 * files at once, so the picker's `multiple` alone does not settle this.
 */
export function chooseFiles<T>(accepted: T[], listed: string[], multiple: boolean): { take: T[]; leftOut: T[]; replace: string[] } {
  if (multiple || accepted.length === 0) return { take: accepted, leftOut: [], replace: [] };
  return { take: accepted.slice(0, 1), leftOut: accepted.slice(1), replace: listed };
}
