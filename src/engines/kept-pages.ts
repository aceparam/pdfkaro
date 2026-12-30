// Which parts of a PDF may stay when some of its pages are replaced (Redact PDF; add-picture-tools, design decision 2).
//
// A file with one page replaced can still hold that page's words in many other places: a picture the page drew, listed
// in resources other pages share; a field's value; a comment; a bookmark; a document tag; the page tree's own settings.
// So nothing is taken away from the old file here. The new file is planned the other way round: from an empty document,
// each kept page is written with a fixed list of keys, its resources cut to the names its own drawing uses, and only
// what those reach is kept, each object cleaned the same way. Whatever is not reached is not in the new file, as qpdf
// writes only what the trailer reaches. A kept page's fields and comments are drawn into the page from their stored
// drawing; its web links stay links.
//
// A page this file cannot read with certainty (drawing instructions in doubt, an unusual annotation, a limit reached) is
// given back as `unsure`: the caller turns it into a picture too, which holds nothing of the old page.
//
// Pure: it reads qpdf's JSON as already parsed. No recursion follows references; every object is cleaned once.

import { decodeContent, editContent, nameValue, type Editor, type Spend } from './content';
import { pdfNumber, type PageRead } from './pages';
import { isDict, isRef, rawBatches, type Dict, type ObjectEntry } from './qpdf-json';
import type { Fflate } from './zlib';

export type Objects = ReadonlyMap<string, ObjectEntry>;

/** The most bytes unpacked and read while finding which names drawings use; past it, what is left is in doubt. */
export const maxNameWork = 1024 * 1024 * 1024;
/** The most names held for every drawing together. */
export const maxNames = 2_000_000;
/** The most annotations read on one page, and in the whole file. */
export const maxPageAnnotations = 1_000;
export const maxAnnotations = 100_000;
/** The most layers a file may list. */
export const maxLayers = 10_000;
/** The deepest arrays and dictionaries are followed inside one object. */
const maxDepth = 64;
/** How many streams one qpdf reads raw at once (Extract images' figure). */
const idsPerBatch = 20_000;

/** What could not be read with certainty. Holds nothing of the file. */
class Unsure extends Error {}

// ---------------------------------------------------------------------------
// The names a drawing uses.

const categories = ['/XObject', '/Font', '/ExtGState', '/ColorSpace', '/Pattern', '/Shading', '/Properties'] as const;
type Category = (typeof categories)[number];
/** The names one drawing uses, by resource category; `inline` when it may hold an inline picture, which can name a colour space. */
export type Names = { by: ReadonlyMap<Category, ReadonlySet<string>>; inline: boolean };

/** Which operand names a resource, by operator: its category, and the operand's place counted from the last. */
const naming: Readonly<Record<string, { category: Category; fromLast: number; count: number }>> = {
  Do: { category: '/XObject', fromLast: 0, count: 1 },
  Tf: { category: '/Font', fromLast: 1, count: 2 },
  gs: { category: '/ExtGState', fromLast: 0, count: 1 },
  cs: { category: '/ColorSpace', fromLast: 0, count: 1 },
  CS: { category: '/ColorSpace', fromLast: 0, count: 1 },
  sh: { category: '/Shading', fromLast: 0, count: 1 },
};
const namingOperators = new Set([...Object.keys(naming), 'scn', 'SCN', 'BDC', 'DP']);

/** The names a decoded drawing uses, or undefined when it cannot be read with certainty or holds more than `room`. Exported for the unit test. */
export function namesIn(data: Uint8Array, spend: Spend, room: number): Names | undefined {
  const by = new Map<Category, Set<string>>();
  let held = 0;
  const add = (category: Category, name: string | undefined): boolean => {
    if (name === undefined) return false;
    let set = by.get(category);
    if (!set) by.set(category, (set = new Set()));
    if (!set.has(name)) {
      if (++held > room) return false;
      set.add(name);
    }
    return true;
  };
  const editor: Editor = {
    operators: namingOperators,
    edit(operator, run, bytes) {
      const last = run.last[run.last.length - 1];
      if (operator === 'scn' || operator === 'SCN') {
        // A pattern's name comes last; without one, only numbers were given.
        if (last?.kind === 'name' && !add('/Pattern', nameValue(bytes, last))) return 'doubt';
        return null;
      }
      if (operator === 'BDC' || operator === 'DP') {
        // The second operand is a name of the resources, or a dictionary written in place.
        if (run.count !== 2 || !last) return 'doubt';
        if (last.kind === 'name' && !add('/Properties', nameValue(bytes, last))) return 'doubt';
        return null;
      }
      const rule = naming[operator]!;
      const operand = run.last[run.last.length - 1 - rule.fromLast];
      if (run.count !== rule.count || operand?.kind !== 'name') return 'doubt';
      return add(rule.category, nameValue(bytes, operand)) ? null : 'doubt';
    },
  };
  if (editContent(data, editor, 'alone', spend).kind !== 'unchanged') return undefined;
  let inline = false;
  for (let at = 0; at + 1 < data.length && !inline; at++) inline = data[at] === 0x42 && data[at + 1] === 0x49;
  return { by, inline };
}

