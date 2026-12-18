// Extract images: the pictures the pages of one PDF draw, each once, in page order, as JPG or PNG files holding the
// stored picture data, never redrawn, scaled or turned (add-extract-images; the owner's decisions B1 to B5 of
// 1 Dec 2026).
//
// Which pictures (B4, design decision 3): each page's drawing instructions are read by the strict content reader
// (content.ts) with an editor for `Do` alone that makes no edit; each name is looked up in the /XObject dictionary the
// stream runs with; a picture is listed, and a form is read in the next round with its own resources, or its drawer's
// when it has none. The unit of work is a (stream, /XObject dictionary) pair, read once; every pair is charged its
// stream's decoded bytes, a fixed cost and a cost for every name it resolves, against the job's work budget. Where a
// drawing cannot be read with certainty (doubt, not decoded, too large, a name its resources do not hold, forms deeper
// than 32, past a million pairs, or past four million names stored by all pairs), every picture its resources list is
// given instead, in name order, with forms listed there walked by their resources only. Masks, stored thumbnails,
// annotation appearances, patterns, Type 3 fonts and inline pictures are not followed.
//
// How each is written (decisions 4 to 8): JPGs rebuilt from the parts needed to draw them (B3, picture.ts's
// `jpegForPdf`); pictures stored without loss, fax scans and image masks as PNGs without loss (png.ts). Kinds a JPG
// or PNG cannot hold as stored, and very large pictures (B2, B5), are left out.
//
// Limits (decision 9): one work count, never given back, of the drawing bytes decoded and every planned picture's
// unpacking and packing, checked before any picture data is read; past it, `OutputTooLarge()`. A plan past one zip's
// files stops before reading. What is given stops at 256 MiB (`OutputTooLarge(maxPictureBytes)`). The PDF is only read.
// Errors are fixed sentences; nothing of the file goes into one.

import { decodeContent, editContent, nameValue, type Editor, type Place, type Spend } from '../content';
import type { CcittMode } from '../ccitt';
import { inspectPdf } from '../inspect';
import { readPages } from '../pages';
import { jpegForPdf, walkJpeg } from '../picture';
import { faxPng, paletteBytes, PngTooLarge, rowBytesOf, rowsPng, storedPng, type PngShape } from '../png';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { isDict, isRef, rawBatches, readRawStreams, type Dict, type ObjectEntry } from '../qpdf-json';
import type { Engine, EngineModule, EngineTools, Inspector } from '../types';
import { inflatePrefix, type Fflate } from '../zlib';
import { packWeight, pixelBudget, workBudget } from '../../widget/budget';
import { OutputTooLarge, outputTally, TooBigForZip, zipMaxFiles } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate'] };

export const inspect: Inspector = inspectPdf;

type Options = { passwords?: unknown };

/** A library from the tools the worker or a test gives. This engine's own private copy (design, "Left for later"). */
async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/** The fixed cost of reading one (stream, /XObject dictionary) pair, beyond its decoded bytes. */
export const pairCost = 4 * 1024;
/** The most pairs read; past it, every page and form not yet read is found from its resource list. */
export const maxPairs = 1_000_000;
/**
 * The work charged for every name a pair resolves, beyond its decoded bytes: each name is one lookup and, when new to
 * the pair, one stored entry (stage 2 security: names × pairs grew memory and time uncharged).
 */
export const eventCost = 64;
/**
 * The most names all pairs together may store; a pair that would pass it is found from its resource list instead
 * ('too-many'). The stored entries are numbers, about 32 MB at the limit, whatever the names × pairs. While one
 * stream is read its distinct names are held as strings, at most the room left (`doEditor`), so up to this many at
 * once: measured at round 2 stage 2, one 64 MiB stream of 6.5 million distinct names stops at 4 million held,
 * 13.1 s and 0.64 GB peak in Node (0.27 GB for the same stream of 1,000 repeated names).
 */
export const maxEvents = 4_000_000;
/** The deepest forms are followed by drawing; deeper ones are found from their resource lists. */
export const maxRounds = 32;
/**
 * How many streams one qpdf reads raw at once; the ids go in an argument file. Planned as 2,000; raised at task 3.3,
 * because every batch is a fresh qpdf that reads the whole file again: 124,000 tiny drawing streams took 254 s in
 * batches of 2,000 and 141 s in batches of 20,000 (one a round).
 */
export const batchIds = 20_000;
/** The fixed cost of every row a planned picture has, whatever its width. */
export const rowCost = 64;
/** The most scans a JPG may have; more is left out as hostile (owner question N15, the agent's choice). */
export const maxJpegScans = 1000;
/** The longest side a picture may have (owner decision B5). */
export const maxSide = 65_535;
/**
 * The most this tool gives in one job. Planned as PDF to JPG's 1 GiB; lowered at task 3.3, because the outputs and
 * the zip made from them are held together (1 GiB would be over 2 GB at once), and a 106 MB file of scans already
 * peaks at 0.92 GB in Node. Owner question N7.
 */
