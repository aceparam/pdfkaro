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
import { unpack } from './listing-estimate';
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
 * holding the plain copy as /in.pdf; it is called exactly twice, the second time only once the listing is let go
 * (the first qpdf's memory is freed when it is collected). A failure to start either qpdf is not caught.
 */
export async function pruneMode(tools: EngineTools, fresh: () => Promise<Qpdf>): Promise<Removal> {
  const lister = await fresh();
  let plan: Drawing[] | Removal;
  try {
    plan = planFrom(lister);
  } catch {
    plan = 'no';
  }
  const reader = await fresh();
  if (typeof plan === 'string') return plan;
  try {
    return await countWithin(plan, reader, await inflateFrom(tools));
  } catch {
    return 'no';
  }
}

/** One stream qpdf would parse: how many times, its stated length, and whether it is a lone Flate step. */
type Drawing = { id: string; times: number; length: number; flate: boolean };

/**
 * The listing, judged and let go: `auto` or `no` when that settles it, otherwise the streams to count, with only
 * what `countWithin` needs from their dictionaries. More than `pruneStreams` streams, a stated length that is not a
 * whole number from 0, a sum of stated lengths already past the budget, or any filter but a lone Flate with no
 * parameters gives `no` (the stated length of raw data is never much below what it unpacks to).
 */
function planFrom(lister: Qpdf): Drawing[] | Removal {
  const listing = readDictionaries(lister, []);
  if (!listing) return 'no';
  const value = valueOf(listing.objects);
  const catalog = value(listing.trailer?.['/Root']);
  if (!isDict(catalog)) return 'no';
  const shared = sharedAsQpdfFinds(catalog['/Pages'], value, listing.objects);
  if (shared !== true) return shared === false ? 'auto' : 'no';
  const counts = drawingCounts(catalog['/Pages'], value, listing.objects);
  if (counts === 'no' || counts.size > pruneStreams) return 'no';
  const plan: Drawing[] = [];
  let stated = 0;
  for (const [id, times] of counts) {
    const dict = streamDict(listing.objects, id);
    if (!dict) return 'no';
    const length = dict['/Length'];
    if (typeof length !== 'number' || !Number.isInteger(length) || length < 0) return 'no';
    stated += length * times;
    if (stated > pruneBudget) return 'no';
    const filter = dict['/Filter'];
    const flate = filter !== undefined;
    if (flate && !((filter === '/FlateDecode' || filter === '/Fl') && dict['/DecodeParms'] === undefined && dict['/DP'] === undefined)) return 'no';
    plan.push({ id, times, length, flate });
  }
  return plan;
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

/** A stream's dictionary, or undefined for anything else. */
function streamDict(objects: ReadonlyMap<string, ObjectEntry>, id: string): Dict | undefined {
  const entry = objects.get(id);
  return entry && 'stream' in entry && isDict(entry.stream.dict) ? entry.stream.dict : undefined;
}

/**
 * Whether an /XObject entry is a form as qpdf's `isFormXObject` finds it: a stream whose /Subtype is /Form. A
 * /Subtype given by reference, which qpdf follows, is not followed here: such a file is answered `no` (`doubt`).
 */
function formKind(objects: ReadonlyMap<string, ObjectEntry>, entry: unknown): 'form' | 'other' | 'doubt' {
  if (!isStream(objects, entry)) return 'other';
  const dict = streamDict(objects, entry);
  if (!dict) return 'doubt';
  const subtype = dict['/Subtype'];
  if (subtype === undefined || (typeof subtype === 'string' && !isRef(subtype))) return subtype === '/Form' ? 'form' : 'other';
  return 'doubt';
}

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
      const kind = formKind(objects, entry);
      if (kind === 'doubt') return 'no';
      if (kind === 'form') queue.push(entry);
    }
  }
  return false;
}

/**
 * For every page, the streams qpdf would parse when it drops unused resources, each with how many times: the page's
 * /Contents (once per reference), and every form named through its resources (its own, else the nearest ancestor's,
 * as qpdf finds them), followed through forms' own resources: once for each key that names it, the page's
 * resources and each distinct form's walked once per page. `no` past `pruneDepth` levels, past `pruneQueue` items (/Contents entries and
 * /XObject keys, so a list shared by many pages costs a bounded amount), or on a /Subtype given by reference.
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
    // A page: its drawing, once per reference, each item charged (a /Contents array shared by many pages is listed
    // once per page).
    const contents = value(dict['/Contents']);
    const list = Array.isArray(contents) ? contents : [dict['/Contents']];
    for (const item of list) {
      if (++entries > pruneQueue) return 'no';
      if (isStream(objects, item)) add(item);
    }
    // Its forms, as qpdf's `forEachXObject` walks them: each resources dictionary (the page's, then each distinct form
    // reached) once for this page, and every key in it naming a form counted, so a form named by ten keys is parsed
    // ten times, as qpdf parses it.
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
        const kind = formKind(objects, entry);
        if (kind === 'doubt') return 'no';
        if (kind !== 'form' || !isStream(objects, entry)) continue;
        add(entry);
        if (met.has(entry)) continue;
        met.add(entry);
        forms.push({ resources: streamDict(objects, entry)?.['/Resources'], depth: level + 1 });
      }
    }
  }
  return counts;
}

/**
 * Counts the unpacked drawing against `pruneBudget`: unfiltered streams count their length; a lone Flate step is
 * unpacked by the browser's decompressor through `unpack` (4 KiB written at a time), stopped once past its room. Any
 * failure of the decompressor, data missing, or no decompressor gives `no`.
 */
async function countWithin(plan: readonly Drawing[], reader: Qpdf, start: InflateStart | undefined): Promise<Removal> {
  let found: Map<string, Uint8Array> | undefined;
  for await (const batch of readRawStreams(async () => reader, [], [plan.map((drawing) => drawing.id)])) found = batch;
  if (!found) return 'no';
  let total = 0;
  for (const { id, times, flate } of plan) {
    const raw = found.get(id);
    if (!raw) return 'no';
    const room = Math.floor((pruneBudget - total) / times);
    let size = raw.length;
    if (flate) {
      if (start === undefined) return 'no';
      size = 0;
      // A decompressor failure is thrown and answered `no` by `pruneMode`: Chromium's refuses some damaged data only
      // after giving its output, so what came out before is never trusted as the whole drawing.
      const ended = await unpack(start, raw, (chunk) => (size += chunk.byteLength) <= room);
      if (!ended) return 'no';
    }
    if (size > room) return 'no';
    total += size * times;
  }
  return 'auto';
}
