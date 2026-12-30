// What Edit metadata, Remove metadata and Edit bookmarks share (add-details-tools, design decision 2): one read of the
// plain copy's dictionaries with the catalog and the trailer at hand, the reading of a tool that lists boxes, a stored
// text as a box shows it, and the one write. These tools change dictionaries only, never what a page draws.

import { formKeyOf } from '../widget/form-answers';
import { hasRefusedCharacter, maxAnswer, withinCodePoints } from '../widget/form-limits';
import { markUnnamed } from '../widget/marks';
import { outOfMemory } from '../widget/memory';
import { resolverFor, type Resolver } from './fields';
import { readPdf } from './inspect';
import { PackAllowance } from './pack';
import { pageUpdateWriter, readPages, sizeLimit, writePageUpdate, type PagesRead, type PlainSource } from './pages';
import { freshQpdf, plainCopy } from './plain';
import { OutputLimit } from './qpdf';
import { isDict, isRef, type Dict } from './qpdf-json';
import type { EngineTools, FormField, InspectOutcome, Inspector, TurnedAwayReason, WalkedPages } from './types';

/** One read of a plain copy: every dictionary by id, the trailer, and the catalog with its id. */
export type DocumentRead = Resolver & { read: PagesRead; trailer: Dict; catalogId: string; catalog: Dict };

export async function openDocument(tools: EngineTools, plain: Uint8Array): Promise<DocumentRead> {
  const read = await readPages(tools, plain, { objects: true });
  const resolver = resolverFor(read);
  const trailer = read.trailer;
  const catalogId = trailer?.['/Root'];
  const catalog = resolver.resolve(catalogId);
  if (!trailer || !isRef(catalogId) || !isDict(catalog)) throw new Error('The file has no catalog.');
  return { ...resolver, read, trailer, catalogId, catalog };
}

/** A value with references followed, at most eight in a row, so a value that only points on ends. */
export function followed(document: Pick<Resolver, 'resolve'>, value: unknown): unknown {
  let at = value;
  for (let step = 0; step < 8 && isRef(at); step += 1) at = document.resolve(at);
  return isRef(at) ? undefined : at;
}

/**
 * A stored text string as a box shows it: control characters as spaces, marks that turn text round as U+FFFD, trimmed.
 * Undefined for a value a box cannot show: not text (`b:`, or no string at all), or longer than a box takes. Nothing
 * stored is '' (an empty box). The stored string itself is kept until its box is changed.
 */
export function shownWords(value: unknown): string | undefined {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || !value.startsWith('u:') || value.length > 2 * maxAnswer + 2) return undefined;
  // eslint-disable-next-line no-control-regex -- turning control characters into spaces is the point
  const shown = markUnnamed(value.slice(2).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')).normalize('NFC').trim();
  return withinCodePoints(shown, maxAnswer) && !hasRefusedCharacter(shown) ? shown : undefined;
}

/** Bytes as base64, for a new stream in the update. In pieces, so a long one never passes the most arguments a call takes. */
export function base64(bytes: Uint8Array): string {
  let text = '';
  for (let start = 0; start < bytes.length; start += 0x8000) text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(text);
}

/** What a tool lists for a file, or why it is turned away. `fields` are in page order. */
export type ListedFields<T> = { kind: 'form'; fields: FormField[]; plan: T } | { kind: 'turned-away'; reason: TurnedAwayReason };

/** The reading of a tool that lists boxes: the shared PDF reading, the plain copy, and the tool's own list. */
export function listingInspector<T>(list: (tools: EngineTools, plain: Uint8Array, document: DocumentRead) => Promise<ListedFields<T>>): Inspector {
  return async (file, password, tools): Promise<InspectOutcome & WalkedPages> => {
    const { outcome, allowance } = await readPdf(file, password, tools);
    if (outcome.kind !== 'ready') return outcome;
    let plain: Uint8Array;
    try {
      plain = (await plainCopy(tools, file, password, allowance)).plain;
    } catch (error) {
      // As Fill a form's reading: past the opening allowance, too many parts; out of memory is said as that.
      if (error instanceof OutputLimit) return { kind: 'unsupported', reason: 'too-many-parts' };
      if (outOfMemory(error)) throw error;
      return { kind: 'damaged' };
    }
    let listed: ListedFields<T>;
    try {
      listed = await list(tools, plain, await openDocument(tools, plain));
    } catch (error) {
      if (outOfMemory(error)) throw error;
      return { kind: 'unsupported', reason: 'too-large-to-check' };
    }
    if (listed.kind === 'turned-away') return { kind: 'unsupported', reason: listed.reason };
    return { kind: 'ready', pages: outcome.pages, fields: listed.fields, formKey: formKeyOf(listed.fields), walkedPages: outcome.walkedPages };
  };
}

/** Where a tool's changes go: objects by id, and the trailer. */
export type DocumentUpdate = ReturnType<typeof pageUpdateWriter>;

/**
 * Writes the tool's changes into the plain copy, which is let go once qpdf holds it, and gives the checked new file.
 * The update and the file are held to the shared size budget; packing is granted from the visitor's file's size.
 */
export async function writeDocument(
  tools: EngineTools,
  source: PlainSource,
  file: { size: number; pages: number; max: number },
  change: (update: DocumentUpdate) => void | Promise<void>,
  onWriting: (percent: number) => void,
): Promise<Uint8Array> {
  const limit = sizeLimit(source.plain!.length, file.pages);
  const writer = await freshQpdf(tools, source.plain!);
  delete source.plain;
  const update = pageUpdateWriter(writer, file.max, limit);
  await change(update);
  update.close();
  return writePageUpdate(writer, limit, new PackAllowance(file.size), onWriting);
}