export const maxPictureBytes = 256 * 1024 * 1024;

/** The limits a job keeps to; tests pass small ones. `onScan` hears what the drawing scan found (tests only). */
export type ExtractLimits = {
  work: number;
  maxOutput: number;
  maxPairs: number;
  maxRounds: number;
  batchIds: number;
  /** The most names stored by all pairs together (`maxEvents`); tests pass small ones. */
  maxEvents?: number;
  onScan?: (scan: ScanStats) => void;
  /** Hears each planned picture by id as it is written, with its file or undefined when left out (tests only). */
  onWritten?: (id: string, bytes: Uint8Array | undefined) => void;
};

const defaults: ExtractLimits = { work: workBudget, maxOutput: maxPictureBytes, maxPairs, maxRounds, batchIds };

/** What the drawing scan found: pairs read, drawings found from their resource lists and why, names not resolved, names stored. */
export type ScanStats = {
  pairs: number;
  rounds: number;
  fallbacks: Record<FallbackReason, number>;
  unresolved: number;
  pictures: number;
  events: number;
  /** The most distinct names one stream's reading held at once (round 2 stage 2 security). */
  heldNames: number;
};
export type FallbackReason = 'doubt' | 'not-decoded' | 'too-large' | 'not-read' | 'unknown-name' | 'too-deep' | 'too-many';

/** One work count, never given back; past the budget, `OutputTooLarge()` (decision 9). */
export class WorkCount {
  used = 0;
  constructor(readonly budget: number) {}
  readonly spend: Spend = (bytes) => {
    this.used += bytes;
    if (this.used > this.budget) throw new OutputTooLarge();
  };
}

// ---------------------------------------------------------------------------
// The objects, as qpdf's JSON gave them.

type Objects = ReadonlyMap<string, ObjectEntry>;

/** One reference followed to a direct value (a stream gives its dictionary). */
function resolverFor(objects: Objects) {
  const value = (v: unknown): unknown => {
    if (!isRef(v)) return v;
    const entry = objects.get(v);
    return entry && 'value' in entry ? entry.value : undefined;
  };
  const any = (v: unknown): unknown => {
    if (!isRef(v)) return v;
    const entry = objects.get(v);
    if (!entry) return undefined;
    return 'value' in entry ? entry.value : entry.stream.dict;
  };
  const stream = (v: unknown): Dict | undefined => {
    if (!isRef(v)) return undefined;
    const entry = objects.get(v);
    return entry && 'stream' in entry ? entry.stream.dict : undefined;
  };
  return { value, any, stream };
}

// ---------------------------------------------------------------------------
// Finding drawn pictures (decision 3).

/** The page and form drawings to read: each page's content streams with its /XObject dictionary. */
export type ScanPage = { contents: readonly string[]; xobjects: Dict | undefined };

/** Reads raw data of streams in batches (`readRawStreams` on a fresh qpdf, or a test's own). */
export type RawReader = (batches: string[][]) => AsyncIterable<Map<string, Uint8Array>>;

const strictness: Record<Place, number> = { 'not-last': 2, last: 1, alone: 0 };

type Node = {
  /** The drawing stream, or undefined for a resource-list walk of `xobjects`. */
  stream?: string;
  xobjects: Dict | undefined;
  place: Place;
  /** Pictures (index ≥ 0) and nodes (−index − 1) in first-drawn order; null until read. */
  events: number[] | null;
};

/**
 * The `Do`-only editor: records each name once, in first-drawn order, and makes no edit. It holds at most `room`
 * names: the next new name sets `full` and stops the read as in doubt, so a stream of millions of distinct names is
 * never held whole (round 2 stage 2 security: 6.5 million names in one stream took 21.6 s at 0.81 GB).
 */
function doEditor(names: string[], room: number, state: { full: boolean }): Editor {
  const seen = new Set<string>();
  return {
    operators: new Set(['Do']),
    edit(_operator, run, data) {
      const last = run.last[run.last.length - 1];
      if (run.count !== 1 || !last || last.kind !== 'name') return 'doubt';
      const name = nameValue(data, last);
      if (name === undefined) return 'doubt';
      if (!seen.has(name)) {
        if (names.length >= room) {
          state.full = true;
          return 'doubt';
        }
        seen.add(name);
        names.push(name);
      }
      return null;
    },
  };
}

/**
 * The picture objects the pages draw, each once, in page order and, within a page, in the order first drawn; with
 * what the scan found. Bounded by the work count: every pair is charged its decoded bytes and `pairCost`.
 */