/** Reads raw data of streams in batches (`readRawStreams` on a fresh qpdf, or a test's own). */
export type RawReader = (batches: string[][]) => AsyncIterable<Map<string, Uint8Array>>;

/** Each form's, pattern's, glyph's and kept page's names; a missing entry is in doubt. */
export type AllNames = { streams: Map<string, Names>; pages: Map<number, Names> };

export function resolverFor(objects: Objects) {
  /** A reference followed to its direct value; undefined for a stream or a missing object. */
  const value = (v: unknown): unknown => {
    const entry = follow(v);
    return isRef(v) ? (entry && 'value' in entry && !isRef(entry.value) ? entry.value : undefined) : v;
  };
  const stream = (v: unknown): Dict | undefined => {
    const entry = follow(v);
    return entry && 'stream' in entry ? entry.stream.dict : undefined;
  };
  // An object that is itself only a reference is followed too, a few steps: more is no ordinary file, and leads nowhere.
  const follow = (v: unknown) => {
    let entry = isRef(v) ? objects.get(v) : undefined;
    for (let step = 0; step < 32 && entry && 'value' in entry && isRef(entry.value); step++) entry = objects.get(entry.value);
    return entry;
  };
  return { value, stream };
}

/** The keys that say what a dictionary is. */
const kindKeys = ['/Type', '/Subtype', '/PatternType'];

/**
 * Writes what every dictionary is into it, where the file only refers to it (`/Subtype 30 0 R`, which is allowed): what
 * is kept, what lies under a box and what is refused are all decided by these keys, so none may be missed. Changes
 * `objects` in place; run once, before anything reads them.
 */
export function settleKinds(objects: Objects): void {
  const resolve = resolverFor(objects);
  const waiting: unknown[] = [];
  for (const entry of objects.values()) {
    waiting.push('stream' in entry ? entry.stream.dict : entry.value);
    while (waiting.length > 0) {
      const each = waiting.pop();
      if (Array.isArray(each)) {
        for (const item of each) if (typeof item === 'object' && item !== null) waiting.push(item);
      } else if (isDict(each)) {
        for (const key of kindKeys) {
          if (!isRef(each[key])) continue;
          // Only a name or a number is written in: a dictionary would be shared, or hold itself, and never end.
          const kind = resolve.value(each[key]);
          each[key] = typeof kind === 'string' || typeof kind === 'number' ? kind : null;
        }
        for (const key in each) if (typeof each[key] === 'object' && each[key] !== null) waiting.push(each[key]);
      }
    }
  }
}

export const isForm = (dict: Dict) => dict['/Subtype'] === '/Form';
const isType3 = (dict: Dict) => dict['/Subtype'] === '/Type3';

/**
 * The names every form, tiling pattern and glyph drawing of the file uses, and each kept page's. A page of several
 * content streams is read joined, as a reader reads it. Each drawing is read once; a joined page's streams, once for
 * each page that lists them, all counted.
 */
