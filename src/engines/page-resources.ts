// Whether qpdf may drop unused resources when it selects pages (bound-final-check, design decision 2). qpdf's default,
// `--remove-unreferenced-resources=auto`, parses the drawing of every selected page, and of every form its resources
// name, whenever its own test finds a resources or /XObject dictionary shared, with no bound of its own: a few KB
// naming one large drawing many times took minutes. Dropping them keeps Split's, Extract's and Delete's parts small
// when pages share one resources dictionary (as LibreOffice writes), so it is kept where the drawing qpdf would parse
// is small enough to count; otherwise the shared resources are kept as they are (`no`), which is always correct.
//
// Imported by the Split PDF, Extract pages and Delete pages engines only (check:worker). Every call starts the same
// two qpdf instances, whatever the file, so the requests a job makes do not depend on it.

import { inflateFrom } from './inspect';
import type { Removal } from './plain';
import type { Qpdf } from './qpdf';
import { isDict, isRef, readDictionaries, type Dict, type ObjectEntry } from './qpdf-dicts';
import { readRawStreams } from './qpdf-json';
import type { EngineTools, InflateStart } from './types';

export type { Removal };

/** The drawing qpdf may parse before the answer is `no`: about 6.5 s at the slowest measured rate (3.6 MiB/s). */
export const pruneBudget = 24 * 1024 * 1024;
/** The most distinct streams read to count; more gives `no` without reading. */
export const pruneStreams = 2_000;
/** How far up the page tree a page's resources are looked for, and how deep forms are followed. */
export const pruneDepth = 64;
/** The most entries qpdf's sharing test may queue before the answer is `no`. */
export const pruneQueue = 1_000_000;

/**
 * `auto` when qpdf's own test finds nothing shared (it then parses nothing), or when the drawing it would parse,
 * counted once per reference, is within `pruneBudget`; `no` otherwise and on any doubt. `fresh` gives a new qpdf
 * holding the plain copy as /in.pdf; it is called exactly twice.
 */
export async function pruneMode(tools: EngineTools, fresh: () => Promise<Qpdf>): Promise<Removal> {
  const lister = await fresh();
  const reader = await fresh();
  try {
    const listing = readDictionaries(lister, []);
    if (!listing) return 'no';
    const value = valueOf(listing.objects);
    const catalog = value(listing.trailer?.['/Root']);
    if (!isDict(catalog)) return 'no';
    const shared = sharedAsQpdfFinds(catalog['/Pages'], value, listing.objects);
    if (shared === 'no') return 'no';
    if (!shared) return 'auto';
    const counts = drawingCounts(catalog['/Pages'], value, listing.objects);
    if (counts === 'no') return 'no';
    return await countWithin(counts, listing.objects, reader, await inflateFrom(tools));
  } catch {
    return 'no';
  }
}

/** A value with one level of reference followed; a stream gives its dictionary. */
function valueOf(objects: ReadonlyMap<string, ObjectEntry>): (item: unknown) => unknown {
  return (item) => {
    if (!isRef(item)) return item;
    const entry = objects.get(item);
    if (!entry) return null;
    return 'value' in entry ? entry.value : entry.stream.dict;
  };
}

const isStream = (objects: ReadonlyMap<string, ObjectEntry>, id: unknown): id is string => isRef(id) && 'stream' in (objects.get(id) ?? {});

/**
 * qpdf 12.2's `QPDFJob::shouldRemoveUnreferencedResources`, copied: a queue from the root /Pages node, each object
 * taken once. Any node with /Kids and a /Resources that is not null is shared. For a page or form, an indirect
 * /Resources or /XObject dictionary met before (one seen-set for both) is shared; each /XObject entry whose /Subtype
 * is /Form joins the queue. `no` past `pruneQueue` entries.
 */
function sharedAsQpdfFinds(root: unknown, value: (item: unknown) => unknown, objects: ReadonlyMap<string, ObjectEntry>): boolean | 'no' {
  const queue: unknown[] = [root];
  const taken = new Set<string>();
  const seen = new Set<string>();
  for (let at = 0; at < queue.length; at++) {
    if (queue.length > pruneQueue) return 'no';
    const item = queue[at];
    if (isRef(item)) {
      if (taken.has(item)) continue;
      taken.add(item);
    }
    const dict = value(item);
    if (!isDict(dict)) continue;
    const kids = value(dict['/Kids']);
    if (Array.isArray(kids)) {
      const resources = dict['/Resources'];
      if (resources !== undefined && value(resources) !== null) return true;
      for (const kid of kids) queue.push(kid);
      continue;
    }
    const resources = dict['/Resources'];
    if (isRef(resources)) {
      if (seen.has(resources)) return true;
      seen.add(resources);
    }
    const resourceDict = value(resources);
    if (!isDict(resourceDict)) continue;
    const xobjects = resourceDict['/XObject'];
    if (isRef(xobjects)) {
      if (seen.has(xobjects)) return true;
      seen.add(xobjects);
    }
    const xobjectDict = value(xobjects);
    if (!isDict(xobjectDict)) continue;
    for (const entry of Object.values(xobjectDict)) {
      if (isStream(objects, entry) && value(entry) !== null && (value(entry) as Dict)['/Subtype'] === '/Form') queue.push(entry);
    }
  }
  return false;
}