export async function findDrawn(
  pages: readonly ScanPage[],
  objects: Objects,
  readRaw: RawReader,
  Inflate: Fflate['Inflate'],
  work: WorkCount,
  limits: Pick<ExtractLimits, 'maxPairs' | 'maxRounds' | 'batchIds' | 'maxEvents'> = defaults,
): Promise<{ pictures: string[]; stats: ScanStats }> {
  const resolve = resolverFor(objects);
  const stats: ScanStats = {
    pairs: 0,
    rounds: 0,
    fallbacks: { doubt: 0, 'not-decoded': 0, 'too-large': 0, 'not-read': 0, 'unknown-name': 0, 'too-deep': 0, 'too-many': 0 },
    unresolved: 0,
    pictures: 0,
    events: 0,
    heldNames: 0,
  };
  const nodes: Node[] = [];
  const eventLimit = limits.maxEvents ?? maxEvents;
  let storedEvents = 0;
  const pictureIds: string[] = [];
  const pictureIndex = new Map<string, number>();
  const dictIds = new Map<Dict, number>();
  const dictKey = (dict: Dict | undefined) => {
    if (!dict) return -1;
    let key = dictIds.get(dict);
    if (key === undefined) {
      key = dictIds.size;
      dictIds.set(dict, key);
    }
    return key;
  };
  const pairs = new Map<string, number>();
  const walks = new Map<number, number>();
  const pictureOf = (id: string) => {
    let index = pictureIndex.get(id);
    if (index === undefined) {
      index = pictureIds.length;
      pictureIds.push(id);
      pictureIndex.set(id, index);
    }
    return index;
  };

  /** What an /XObject entry is: a picture, a form with the /XObject dictionary it runs with, or nothing to follow. */
  const entryOf = (value: unknown, drawer: Dict | undefined): { picture: string } | { form: string; xobjects: Dict | undefined } | undefined => {
    const dict = resolve.stream(value);
    if (!dict) return undefined;
    const id = value as string;
    if (dict['/Subtype'] === '/Image') return { picture: id };
    if (dict['/Subtype'] !== '/Form') return undefined;
    if (!Object.hasOwn(dict, '/Resources')) return { form: id, xobjects: drawer };
    const own = resolve.value(dict['/Resources']);
    const xobjects = isDict(own) ? resolve.value(own['/XObject']) : undefined;
    return { form: id, xobjects: isDict(xobjects) ? xobjects : undefined };
  };

  /** The resource-list walk of one /XObject dictionary, made once; forms listed there walked the same way. */
  const walkFor = (xobjects: Dict | undefined): number => {
    const key = dictKey(xobjects);
    const known = walks.get(key);
    if (known !== undefined) return known;
    const first = nodes.length;
    walks.set(key, first);
    nodes.push({ xobjects, place: 'alone', events: null });
    // An explicit stack: each /XObject dictionary is entered once, whatever the sharing or loops.
    const stack = [first];
    while (stack.length > 0) {
      const node = nodes[stack.pop()!]!;
      const events: number[] = [];
      const dict = node.xobjects;
      if (dict) {
        const seen = new Set<number>();
        for (const name of Object.keys(dict).sort()) {
          const entry = entryOf(dict[name], dict);
          if (!entry) continue;
          if ('picture' in entry) {
            const index = pictureOf(entry.picture);
            if (!seen.has(index)) {
              seen.add(index);
              events.push(index);
            }
            continue;
          }
          if (entry.xobjects === dict) continue;
          const childKey = dictKey(entry.xobjects);
          let child = walks.get(childKey);
          if (child === undefined) {
            child = nodes.length;
            walks.set(childKey, child);
            nodes.push({ xobjects: entry.xobjects, place: 'alone', events: null });
            stack.push(child);
          }
          events.push(-child - 1);
        }
      }
      node.events = events;
    }
    return first;
  };

  const fallBack = (node: Node, reason: FallbackReason) => {
    stats.fallbacks[reason]++;
    node.events = [-walkFor(node.xobjects) - 1];
  };

  /** The node of a (stream, /XObject dictionary) pair, made once; new ones join `next`. */
  const pairFor = (stream: string, xobjects: Dict | undefined, place: Place, next: number[]): number => {
    const key = `${stream}|${dictKey(xobjects)}`;
    const known = pairs.get(key);
    if (known !== undefined) {
      const node = nodes[known]!;
      if (strictness[place] > strictness[node.place]) node.place = place;
      return known;
    }
    const index = nodes.length;
    pairs.set(key, index);
    nodes.push({ stream, xobjects, place, events: null });
    next.push(index);
    return index;
  };

  const pageRoots: number[][] = [];
  let round: number[] = [];
  for (const page of pages) {
    pageRoots.push(page.contents.map((id, at) => pairFor(id, page.xobjects, at < page.contents.length - 1 ? 'not-last' : 'last', round)));
  }

  const statedLength = (id: string) => {
    const length = resolve.value(resolve.stream(id)?.['/Length']);
    return typeof length === 'number' && Number.isFinite(length) && length >= 0 ? length : undefined;
  };

  for (let depth = 0; round.length > 0; depth++) {
    stats.rounds = depth + 1;
    const next: number[] = [];
    // Pairs beyond the deepest round or past the pair limit are found from their resource lists.
    if (depth > limits.maxRounds) {
      for (const index of round) fallBack(nodes[index]!, 'too-deep');
      break;
    }
    const byStream = new Map<string, number[]>();
    for (const index of round) {
      const stream = nodes[index]!.stream!;
      const list = byStream.get(stream);
      if (list) list.push(index);
      else byStream.set(stream, [index]);
    }
    const batches = rawBatches(
      [...byStream.keys()].map((id) => ({ id, length: statedLength(id) })),
      undefined,
      limits.batchIds,
    );
    let batchAt = 0;
    for await (const batch of readRaw(batches)) {
      for (const id of batches[batchAt++] ?? []) {
        const list = byStream.get(id)!;
        const raw = batch.get(id);
        batch.delete(id);
        const room = Math.max(0, limits.maxPairs - stats.pairs);
        const reading = list.slice(0, room);
        for (const index of list.slice(room)) fallBack(nodes[index]!, 'too-many');
        if (reading.length === 0) continue;
        stats.pairs += reading.length;
        work.spend(pairCost * reading.length);
        if (!raw) {
          for (const index of reading) fallBack(nodes[index]!, 'not-read');
          continue;
        }
        const decoded = decodeContent(raw, resolve.stream(id)!, resolve.value, Inflate, work.spend);
        if (decoded.kind !== 'decoded') {
          // Raw data that came but could not be decoded is charged its bytes, once for the stream (stage 2).
          work.spend(raw.length);
          for (const index of reading) fallBack(nodes[index]!, decoded.kind);
          continue;
        }
        // One decode serves every pair of this stream, but each pair after the first is charged its bytes again.
        work.spend(decoded.data.length * (reading.length - 1));
        const place = reading.reduce<Place>((strictest, index) => (strictness[nodes[index]!.place] > strictness[strictest] ? nodes[index]!.place : strictest), 'alone');
        const names: string[] = [];
        // No pair may store more names than the room left, so none are held past it.
        const full = { full: false };
        const read = editContent(decoded.data, doEditor(names, eventLimit - storedEvents, full), place, work.spend);
        stats.heldNames = Math.max(stats.heldNames, names.length);
        if (full.full) {
          for (const index of reading) fallBack(nodes[index]!, 'too-many');
          continue;
        }
        if (read.kind !== 'unchanged') {
          for (const index of reading) fallBack(nodes[index]!, 'doubt');
          continue;
        }
        for (const index of reading) {
          const node = nodes[index]!;
          // Every pair pays for each name it resolves before any is stored, and past the store's limit is found
          // from its resource list instead (once per /XObject dictionary, linear in the file).
          if (storedEvents + names.length > eventLimit) {
            fallBack(node, 'too-many');
            continue;
          }
          work.spend(names.length * eventCost);
          storedEvents += names.length;
          stats.events = storedEvents;
          const events: number[] = [];
          const seen = new Set<number>();
          let unknown = false;
          for (const name of names) {
            if (!node.xobjects || !Object.hasOwn(node.xobjects, name)) {
              stats.unresolved++;
              unknown = true;
              continue;
            }
            const entry = entryOf(node.xobjects[name], node.xobjects);
            if (!entry) continue;
            const event = 'picture' in entry ? pictureOf(entry.picture) : -pairFor(entry.form, entry.xobjects, 'alone', next) - 1;
            if (!seen.has(event)) {
              seen.add(event);
              events.push(event);
            }
          }
          if (unknown) fallBack(node, 'unknown-name');
          else node.events = events;
        }
      }
    }
    // Streams in a batch qpdf could not read gave no data.
    for (const index of round) if (nodes[index]!.events === null) fallBack(nodes[index]!, 'not-read');
    round = next;
  }

  // In page order: each page's drawings, and what they draw at their place, each node and picture once.
  const visited = new Uint8Array(nodes.length);
  const given = new Uint8Array(pictureIds.length);
  const pictures: string[] = [];
  const stack: { node: number; at: number }[] = [];
  for (const roots of pageRoots) {
    for (const root of roots) {
      if (visited[root]) continue;
      visited[root] = 1;
      stack.push({ node: root, at: 0 });
      while (stack.length > 0) {
        const top = stack[stack.length - 1]!;
        const events = nodes[top.node]!.events ?? [];
        if (top.at >= events.length) {
          stack.pop();
          continue;
        }
        const event = events[top.at++]!;
        if (event >= 0) {
          if (!given[event]) {
            given[event] = 1;
            pictures.push(pictureIds[event]!);
          }
        } else {
          const child = -event - 1;
          if (!visited[child]) {
            visited[child] = 1;
            stack.push({ node: child, at: 0 });
          }
        }
      }
    }
  }
  stats.pictures = pictures.length;
  return { pictures, stats };
}

