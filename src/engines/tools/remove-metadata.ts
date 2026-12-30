// Remove metadata: takes out what a PDF stores about itself (add-details-tools, design decision 7): every entry of the
// information dictionary; every XMP record, of the document, a page, a picture, a font or any other part; programs'
// own page data (/PieceInfo), the dates kept with it (/LastModified) and stored page thumbnails; the file's old ID;
// and the camera details, places, comments and small copies inside the JPG pictures this tool can rebuild. A rebuilt
// JPG keeps its picture data byte for byte (`jpegForPdf` in picture.ts). The pages look the same. qpdf writes the file
// afresh, so earlier saved versions inside it, and their details, are gone too.
//
// What stays, as the page says: whatever the pages show, comments and form fields with the names and dates in them,
// attached files with their own details, bookmarks, tags, and pictures of other kinds.

import { base64, followed, openDocument, writeDocument } from '../document';
import { inspectPdf } from '../inspect';
import type { PlainSource } from '../pages';
import { jpegForPdf, walkJpeg } from '../picture';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { isDict, isRef, rawBatches, readRawStreams, type Dict } from '../qpdf-json';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

type Options = { passwords?: unknown };

/** The keys taken out of the catalog, pages and streams. */
const detailKeys = ['/Metadata', '/PieceInfo', '/LastModified', '/Thumb'] as const;

/**
 * Takes every link to an XMP record out of a value, however deep it sits, and says whether there was one. By what it
 * points to, not by its name alone: a page can call a font or a picture "/Metadata". Iterative; the value is this
 * job's own parsed copy, so it is changed in place.
 */
export function withoutRecords(value: unknown, isRecord: (target: unknown) => boolean): boolean {
  let found = false;
  const waiting: unknown[] = [value];
  while (waiting.length > 0) {
    const at = waiting.pop();
    if (Array.isArray(at)) {
      for (const each of at) if (typeof each === 'object' && each !== null) waiting.push(each);
    } else if (isDict(at)) {
      if (Object.hasOwn(at, '/Metadata') && isRecord(at['/Metadata'])) {
        delete at['/Metadata'];
        found = true;
      }
      for (const each of Object.values(at)) if (typeof each === 'object' && each !== null) waiting.push(each);
    }
  }
  return found;
}

/** Whether a stream is one JPG and nothing round it, so its data is the JPG itself. */
function isJpg(dict: Dict, direct: (value: unknown) => unknown): boolean {
  const listed = direct(dict['/Filter']);
  const filter = Array.isArray(listed) && listed.length === 1 ? direct(listed[0]) : listed;
  return direct(dict['/Subtype']) === '/Image' && (filter === '/DCTDecode' || filter === '/DCT') && !Object.hasOwn(dict, '/F');
}

/**
 * A JPG without its details, or undefined to leave it as it is: one with nothing to take out, one that cannot be
 * walked, or one whose colours a reader tells only from what would be taken out (three colours numbered other than 1,
 * 2 and 3, with no Adobe segment).
 */