export async function readNames(
  pages: readonly PageRead[],
  kept: (index: number) => boolean,
  objects: Objects,
  readRaw: RawReader,
  Inflate: Fflate['Inflate'],
  limits: { work: number; names: number } = { work: maxNameWork, names: maxNames },
): Promise<AllNames> {
  const resolve = resolverFor(objects);
  const found: AllNames = { streams: new Map(), pages: new Map() };
  // What is read together: one stream, or one page's streams.
  const singles = new Set<string>();
  for (const [id, entry] of objects) {
    if ('stream' in entry) {
      if (isForm(entry.stream.dict) || entry.stream.dict['/PatternType'] === 1) singles.add(id);
    } else if (isDict(entry.value) && isType3(entry.value)) {
      const glyphs = resolve.value(entry.value['/CharProcs']);
      if (isDict(glyphs)) for (const glyph of Object.values(glyphs)) if (isRef(glyph)) singles.add(glyph);
    }
  }
  const joined: number[] = [];
  const onlyStream = new Map<number, string>();
  pages.forEach((page, index) => {
    if (!kept(index)) return;
    if (page.contents.length === 0) found.pages.set(index, { by: new Map(), inline: false });
    else if (page.contents.length === 1) {
      onlyStream.set(index, page.contents[0]!);
      singles.add(page.contents[0]!);
    } else joined.push(index);
  });
  const lengthOf = (id: string) => {
    const length = resolve.value(resolve.stream(id)?.['/Length']);
    return typeof length === 'number' && Number.isFinite(length) && length >= 0 ? length : undefined;
  };

  let used = 0;
  let room = limits.names;
  class Spent extends Error {}
  const spend: Spend = (bytes) => {
    used += bytes;
    if (used > limits.work) throw new Spent();
  };
  // Short streams many pages list are unpacked once: 500 pages sharing 2,000 of them would unpack a million.
  const short = new Map<string, Uint8Array>();
  let shortLeft = 16 * 1024 * 1024;
  /** The names of these streams' data read as one drawing, or undefined. */
  const read = (parts: readonly { raw: Uint8Array | undefined; id: string }[]): Names | undefined => {
    if (used > limits.work) return undefined;
    try {
      const pieces: Uint8Array[] = [];
      let size = 0;
      for (const { raw, id } of parts) {
        const dict = resolve.stream(id);
        if (!raw || !dict) return undefined;
        const before = short.get(id);
        if (before) {
          spend(before.length + 1);
          pieces.push(before);
          size += before.length + 1;
          continue;
        }
        const decoded = decodeContent(raw, dict, resolve.value, Inflate, spend);
        if (decoded.kind !== 'decoded') return undefined;
        if (parts.length > 1 && decoded.data.length <= 4096 && decoded.data.length + 256 <= shortLeft) {
          short.set(id, decoded.data.slice());
          shortLeft -= decoded.data.length + 256;
        }
        pieces.push(decoded.data);
        size += decoded.data.length + 1;
      }
      let data = pieces[0]!;
      if (pieces.length > 1) {
        spend(size);
        data = new Uint8Array(size).fill(0x0a);
        let at = 0;
        for (const piece of pieces) {
          data.set(piece, at);
          at += piece.length + 1;
        }
      }
      const names = namesIn(data, spend, room);
      if (names) for (const set of names.by.values()) room -= set.size;
      return names;
    } catch (error) {
      if (error instanceof Spent) return undefined;
      throw error;
    }
  };

  const batches = rawBatches([...singles].map((id) => ({ id, length: lengthOf(id) })), undefined, idsPerBatch);
  let at = 0;
  for await (const batch of readRaw(batches)) {
    for (const id of batches[at++] ?? []) {
      const names = read([{ raw: batch.get(id), id }]);
      batch.delete(id);
      if (names) found.streams.set(id, names);
    }
  }
  for (const [index, id] of onlyStream) {
    const names = found.streams.get(id);
    if (names) found.pages.set(index, names);
  }

  // Pages of several streams, whole pages to a batch.
  const groups: { pages: number[]; ids: Set<string>; bytes: number }[] = [];
  for (const index of joined) {
    const contents = pages[index]!.contents;
    const bytes = contents.reduce((sum, id) => sum + (lengthOf(id) ?? Infinity), 0);
    let group = groups[groups.length - 1];
    if (!group || group.bytes + bytes > 32 * 1024 * 1024 || group.ids.size + contents.length > idsPerBatch) groups.push((group = { pages: [], ids: new Set(), bytes: 0 }));
    group.pages.push(index);
    group.bytes += bytes;
    for (const id of contents) group.ids.add(id);
  }
  at = 0;
  for await (const batch of readRaw(groups.map((group) => [...group.ids]))) {
    for (const index of groups[at++]?.pages ?? []) {
      const names = read(pages[index]!.contents.map((id) => ({ raw: batch.get(id), id })));
      if (names) found.pages.set(index, names);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Cleaning what a kept page reaches.

/** Types of objects a page's drawing never needs: a reference to one is written as null. */
export const refusedTypes = new Set([
  '/Page', '/Pages', '/Template', '/Catalog', '/StructTreeRoot', '/StructElem', '/MCR', '/OBJR', '/Annot', '/Outlines', '/Thread', '/Bead',
  '/Filespec', '/EmbeddedFile', '/Metadata', '/Sig', '/DocTimeStamp', '/Action', '/ObjStm', '/XRef', '/DPart', '/DPartRoot',
]);
/** Keys left out wherever they are met: details, tags, other versions and ways back to the old document. */
const refusedKeys = new Set([
  '/Metadata', '/PieceInfo', '/LastModified', '/StructParent', '/StructParents', '/Thumb', '/AF', '/OPI', '/Alternates', '/Measure', '/PtData', '/Parent', '/Ref', '/ID', '/URI',
]);
/** A stream's own keys that are worked out again, or that name a file outside this one. */
const fileKeys = new Set(['/Length', '/F', '/FFilter', '/FDecodeParms', '/DL']);
const formKeys = ['/Type', '/Subtype', '/FormType', '/BBox', '/Matrix', '/Group', '/OC', '/Filter', '/DecodeParms'];
const imageKeys = [
  '/Type', '/Subtype', '/Width', '/Height', '/ColorSpace', '/BitsPerComponent', '/Intent', '/ImageMask', '/Mask', '/Decode', '/Interpolate', '/SMask', '/SMaskInData', '/Matte', '/OC', '/Filter',
  '/DecodeParms',
];
const patternKeys = ['/Type', '/PatternType', '/PaintType', '/TilingType', '/BBox', '/XStep', '/YStep', '/Matrix', '/Shading', '/ExtGState', '/Filter', '/DecodeParms'];
const layerSetKeys = ['/Type', '/OCGs', '/P', '/VE'];
const defaultSpaces = ['/DefaultGray', '/DefaultRGB', '/DefaultCMYK'];

const isNumberList = (value: unknown, count: number): value is number[] =>
  Array.isArray(value) && value.length === count && value.every((n) => typeof n === 'number' && Number.isFinite(n));

/** The `cm` matrix that puts an appearance, with its own matrix and box, onto the annotation's rectangle (ISO 32000-2, 12.5.5). Exported for the unit test. */
export function appearanceMatrix(rect: readonly number[], bbox: readonly number[], matrix: readonly number[]): number[] | null {
  const [a, b, c, d, e, f] = matrix as [number, number, number, number, number, number];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [bbox[0]!, bbox[2]!])
    for (const y of [bbox[1]!, bbox[3]!]) {
      xs.push(a * x + c * y + e);
      ys.push(b * x + d * y + f);
    }
  const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [x0, x1] = [Math.min(rect[0]!, rect[2]!), Math.max(rect[0]!, rect[2]!)];
  const [y0, y1] = [Math.min(rect[1]!, rect[3]!), Math.max(rect[1]!, rect[3]!)];
  if (!(right > left) || !(top > bottom) || !(x1 > x0) || !(y1 > y0)) return null;
  const [sx, sy] = [(x1 - x0) / (right - left), (y1 - y0) / (top - bottom)];
  const made = [sx, 0, 0, sy, x0 - left * sx, y0 - bottom * sy];
  return made.every((n) => Number.isFinite(n) && Math.abs(n) < 1e9) ? made : null;
}

/** What to write for the new file, apart from the replaced pages. */
export type KeptPlan = {
  /** Every object written or changed, by id: qpdf JSON entries. */
  entries: Map<string, unknown>;
  /** The kept pages that could not be read with certainty, by index: to be replaced as well. */
  unsure: Set<number>;
  /** The page tree's new root, to which every page, kept or replaced, belongs. */
  root: string;
  /** The new trailer. qpdf writes its own `/Size`, but only where the trailer has one. */
  trailer: Dict;
  /** The next free object number. */
  next: number;
};

/**
 * Plans the new file. `kept` says which pages stay; every page keeps its place and its object id. The caller writes the
 * replaced pages' own dictionaries, with `/Parent` set to `root`, for every page not kept and every page in `unsure`.
 * `covered` lists the streams that lie under a box (`covered.ts`): a page that reaches one is in `unsure` too.
 */
export function planKept(pages: readonly PageRead[], kept: (index: number) => boolean, objects: Objects, trailer: Dict | null | undefined, max: number, names: AllNames, covered: ReadonlySet<string> = new Set()): KeptPlan {
  const resolve = resolverFor(objects);
  let next = max + 1;
  const newId = () => `${next++} 0 R`;
  const made = new Map<string, unknown>();
  const pageIds = new Set(pages.map((page) => page.id));
  /** Each object cleaned so far: what it is written as (undefined: as it was) and what it reaches; or in doubt. */
  const cleaned = new Map<string, { entry: unknown; reaches: string[] } | 'unsure'>();
  const waiting: string[] = [];
  let namesLeft = maxNames;

  const layerNumbers = new Map<string, number>();
  const layerDict = (id: string): Dict => {
    let number = layerNumbers.get(id);
    if (number === undefined) layerNumbers.set(id, (number = layerNumbers.size + 1));
    // A layer's name can repeat a page's words, so each gets a plain one.
    return { '/Type': '/OCG', '/Name': `u:Layer ${number}` };
  };

  /** A reference as it may be written: the same, noted as reached, or null for what a drawing never needs. */
  const reference = (id: string, reaches: string[]): string | null => {
    const entry = objects.get(id);
    if (!entry || pageIds.has(id)) return null;
    const dict = 'stream' in entry ? entry.stream.dict : isDict(entry.value) ? entry.value : undefined;
    if (dict && (refusedTypes.has(dict['/Type'] as string) || dict['/Subtype'] === '/PS')) return null;
    reaches.push(id);
    if (!cleaned.has(id)) waiting.push(id);
    return id;
  };
  const clean = (value: unknown, reaches: string[], depth: number): unknown => {
    if (depth > maxDepth) throw new Unsure();
    if (isRef(value)) return reference(value, reaches);
    if (Array.isArray(value)) return value.map((each) => clean(each, reaches, depth + 1));
    if (isDict(value)) return cleanDict(value, undefined, reaches, depth + 1);
    return value;
  };
  const only = (dict: Dict, keys: readonly string[], reaches: string[], depth: number): Dict => {
    const out: Dict = {};
    for (const key of keys) if (Object.hasOwn(dict, key)) out[key] = clean(dict[key], reaches, depth);
    return out;
  };

  /** The stream names joined for one holder of resources, with those of the drawings that use the holder's own. */
  const cut = (resources: Dict, own: readonly (Names | undefined)[], reaches: string[]): Dict => {
    const use = new Map<Category, Set<string>>();
    let inline = false;
    const todo: Names[] = [];
    const seen = new Set<string>();
    const add = (names: Names | undefined) => {
      if (!names) throw new Unsure();
      todo.push(names);
    };
    for (const each of own) add(each);
    const sub = new Map<Category, Dict>();
    for (const category of categories) {
      const dict = resolve.value(resources[category]);
      if (isDict(dict)) sub.set(category, dict);
    }
    // A drawing with no resources of its own runs with its holder's, so its names count as the holder's.
    const borrows = (category: Category, name: string) => {
      let target = sub.get(category)?.[name];
      if (category === '/ExtGState') {
        // A soft mask is a form drawn with this state.
        const state = resolve.value(target);
        const mask = isDict(state) ? resolve.value(state['/SMask']) : undefined;
        target = isDict(mask) ? mask['/G'] : undefined;
      }
      if (!isRef(target) || seen.has(target)) return;
      const stream = resolve.stream(target);
      if (stream) {
        if ((!isForm(stream) && stream['/PatternType'] !== 1) || isDict(resolve.value(stream['/Resources']))) return;
        seen.add(target);
        add(names.streams.get(target));
        return;
      }
      const font = resolve.value(target);
      if (!isDict(font) || !isType3(font) || isDict(resolve.value(font['/Resources']))) return;
      seen.add(target);
      const glyphs = resolve.value(font['/CharProcs']);
      if (isDict(glyphs)) for (const glyph of new Set(Object.values(glyphs))) if (isRef(glyph)) add(names.streams.get(glyph));
    };
    while (todo.length > 0) {
      const each = todo.pop()!;
      inline ||= each.inline;
      for (const [category, set] of each.by) {
        namesLeft -= set.size;
        if (namesLeft < 0) throw new Unsure();
        let held = use.get(category);
        if (!held) use.set(category, (held = new Set()));
        for (const name of set) {
          if (held.has(name)) continue;
          held.add(name);
          if (category === '/XObject' || category === '/Pattern' || category === '/Font' || category === '/ExtGState') borrows(category, name);
        }
      }
    }
    const out: Dict = {};
    for (const [category, dict] of sub) {
      const kept: Dict = {};
      // An inline picture may name any colour space, and it is not read here; the three defaults are used unnamed.
      if (category === '/ColorSpace' && inline) {
        // Counted before they are listed: many pages can share one very long list.
        if (namesLeft < 0) throw new Unsure();
        namesLeft -= Object.keys(dict).length;
        if (namesLeft < 0) throw new Unsure();
      }
      const list = category !== '/ColorSpace' ? [...(use.get(category) ?? [])] : inline ? Object.keys(dict) : [...(use.get(category) ?? []), ...defaultSpaces];
      for (const name of list) if (Object.hasOwn(dict, name)) kept[name] = clean(dict[name], reaches, 0);
      if (Object.keys(kept).length > 0) out[category] = kept;
    }
    return out;
  };

  /** One dictionary, or a stream's (`id` given for an object of its own), cleaned by what it is. */
  const cleanDict = (dict: Dict, id: string | undefined, reaches: string[], depth: number): Dict => {
    const own = resolve.value(dict['/Resources']);
    if (dict['/Type'] === '/OCG') return id === undefined ? { '/Type': '/OCG', '/Name': 'u:Layer' } : layerDict(id);
    if (dict['/Type'] === '/OCMD') return only(dict, layerSetKeys, reaches, depth);
    const stream = id !== undefined && resolve.stream(id) !== undefined;
    if (stream && dict['/Subtype'] === '/Image') return only(dict, imageKeys, reaches, depth);
    if (stream && (isForm(dict) || dict['/PatternType'] === 1)) {
      const out = only(dict, isForm(dict) ? formKeys : patternKeys, reaches, depth);
      // Without resources of its own, it uses its holder's, whose list holds its names (`cut`).
      if (isDict(own)) out['/Resources'] = cut(own, [names.streams.get(id!)], reaches);
      return out;
    }
    if (dict['/PatternType'] !== undefined) return only(dict, patternKeys, reaches, depth);
    const out: Dict = {};
    for (const [key, value] of Object.entries(dict)) if (!refusedKeys.has(key) && key !== '/Resources' && !(stream && fileKeys.has(key))) out[key] = clean(value, reaches, depth);
    if (isType3(dict) && isDict(own)) {
      const glyphs = resolve.value(dict['/CharProcs']);
      out['/Resources'] = cut(own, isDict(glyphs) ? [...new Set(Object.values(glyphs))].map((glyph) => (isRef(glyph) ? names.streams.get(glyph) : undefined)) : [], reaches);
    }
    return out;
  };

  // --- Pages.
  const inherited = (dict: Dict, key: string): unknown => {
    let node: Dict | undefined = dict;
    for (let depth = 0; node && depth < maxDepth; depth++) {
      if (Object.hasOwn(node, key)) return resolve.value(node[key]);
      const parent: unknown = resolve.value(node['/Parent']);
      node = isDict(parent) ? parent : undefined;
    }
    return undefined;
  };
  const numbers = (value: unknown, count: number): number[] | undefined => {
    const list = resolve.value(value);
    if (!Array.isArray(list)) return undefined;
    const direct = list.map((each) => resolve.value(each));
    return isNumberList(direct, count) ? direct : undefined;
  };
  const catalog = resolve.value(trailer?.['/Root']);
  const acroForm = isDict(catalog) ? resolve.value(catalog['/AcroForm']) : undefined;
  const redrawn = isDict(acroForm) && resolve.value(acroForm['/NeedAppearances']) === true;
  /** Whether a field, or a field above it, holds a value a reader may show with no stored drawing. */
  const hasValue = (widget: Dict): boolean => {
    let node: Dict | undefined = widget;
    for (let depth = 0; node && depth < maxDepth; depth++) {
      if (Object.hasOwn(node, '/V')) return true;
      const parent: unknown = resolve.value(node['/Parent']);
      node = isDict(parent) ? parent : undefined;
    }
    return node !== undefined;
  };
  let annotationsLeft = maxAnnotations;

  /** The kept page's annotations: web links rebuilt, and the drawings of everything else a reader shows. */
  const annotationsOf = (dict: Dict): { links: Dict[]; drawings: { id: string; matrix: number[] }[] } => {
    const links: Dict[] = [];
    const drawings: { id: string; matrix: number[] }[] = [];
    const list = resolve.value(dict['/Annots']);
    if (!Array.isArray(list)) return { links, drawings };
    annotationsLeft -= list.length;
    if (list.length > maxPageAnnotations || annotationsLeft < 0) throw new Unsure();
    for (const each of list) {
      const annotation = resolve.value(each);
      if (!isDict(annotation)) continue;
      const kind = resolve.value(annotation['/Subtype']);
      const flags = resolve.value(annotation['/F']);
      const shown = typeof flags !== 'number' || ((flags & 2) === 0 && (flags & 32) === 0);
      if (!shown || kind === '/Popup') continue;
      const rect = numbers(annotation['/Rect'], 4);
      if (kind === '/Link') {
        const action = resolve.value(annotation['/A']);
        const address = isDict(action) && resolve.value(action['/S']) === '/URI' ? resolve.value(action['/URI']) : undefined;
        if (!rect || typeof address !== 'string' || !/^[ub]:/.test(address)) continue;
        // The link's edge as it was, in its plainest form: a reader draws one a point wide when none is given.
        const border = resolve.value(annotation['/Border']);
        const style = resolve.value(annotation['/BS']);
        const width = isDict(style) ? resolve.value(style['/W']) : Array.isArray(border) ? resolve.value(border[2]) : undefined;
        const colour = [1, 3, 4].map((count) => numbers(annotation['/C'], count)).find((each) => each !== undefined);
        links.push({
          '/Type': '/Annot',
          '/Subtype': '/Link',
          '/Rect': rect,
          '/Border': [0, 0, typeof width === 'number' && Number.isFinite(width) ? width : 1],
          ...(colour ? { '/C': colour } : {}),
          '/A': { '/S': '/URI', '/URI': address },
        });
        continue;
      }
      // A drawing shown only with a layer, or redrawn by the reader itself, is not settled here.
      if (Object.hasOwn(annotation, '/OC') || (kind === '/Widget' && redrawn)) throw new Unsure();
      const appearance = resolve.value(annotation['/AP']);
      let drawing: unknown = isDict(appearance) ? appearance['/N'] : undefined;
      const states = resolve.value(drawing);
      if (isDict(states)) {
        const state = resolve.value(annotation['/AS']);
        drawing = typeof state === 'string' && Object.hasOwn(states, state) ? states[state] : undefined;
        // A box or button in a state with no drawing shows nothing.
        if (drawing === undefined) continue;
      }
      const form = resolve.stream(drawing);
      if (!form) {
        // A note with no icon drawing, an attached file's pin and an empty field show nothing here; anything else a
        // reader may draw by itself.
        if (kind === '/Text' || kind === '/FileAttachment' || (kind === '/Widget' && !hasValue(annotation))) continue;
        throw new Unsure();
      }
      if (!isForm(form) || !rect) throw new Unsure();
      const matrix = appearanceMatrix(rect, numbers(form['/BBox'], 4) ?? [0, 0, 0, 0], numbers(form['/Matrix'], 6) ?? [1, 0, 0, 1, 0, 0]);
      if (matrix) drawings.push({ id: drawing as string, matrix });
    }
    return { links, drawings };
  };

  const root = newId();
  const startId = newId();
  const layered = layers();
  const dicts = new Map<number, { dict: Dict; reaches: string[]; own: Map<string, unknown> }>();
  const unsure = new Set<number>();

  /** The new catalog's layer settings, so a layer hidden before stays hidden; undefined when the file has none. */
  function layers(): { value: Dict; reaches: string[] } | undefined | 'unsure' {
    const old = isDict(catalog) ? resolve.value(catalog['/OCProperties']) : undefined;
    if (!isDict(old)) return undefined;
    const list = resolve.value(old['/OCGs']);
    if (!Array.isArray(list) || list.length > maxLayers) return 'unsure';
    const all = new Set<string>();
    for (const each of list) if (isRef(each) && isDict(resolve.value(each))) all.add(each);
    const reaches: string[] = [];
    const written = [...all];
    for (const id of written) if (reference(id, reaches) === null) return 'unsure';
    const settings = resolve.value(old['/D']);
    const of = (key: string): string[] => {
      const value = isDict(settings) ? resolve.value(settings[key]) : undefined;
      return Array.isArray(value) ? [...new Set(value.filter((each): each is string => isRef(each) && all.has(each)))] : [];
    };
    const base = isDict(settings) ? resolve.value(settings['/BaseState']) : undefined;
    return {
      value: {
        '/OCGs': written,
        '/D': { ...(base === '/OFF' || base === '/Unchanged' ? { '/BaseState': base } : {}), '/ON': of('/ON'), '/OFF': of('/OFF') },
      },
      reaches,
    };
  }

  pages.forEach((page, index) => {
    if (!kept(index)) return;
    if (layered === 'unsure') {
      unsure.add(index);
      return;
    }
    const reaches: string[] = [];
    try {
      const own = new Map<string, unknown>();
      const dict: Dict = { '/Type': '/Page', '/Parent': root };
      const paper = numbers(inherited(page.dict, '/MediaBox'), 4);
      const crop = numbers(inherited(page.dict, '/CropBox'), 4);
      dict['/MediaBox'] = paper ?? page.place.box;
      if (crop) dict['/CropBox'] = crop;
      for (const key of ['/BleedBox', '/TrimBox', '/ArtBox']) {
        const box = numbers(page.dict[key], 4);
        if (box) dict[key] = box;
      }
      if (page.place.turn !== 0) dict['/Rotate'] = page.place.turn;
      if (page.place.unit !== 1) dict['/UserUnit'] = page.place.unit;
      if (Object.hasOwn(page.dict, '/Group')) dict['/Group'] = clean(page.dict['/Group'], reaches, 0);
      const resources = cut(page.resources ?? {}, [names.pages.get(index)], reaches);
      const contents = page.contents.map((id) => reference(id, reaches));
      if (contents.includes(null)) throw new Unsure();
      const { links, drawings } = annotationsOf(page.dict);
      if (drawings.length > 0) {
        const xobjects: Dict = { ...(resources['/XObject'] as Dict | undefined) };
        let text = '\nQ';
        drawings.forEach(({ id, matrix }, at) => {
          let name = `/Note${at + 1}`;
          while (Object.hasOwn(xobjects, name)) name += 'x';
          xobjects[name] = reference(id, reaches);
          text += `\nq ${matrix.map(pdfNumber).join(' ')} cm ${name} Do Q`;
        });
        resources['/XObject'] = xobjects;
        const endId = newId();
        own.set(endId, { stream: { dict: {}, data: btoa(`${text}\n`) } });
        contents.unshift(startId);
        contents.push(endId);
      }
      if (contents.length > 0) dict['/Contents'] = contents.length === 1 ? contents[0] : contents;
      dict['/Resources'] = resources;
      if (links.length > 0) {
        dict['/Annots'] = links.map((link) => {
          const id = newId();
          own.set(id, { value: link });
          return id;
        });
      }
      dicts.set(index, { dict, reaches, own });
    } catch (error) {
      if (!(error instanceof Unsure)) throw error;
      unsure.add(index);
    }
  });

  // --- Everything the pages reach, each object once.
  while (waiting.length > 0) {
    const id = waiting.pop()!;
    if (cleaned.has(id)) continue;
    const entry = objects.get(id)!;
    const reaches: string[] = [];
    try {
      let after: unknown;
      let before: unknown;
      if ('stream' in entry) {
        const dict = cleanDict(entry.stream.dict, id, reaches, 0);
        before = entry.stream.dict;
        after = { stream: { dict } };
        cleaned.set(id, { entry: same(before, dict) ? undefined : after, reaches });
      } else {
        before = entry.value;
        const value = isDict(before) ? cleanDict(before, id, reaches, 0) : clean(before, reaches, 0);
        cleaned.set(id, { entry: same(before, value) ? undefined : { value }, reaches });
      }
    } catch (error) {
      if (!(error instanceof Unsure)) throw error;
      cleaned.set(id, 'unsure');
    }
  }

  // --- Doubt goes back to every page that reaches it.
  const reachedBy = new Map<string, string[]>();
  for (const [id, state] of cleaned) {
    if (state === 'unsure') continue;
    for (const to of state.reaches) {
      const list = reachedBy.get(to);
      if (list) list.push(id);
      else reachedBy.set(to, [id]);
    }
  }
  const doubtful = new Set<string>([...cleaned].filter(([, state]) => state === 'unsure').map(([id]) => id));
  for (const id of covered) if (cleaned.has(id)) doubtful.add(id);
  for (const id of doubtful) for (const from of reachedBy.get(id) ?? []) doubtful.add(from);
  for (const [index, { reaches }] of dicts) if (reaches.some((id) => doubtful.has(id))) unsure.add(index);
  for (const index of unsure) dicts.delete(index);

  // --- What the pages still kept reach.
  const catalogId = newId();
  const newCatalog: Dict = { '/Type': '/Catalog', '/Pages': root };
  const reached = new Set<string>();
  if (layered !== undefined && layered !== 'unsure' && dicts.size > 0) {
    newCatalog['/OCProperties'] = layered.value;
    for (const id of layered.reaches) reached.add(id);
  }
  for (const [index, { dict, reaches, own }] of dicts) {
    made.set(pages[index]!.id, { value: dict });
    for (const [id, entry] of own) made.set(id, entry);
    for (const id of reaches) reached.add(id);
  }
  // A Set gives entries added while it is walked, so this follows every reference once.
  for (const id of reached) {
    const state = cleaned.get(id);
    if (state === undefined || state === 'unsure') throw new Error('A kept page reached a part that was not cleaned.');
    if (state.entry !== undefined) made.set(id, state.entry);
    for (const to of state.reaches) reached.add(to);
  }
  made.set(root, { value: { '/Type': '/Pages', '/Count': pages.length, '/Kids': pages.map((page) => page.id) } });
  made.set(startId, { stream: { dict: {}, data: btoa('q\n') } });
  made.set(catalogId, { value: newCatalog });
  return { entries: made, unsure, root, trailer: { '/Root': catalogId, '/Size': next }, next };
}

/** Whether cleaning left a value as it was, so it need not be written: `/Length` aside, which qpdf works out itself. */
function same(before: unknown, after: unknown): boolean {
  if (isDict(before) && isDict(after)) {
    const rest = { ...before };
    delete rest['/Length'];
    return JSON.stringify(rest) === JSON.stringify(after);
  }
  return JSON.stringify(before) === JSON.stringify(after);
}