// ---------------------------------------------------------------------------
// What each picture becomes (decision 4).

/** A palette's lookup: a stream, or the bytes of a string qpdf wrote as hex (`b:`). */
type Lookup = { stream: string } | { bytes: Uint8Array };

export type Planned =
  | { id: string; kind: 'jpeg'; width: number; height: number; length: number; colours: 1 | 3 | 4; inverted: boolean }
  | { id: string; kind: 'png-stored' | 'png-rows'; shape: PngShape; length: number; predicted: boolean; invert: boolean; palette?: { lookup: Lookup; hival: number; base: 1 | 3 } }
  | { id: string; kind: 'fax'; length: number; width: number; height: number; mode: CcittMode; blackIs1: boolean; invert: boolean; endOfBlock: boolean };

/** Why a picture is left out: very large (B5), or a kind this tool does not copy out. */
export type LeftOut = { left: 'large' | 'kind' };

type Colours = { kind: 'grey' } | { kind: 'rgb' } | { kind: 'cmyk' } | { kind: 'palette'; base: 1 | 3; hival: number; lookup: Lookup };

/**
 * A qpdf JSON string's bytes, only when qpdf wrote it as hex (`b:`). A string qpdf wrote as text (`u:`) is not taken:
 * its text is not its bytes (qpdf drops a byte-order mark and turns UTF-16 into text, so `<FEFF004100420043>` and
 * `(ABC)` are both "u:ABC"), so a palette whose lookup qpdf wrote that way is left out (stored in other unusual ways;
 * stage 2 code review: such a lookup passed the length check and gave the wrong colours).
 */