export function jpgWithoutDetails(bytes: Uint8Array): Uint8Array | undefined {
  const walk = walkJpeg(bytes);
  if (walk.kind !== 'ok') return undefined;
  let details = bytes.length > walk.eoi + 2;
  for (const { marker, start, end, data } of walk.segments) {
    // Comments and application segments, less the three that only say how to draw it: a plain JFIF start, a colour profile, Adobe's.
    if (marker === 0xfe) details = true;
    if (marker < 0xe0 || marker > 0xef) continue;
    const says = (word: string) => word.length <= end - data && [...word].every((letter, at) => bytes[data + at] === letter.charCodeAt(0));
    if (marker === 0xe0 && says('JFIF\0') && end - start <= 18) continue;
    if (marker === 0xe2 && says('ICC_PROFILE\0')) continue;
    if (marker === 0xee && says('Adobe') && end - start <= 16) continue;
    details = true;
  }
  if (!details) return undefined;
  const rebuilt = jpegForPdf(bytes);
  if (!rebuilt) return undefined;
  if (walk.frame.components === 3 && !rebuilt.adobe) {
    const frame = walk.segments.find(({ marker }) => marker === walk.frame.marker)!;
    if ([0, 1, 2].some((at) => bytes[frame.data + 6 + 3 * at] !== at + 1)) return undefined;
  }
  return rebuilt.bytes;
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Remove metadata takes one file.');
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  const source: PlainSource = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
  const plain = source.plain!;
  const document = await openDocument(tools, plain);
  const { catalogId, read, trailer } = document;
  const pageIds = new Set(read.pages.map((page) => page.id));
  const direct = (value: unknown) => followed(document, value);
  const isRecord = (target: unknown) => {
    const dict = isRef(target) ? document.streamDict(target) : undefined;
    if (dict === undefined) return false;
    const [type, subtype] = [direct(dict['/Type']), direct(dict['/Subtype'])];
    // One that says nothing of what it is counts too: a drawing or a picture always says.
    return type === '/Metadata' || subtype === '/XML' || (type === undefined && subtype === undefined && !['/PatternType', '/ShadingType', '/FunctionType'].some((key) => Object.hasOwn(dict, key)));
  };
  const dropped = (dict: Dict) => {
    let any = false;
    for (const key of detailKeys) if (takenOut(dict, key)) any = true;
    return any;
  };

  // What changes, worked out before anything is written: dictionaries by id, and the JPGs to look inside.
  const changed = new Map<string, unknown>();
  const pictures: { id: string; length: number | undefined }[] = [];
  for (const [id, entry] of read.objects!) {
    if ('stream' in entry) {
      const { dict } = entry.stream;
      const own = dropped(dict);
      if (withoutRecords(dict, isRecord) || own) changed.set(id, { stream: { dict } });
      if (isJpg(dict, direct)) {
        const length = followed(document, dict['/Length']);
        pictures.push({ id, length: typeof length === 'number' ? length : undefined });
      }
    } else {
      const { value } = entry;
      const holds = isDict(value) && (id === catalogId || pageIds.has(id) || ['/Page', '/Pages', '/Template'].includes(value['/Type'] as string));
      const own = holds && dropped(value);
      if (withoutRecords(value, isRecord) || own) changed.set(id, { value });
    }
  }

  onProgress({ stage: 'working', unit: 'picture', done: 0, total: pictures.length, writesAfter: true });
  const output = await writeDocument(
    tools,
    source,
    { size: file.length, pages: read.pages.length, max: read.max },
    async (update) => {
      // The JPGs, in bounded batches read by their own qpdf; each rebuilt one goes straight into the update.
      let done = 0;
      const batches = rawBatches(pictures);
      let at = 0;
      for await (const found of readRawStreams(() => freshQpdf(tools, plain), [], batches)) {
        for (const id of batches[at]!) {
          const data = found.get(id);
          found.delete(id);
          const cleaned = data && jpgWithoutDetails(data);
          if (!cleaned) continue;
          const dict: Dict = { ...(read.objects!.get(id) as { stream: { dict: Dict } }).stream.dict };
          delete dict['/Length'];
          update.entry(id, { stream: { dict, data: base64(cleaned) } });
          changed.delete(id);
        }
        done += batches[at]!.length;
        at += 1;
        onProgress({ stage: 'working', unit: 'picture', done, total: pictures.length, writesAfter: true });
      }
      for (const [id, entry] of changed) update.entry(id, entry);
      // Only what a file needs: no details, no old ID (qpdf writes a new one), and nothing a program added.
      update.trailer({ '/Root': catalogId, ...(trailer['/Size'] === undefined ? {} : { '/Size': trailer['/Size'] }) });
    },
    (percent) => onProgress({ stage: 'writing', percent: Math.min(75 + percent / 5, 95) }),
  );
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

/** Takes one key out and says whether it was there. */
function takenOut(dict: Dict, key: string): boolean {
  if (!Object.hasOwn(dict, key)) return false;
  delete dict[key];
  return true;
}

export const inspect: Inspector = inspectPdf;