/**
 * For every page, the streams qpdf would parse when it drops unused resources, each with how many times: the page's
 * /Contents (once per reference), and every form named through its resources (its own, else the nearest ancestor's,
 * as qpdf finds them), followed through forms' own resources, once per page. `no` past `pruneDepth` levels.
 */
function drawingCounts(root: unknown, value: (item: unknown) => unknown, objects: ReadonlyMap<string, ObjectEntry>): Map<string, number> | 'no' {
  const counts = new Map<string, number>();
  const add = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1);
  // The pages, in tree order, each with the resources it inherits: an explicit stack, each node once.
  const stack: { node: unknown; inherited: unknown; depth: number }[] = [{ node: root, inherited: undefined, depth: 0 }];
  const taken = new Set<string>();
  let entries = 0;
  while (stack.length > 0) {
    const { node, inherited, depth } = stack.pop()!;
    if (depth > pruneDepth) return 'no';
    if (isRef(node)) {
      if (taken.has(node)) continue;
      taken.add(node);
    }
    const dict = value(node);
    if (!isDict(dict)) continue;
    const own = dict['/Resources'];
    const resources = own !== undefined && value(own) !== null ? own : inherited;
    const kids = value(dict['/Kids']);
    if (Array.isArray(kids)) {
      for (let index = kids.length - 1; index >= 0; index--) stack.push({ node: kids[index], inherited: resources, depth: depth + 1 });
      continue;
    }
    // A page: its drawing, once per reference.
    const contents = value(dict['/Contents']);
    const list = Array.isArray(contents) ? contents : [dict['/Contents']];
    for (const item of list) if (isStream(objects, item)) add(item);
    // Its forms, each once for this page, followed through forms' own resources.
    const met = new Set<string>();
    const forms: { resources: unknown; depth: number }[] = [{ resources, depth: 0 }];
    while (forms.length > 0) {
      const { resources: here, depth: level } = forms.pop()!;
      if (level > pruneDepth) return 'no';
      const resourceDict = value(here);
      if (!isDict(resourceDict)) continue;
      const xobjectDict = value(resourceDict['/XObject']);
      if (!isDict(xobjectDict)) continue;
      for (const entry of Object.values(xobjectDict)) {
        if (++entries > pruneQueue) return 'no';
        if (!isStream(objects, entry) || met.has(entry)) continue;
        const form = value(entry) as Dict;
        if (form['/Subtype'] !== '/Form') continue;
        met.add(entry);
        add(entry);
        forms.push({ resources: form['/Resources'], depth: level + 1 });
      }
    }
  }
  return counts;
}

/**
 * Counts the unpacked drawing against `pruneBudget`. Unfiltered streams count their length; a lone /FlateDecode or
 * /Fl with no parameters is counted by the browser's decompressor, stopped at the budget; anything else is `no`.
 * More than `pruneStreams` streams, stated lengths already past the budget, or data missing give `no` (the stated
 * length of raw data is never much below what it unpacks to, so a raw sum past the budget is past it unpacked).
 */
async function countWithin(counts: Map<string, number>, objects: ReadonlyMap<string, ObjectEntry>, reader: Qpdf, start: InflateStart | undefined): Promise<Removal> {
  if (counts.size > pruneStreams) return 'no';
  let stated = 0;
  const flate = new Set<string>();
  for (const [id, times] of counts) {
    const dict = (objects.get(id) as { stream: { dict: Dict } }).stream.dict;
    const length = dict['/Length'];
    if (typeof length !== 'number' || !Number.isInteger(length) || length < 0) return 'no';
    stated += length * times;
    if (stated > pruneBudget) return 'no';
    const filter = dict['/Filter'];
    if (filter === undefined) continue;
    if ((filter === '/FlateDecode' || filter === '/Fl') && dict['/DecodeParms'] === undefined && dict['/DP'] === undefined) flate.add(id);
    else return 'no';
  }
  if (flate.size > 0 && start === undefined) return 'no';
  let found: Map<string, Uint8Array> | undefined;
  for await (const batch of readRawStreams(async () => reader, [], [[...counts.keys()]])) found = batch;
  if (!found) return 'no';
  let total = 0;
  for (const [id, times] of counts) {
    const raw = found.get(id);
    if (!raw) return 'no';
    const room = Math.floor((pruneBudget - total) / times);
    const size = flate.has(id) ? await inflatedUpTo(raw, room, start!) : raw.length;
    if (size === undefined || size > room) return 'no';
    total += size * times;
    if (total > pruneBudget) return 'no';
  }
  return 'auto';
}

/** The size `raw` (zlib) unpacks to, or `room + 1` once past `room`; undefined when it cannot be read at all. */
async function inflatedUpTo(raw: Uint8Array, room: number, start: InflateStart): Promise<number | undefined> {
  const { readable, writable } = start();
  const writer = writable.getWriter();
  const reader = readable.getReader();
  // The write and close are not awaited: a stopped read cancels them, and damaged data rejects them (both handled).
  writer.write(raw).catch(() => undefined);
  writer.close().catch(() => undefined);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return size;
      size += value.byteLength;
      if (size > room) {
        await reader.cancel().catch(() => undefined);
        return room + 1;
      }
    }
  } catch {
    // Damaged data: qpdf's parse stops where unpacking stops, so what came out is what counts.
    return size;
  }
}