export function stringBytes(value: unknown): Uint8Array | undefined {
  if (typeof value !== 'string' || !value.startsWith('b:')) return undefined;
  const hex = value.slice(2);
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return undefined;
  const bytes = new Uint8Array(hex.length / 2);
  for (let at = 0; at < bytes.length; at++) bytes[at] = parseInt(hex.slice(2 * at, 2 * at + 2), 16);
  return bytes;
}

function coloursOf(value: unknown, resolve: ReturnType<typeof resolverFor>, indexedAllowed: boolean): Colours | undefined {
  const space = resolve.value(value);
  if (space === '/DeviceGray') return { kind: 'grey' };
  if (space === '/DeviceRGB') return { kind: 'rgb' };
  if (space === '/DeviceCMYK') return { kind: 'cmyk' };
  if (!Array.isArray(space) || space.length < 1) return undefined;
  const family = space[0];
  if ((family === '/CalGray' || family === '/CalRGB') && space.length === 2 && isDict(resolve.value(space[1]))) return { kind: family === '/CalGray' ? 'grey' : 'rgb' };
  if (family === '/ICCBased' && space.length === 2) {
    const n = resolve.value(resolve.stream(space[1])?.['/N']);
    if (n === 1) return { kind: 'grey' };
    if (n === 3) return { kind: 'rgb' };
    if (n === 4) return { kind: 'cmyk' };
    return undefined;
  }
  if (family === '/Indexed' && indexedAllowed && space.length === 4) {
    const base = coloursOf(space[1], resolve, false);
    if (!base || (base.kind !== 'grey' && base.kind !== 'rgb')) return undefined;
    const hival = resolve.value(space[2]);
    if (typeof hival !== 'number' || !Number.isInteger(hival) || hival < 0 || hival > 255) return undefined;
    let lookup: Lookup | undefined;
    if (resolve.stream(space[3])) lookup = { stream: space[3] as string };
    else {
      const value = resolve.value(space[3]);
      const bytes = stringBytes(value);
      if (bytes) lookup = { bytes };
    }
    if (!lookup) return undefined;
    return { kind: 'palette', base: base.kind === 'grey' ? 1 : 3, hival, lookup };
  }
  return undefined;
}

/** A filter given as a name or a one-element array, resolved one level. */
function filterOf(dict: Dict, resolve: ReturnType<typeof resolverFor>): string | undefined | null {
  if (!Object.hasOwn(dict, '/Filter')) return null;
  const filter = resolve.value(dict['/Filter']);
  if (typeof filter === 'string') return filter;
  if (Array.isArray(filter) && filter.length === 1) {
    const only = resolve.value(filter[0]);
    return typeof only === 'string' ? only : undefined;
  }
  return undefined;
}

/** /DecodeParms as one dictionary, resolved one level (a one-element array taken); null when absent. */
function parmsOf(dict: Dict, resolve: ReturnType<typeof resolverFor>): Dict | undefined | null {
  if (!Object.hasOwn(dict, '/DecodeParms')) return null;
  let parms = resolve.value(dict['/DecodeParms']);
  if (Array.isArray(parms)) {
    if (parms.length !== 1) return undefined;
    parms = resolve.value(parms[0]);
  }
  if (parms === null) return null;
  return isDict(parms) ? parms : undefined;
}

/** A /Decode array: the default (or absent), exactly inverted for every colour, or something else. */
function decodeOf(dict: Dict, resolve: ReturnType<typeof resolverFor>, colours: number): 'default' | 'inverted' | undefined {
  if (!Object.hasOwn(dict, '/Decode')) return 'default';
  const decode = resolve.value(dict['/Decode']);
  if (decode === null) return 'default';
  if (!Array.isArray(decode) || decode.length !== 2 * colours) return undefined;
  const values = decode.map((each) => resolve.value(each));
  if (values.every((each, at) => each === (at % 2 === 0 ? 0 : 1))) return 'default';
  if (values.every((each, at) => each === (at % 2 === 0 ? 1 : 0))) return 'inverted';
  return undefined;
}

/** A palette picture's /Decode: absent, or exactly [0 2^bits − 1]; a palette is never inverted. */
function paletteDecodeOf(dict: Dict, resolve: ReturnType<typeof resolverFor>, bits: number): 'default' | undefined {
  if (!Object.hasOwn(dict, '/Decode')) return 'default';
  const decode = resolve.value(dict['/Decode']);
  if (decode === null) return 'default';
  if (!Array.isArray(decode) || decode.length !== 2) return undefined;
  return resolve.value(decode[0]) === 0 && resolve.value(decode[1]) === 2 ** bits - 1 ? 'default' : undefined;
}

const integer = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/** What a picture becomes, from its dictionary alone, or why it is left out (decision 4). */
export function kindOf(id: string, dict: Dict, objects: Objects): Planned | LeftOut {
  const resolve = resolverFor(objects);
  const kind: LeftOut = { left: 'kind' };
  const width = resolve.value(dict['/Width']);
  const height = resolve.value(dict['/Height']);
  if (!integer(width) || !integer(height) || width < 1 || height < 1) return kind;
  if (width > maxSide || height > maxSide || width * height > pixelBudget) return { left: 'large' };
  const length = resolve.value(dict['/Length']);
  const stated = typeof length === 'number' && Number.isFinite(length) && length >= 0 ? length : 0;
  const filter = filterOf(dict, resolve);
  if (filter !== '/DCTDecode' && filter !== '/FlateDecode' && filter !== '/CCITTFaxDecode') return kind;
  const parms = parmsOf(dict, resolve);
  if (parms === undefined) return kind;
  const bitsValue = resolve.value(dict['/BitsPerComponent']);
  const mask = resolve.value(dict['/ImageMask']) === true;

  let colours: Colours;
  let bits: number;
  if (mask) {
    if (Object.hasOwn(dict, '/BitsPerComponent') && bitsValue !== 1) return kind;
    colours = { kind: 'grey' };
    bits = 1;
  } else {
    const found = coloursOf(dict['/ColorSpace'], resolve, true);
    if (!found || !integer(bitsValue)) return kind;
    colours = found;
    bits = bitsValue;
  }
  const count = colours.kind === 'grey' || colours.kind === 'palette' ? 1 : colours.kind === 'rgb' ? 3 : 4;
  const decode = colours.kind === 'palette' ? paletteDecodeOf(dict, resolve, bits) : decodeOf(dict, resolve, count);
  if (decode === undefined) return kind;

  if (filter === '/DCTDecode') {
    if (mask || parms !== null || bits !== 8 || colours.kind === 'palette') return kind;
    if (colours.kind !== 'cmyk' && decode !== 'default') return kind;
    return { id, kind: 'jpeg', width, height, length: stated, colours: count as 1 | 3 | 4, inverted: decode === 'inverted' };
  }

  if (filter === '/CCITTFaxDecode') {
    if (bits !== 1 || colours.kind !== 'grey') return kind;
    const p = parms ?? {};
    const allowed = new Set(['/K', '/Columns', '/Rows', '/BlackIs1', '/EndOfBlock', '/EndOfLine', '/DamagedRowsBeforeError', '/EncodedByteAlign']);
    if (Object.keys(p).some((key) => !allowed.has(key))) return kind;
    const value = (key: string, fallback: unknown) => (Object.hasOwn(p, key) ? resolve.value(p[key]) : fallback);
    const k = value('/K', 0);
    const columns = value('/Columns', 1728);
    const rows = value('/Rows', undefined);
    const blackIs1 = value('/BlackIs1', false);
    const endOfBlock = value('/EndOfBlock', true);
    const endOfLine = value('/EndOfLine', false);
    const aligned = value('/EncodedByteAlign', false);
    const damaged = value('/DamagedRowsBeforeError', 0);
    if (!integer(k) || columns !== width || (rows !== undefined && rows !== height)) return kind;
    if (typeof blackIs1 !== 'boolean' || typeof endOfBlock !== 'boolean' || typeof endOfLine !== 'boolean' || aligned !== false || !integer(damaged)) return kind;
    const mode: CcittMode = k < 0 ? { kind: 't6' } : k === 0 ? { kind: 't4' } : { kind: 't4', twoD: true };
    return { id, kind: 'fax', length: stated, width, height, mode, blackIs1, invert: decode === 'inverted', endOfBlock };
  }

  // Stored without loss.
  if (colours.kind === 'cmyk') return kind;
  const allowedBits = colours.kind === 'grey' ? [1, 2, 4, 8, 16] : colours.kind === 'rgb' ? [8, 16] : [1, 2, 4, 8];
  if (!allowedBits.includes(bits)) return kind;
  let predicted = false;
  if (parms !== null) {
    if (Object.keys(parms).some((key) => !['/Predictor', '/Colors', '/BitsPerComponent', '/Columns'].includes(key))) return kind;
    const predictor = Object.hasOwn(parms, '/Predictor') ? resolve.value(parms['/Predictor']) : 1;
    if (predictor !== 1) {
      if (!integer(predictor) || predictor < 10 || predictor > 15) return kind;
      const colors = Object.hasOwn(parms, '/Colors') ? resolve.value(parms['/Colors']) : 1;
      const bpc = Object.hasOwn(parms, '/BitsPerComponent') ? resolve.value(parms['/BitsPerComponent']) : 8;
      const columns = Object.hasOwn(parms, '/Columns') ? resolve.value(parms['/Columns']) : 1;
      if (colors !== count || bpc !== bits || columns !== width) return kind;
      predicted = true;
    }
  }
  const shape: PngShape = { width, height, depth: bits as PngShape['depth'], colour: colours.kind };
  const invert = decode === 'inverted';
  const palette = colours.kind === 'palette' ? { palette: { lookup: colours.lookup, hival: colours.hival, base: colours.base } } : {};
  return { id, kind: predicted && !invert ? 'png-stored' : 'png-rows', shape, length: stated, predicted, invert, ...palette };
}

/**
 * The work a planned picture is charged before any of its data is read (decision 5), with what the PNG writer packs
 * (each row and its filter byte) at `packWeight` a byte (bound-fflate-packing).
 */
export function planCharge(planned: Planned): number {
  if (planned.kind === 'jpeg') return planned.length;
  if (planned.kind === 'fax') {
    const line = (Math.ceil(planned.width / 8) + 1) * planned.height;
    return (2 + packWeight) * line + rowCost * planned.height + planned.length;
  }
  const line = (rowBytesOf(planned.shape) + 1) * planned.shape.height;
  return ((planned.kind === 'png-stored' ? 3 : 2) + packWeight) * line + rowCost * planned.shape.height;
}

// ---------------------------------------------------------------------------
// Writing each picture (decisions 6 to 8).

/** A JPG with the same picture data, rebuilt from the parts needed to draw it; undefined when it is left out (decision 6). */
export function writeJpeg(raw: Uint8Array, planned: Extract<Planned, { kind: 'jpeg' }>): Uint8Array | undefined {
  const walk = walkJpeg(raw);
  if (walk.kind !== 'ok') return undefined;
  const { frame } = walk;
  if (frame.precision !== 8 || frame.width !== planned.width || frame.height !== planned.height || frame.components !== planned.colours) return undefined;
  let scans = 0;
  for (const segment of walk.segments) if (segment.marker === 0xda) scans++;
  if (scans > maxJpegScans) return undefined;
  const rebuilt = jpegForPdf(raw);
  if (!rebuilt) return undefined;
  // Viewers read a CMYK JPG with an Adobe segment as inverted and one without as not.
  if (planned.colours === 4 ? rebuilt.adobe !== planned.inverted : planned.inverted) return undefined;
  return rebuilt.bytes;
}

/**
 * A palette lookup's bytes from a stream: as stored, or a lone Flate unpacked, up to `needed` bytes (the most any
 * picture sharing it needs); fewer when the stream holds fewer, so `paletteBytes` judges each picture by its own
 * need (stage 2: pictures with different `hival` sharing one lookup). Undefined for any other filter or damage.
 */
function lookupFromStream(raw: Uint8Array, dict: Dict, resolve: ReturnType<typeof resolverFor>, needed: number, fflate: Fflate): Uint8Array | undefined {
  if (Object.hasOwn(dict, '/DecodeParms') || Object.hasOwn(dict, '/DP') || Object.hasOwn(dict, '/F')) return undefined;
  const filter = filterOf(dict, resolve);
  if (filter === null) return raw.subarray(0, Math.min(needed, raw.length));
  if (filter !== '/FlateDecode') return undefined;
  return inflatePrefix(raw, fflate.Inflate, needed, { partial: true });
}

// ---------------------------------------------------------------------------
// The job (decision 2).

export function extractWith(limits: ExtractLimits): Engine<Options> {
  return async ([file], options, onProgress, tools) => {
    if (!file) throw new Error('Extract images was given no file.');
    onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    const work = new WorkCount(limits.work);
    const { plain } = await plainCopy(tools, file, passwordFrom(options));
    let read: Awaited<ReturnType<typeof readPages>>;
    try {
      read = await readPages(tools, plain, { objects: true });
    } catch {
      throw new OutputTooLarge();
    }
    const objects = read.objects!;
    const fflate = await need<Fflate>(tools, 'fflate');
    const readRaw: RawReader = (batches) => readRawStreams(() => freshQpdf(tools, plain), [], batches);
    const { pictures, stats } = await findDrawn(read.pages, objects, readRaw, fflate.Inflate, work, limits);
    limits.onScan?.(stats);
    const resolve = resolverFor(objects);

    const plan: Planned[] = [];
    for (const id of pictures) {
      const dict = resolve.stream(id);
      if (!dict) continue;
      const kind = kindOf(id, dict, objects);
      if (!('left' in kind)) plan.push(kind);
    }
    // Before any picture data: the count against one zip, and the whole plan against the work count.
    if (plan.length > zipMaxFiles) throw new TooBigForZip('files');
    work.spend(plan.reduce((sum, planned) => sum + planCharge(planned), 0));
    if (plan.length === 0) return [];

    // Palettes first, in their own batches, each at most 768 bytes, kept by id (decision 8).
    const lookups = new Map<string, Uint8Array>();
    const lookupStreams = new Map<string, number>();
    for (const planned of plan) {
      if (planned.kind !== 'png-stored' && planned.kind !== 'png-rows') continue;
      const lookup = planned.palette?.lookup;
      if (lookup && 'stream' in lookup) {
        const needed = (planned.palette!.hival + 1) * planned.palette!.base;
        lookupStreams.set(lookup.stream, Math.max(lookupStreams.get(lookup.stream) ?? 0, needed));
      }
    }
    const lengthOf = (id: string) => {
      const length = resolve.value(resolve.stream(id)?.['/Length']);
      return typeof length === 'number' && Number.isFinite(length) && length >= 0 ? length : undefined;
    };
    if (lookupStreams.size > 0) {
      const batches = rawBatches([...lookupStreams.keys()].map((id) => ({ id, length: lengthOf(id) })), undefined, limits.batchIds);
      for await (const batch of readRaw(batches)) {
        for (const [id, raw] of batch) {
          const bytes = lookupFromStream(raw, resolve.stream(id)!, resolve, lookupStreams.get(id)!, fflate);
          if (bytes) lookups.set(id, bytes.slice());
        }
      }
    }

    const tally = outputTally(plan.length);
    const outputs: Uint8Array[] = [];
    let given = 0;
    let done = 0;
    const planById = new Map(plan.map((planned) => [planned.id, planned]));
    const batches = rawBatches(plan.map((planned) => ({ id: planned.id, length: lengthOf(planned.id) })), undefined, limits.batchIds);
    let batchAt = 0;
    for await (const batch of readRaw(batches)) {
      for (const id of batches[batchAt++] ?? []) {
        const planned = planById.get(id)!;
        onProgress({ stage: 'working', unit: 'picture', done, total: plan.length });
        done++;
        const raw = batch.get(id);
        batch.delete(id);
        if (!raw) {
          limits.onWritten?.(id, undefined);
          continue;
        }
        // Raw data longer than stated is charged its extra bytes.
        if (raw.length > planned.length) work.spend(raw.length - planned.length);
        let bytes: Uint8Array | undefined;
        // A PNG stops as soon as it would pass what the job may still give (stage 2, security).
        const room = limits.maxOutput - given;
        try {
          if (planned.kind === 'jpeg') bytes = writeJpeg(raw, planned);
          else if (planned.kind === 'fax') bytes = faxPng(raw, planned, fflate, room);
          else {
            let shape = planned.shape;
            if (planned.palette) {
              const { lookup, hival, base } = planned.palette;
              const source = 'bytes' in lookup ? lookup.bytes : lookups.get(lookup.stream);
              const palette = source ? paletteBytes(source, hival, base, shape.depth as 1 | 2 | 4 | 8) : undefined;
              if (!palette) {
                limits.onWritten?.(id, undefined);
                continue;
              }
              shape = { ...shape, palette };
            }
            bytes = planned.kind === 'png-stored' ? storedPng(raw, shape, fflate, room) : rowsPng(raw, { ...shape, predicted: planned.predicted, invert: planned.invert }, fflate, room);
          }
        } catch (error) {
          if (error instanceof PngTooLarge) throw new OutputTooLarge(limits.maxOutput);
          throw error;
        }
        limits.onWritten?.(id, bytes);
        if (!bytes) continue;
        tally.add(bytes.length);
        given += bytes.length;
        if (given > limits.maxOutput) throw new OutputTooLarge(limits.maxOutput);
        outputs.push(bytes);
      }
    }
    onProgress({ stage: 'working', unit: 'picture', done: plan.length, total: plan.length });
    return outputs;
  };
}

export const run: Engine<Options> = extractWith(defaults);
