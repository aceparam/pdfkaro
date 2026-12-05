// Reading a form's widgets as a reader and qpdf read them: each widget's own
// settings, inherited up its own /Parent chain and then from /AcroForm, and
// which widgets the form's /Fields tree reaches; the field rules qpdf's drawing
// needs (the /DA grammar, the field flag bits, field text, where qpdf finds a
// field's font, and the font and encoding check); a resolver over one read's
// objects; and the reading of field drawings, the one step here that calls
// qpdf, through the `tools` it is given: qpdf gives only their raw data, and they
// are unpacked here by the shared decoder (decode.ts) within the caller's budget
// (fix-field-drawing-reads). Written for Flatten PDF (design decision 3 of add-flatten-pdf) and
// moved here for Fill a form (design decision 2a of add-fill-pdf-form).
//
// Every walk is iterative, with a visited set and a depth limit, and each node
// is read once: a /Parent chain's settings are memoised per node, and a /Kids
// array shared by several fields is listed once. Nothing here throws on a
// hostile value; what cannot be read is reported, and the caller decides.

import { characterRules } from '../widget/option-values';
import { markUnnamed } from '../widget/marks';
import { maxLabel, type FieldCharacterRule } from '../widget/form-limits';
import type { PagesRead } from './pages';
import { freshQpdf } from './plain';
import { finished } from './qpdf';
import { decodeContent } from './decode';
import { callWithArgumentFile, isDict, isRef, objectArg, type Dict } from './qpdf-json';
import type { InflateClass } from './zlib';
import type { EngineTools } from './types';

/** How deep a /Parent chain or the /Fields tree is followed; past it a widget is reported as not readable or not reached. */
export const fieldDepthLimit = 32;

/** Resolves a reference to its value (a dictionary, array, string, number, name or undefined). */
export type Resolve = (value: unknown) => unknown;

/**
 * One widget's settings as a reader reads them: each key taken from the widget, else the nearest node up its own
 * /Parent chain that has it; `/DA` and `/Q`, else from /AcroForm. Values are resolved. `formatted` is true when any
 * node of the chain has a format script (`/AA /F`). `readable` is false when the chain loops or passes the depth limit;
 * then the other values are not to be trusted.
 */
export type WidgetSettings = {
  readable: boolean;
  ft: unknown;
  ff: unknown;
  v: unknown;
  da: unknown;
  q: unknown;
  opt: unknown;
  rv: unknown;
  /** The nearest /MaxLen up the chain (Fill a form). */
  maxLen: unknown;
  formatted: boolean;
  /**
   * True when any node of the chain, the widget included, has /AA with a keystroke, format, validate or calculate
   * script (/K, /F, /V or /C): a field that runs a script (Fill a form, design decision 4).
   */
  actions: boolean;
};

/** The keys a field passes down to its kids (PDF 1.7, 12.7.3.1 and 12.7.4). */
const inheritedKeys = ['/FT', '/Ff', '/V', '/DA', '/Q', '/Opt', '/RV', '/MaxLen'] as const;
type Own = Partial<Record<(typeof inheritedKeys)[number], unknown>> & { formatted: boolean; actions: boolean };

/** The field scripts a reader runs as a field is typed in, shown, checked or worked out. */
const scriptKeys = ['/K', '/F', '/V', '/C'] as const;

/** The settings a node holds itself. */
function ownSettings(node: Dict, resolve: Resolve): Own {
  const own: Own = { formatted: false, actions: false };
  for (const key of inheritedKeys) if (Object.hasOwn(node, key)) own[key] = resolve(node[key]);
  const actions = resolve(node['/AA']);
  if (isDict(actions) && Object.hasOwn(actions, '/F')) own.formatted = true;
  if (isDict(actions) && scriptKeys.some((key) => Object.hasOwn(actions, key))) own.actions = true;
  return own;
}

/**
 * Makes a reader of widget settings over one file's objects. Each node's settings, merged with everything above it,
 * are memoised by reference, so widgets that share parents read each parent once; a chain is followed at most
 * `fieldDepthLimit` steps.
 */
export function widgetSettingsReader(resolve: Resolve, acroForm: Dict | undefined): (widget: unknown) => WidgetSettings {
  // The merged settings of a node (its own over its parents'), by reference; null when its chain loops or is too deep.
  const memo = new Map<string, Own | null>();
  const formDa = acroForm ? resolve(acroForm['/DA']) : undefined;
  const formQ = acroForm ? resolve(acroForm['/Q']) : undefined;

  const mergedFor = (start: Dict, startRef: string | undefined): Own | null => {
    // Climb until a memoised node, the root, a loop or the limit, keeping the nodes passed.
    const chain: { node: Dict; ref: string | undefined }[] = [];
    const seen = new Set<string>();
    let node: Dict | undefined = start;
    let ref = startRef;
    let above: Own | null | undefined;
    while (node) {
      if (ref !== undefined) {
        if (memo.has(ref)) {
          above = memo.get(ref)!;
          break;
        }
        if (seen.has(ref)) {
          above = null;
          break;
        }
        seen.add(ref);
      }
      // Too deep from this widget: not readable. Nothing passed is memoised, so a node higher up may still be read
      // from a widget nearer to it; each walk climbs at most the limit, though the same nodes may be climbed again.
      if (chain.length >= fieldDepthLimit) return null;
      chain.push({ node, ref });
      const parent: unknown = node['/Parent'];
      if (parent === undefined) {
        above = { formatted: false, actions: false };
        break;
      }
      if (!isRef(parent)) {
        above = null;
        break;
      }
      const next = resolve(parent);
      if (!isDict(next)) {
        above = null;
        break;
      }
      node = next;
      ref = parent;
    }
    // Fill the chain from the top down; a loop marks every node passed.
    let merged: Own | null = above ?? null;
    for (let at = chain.length - 1; at >= 0; at--) {
      const { node: each, ref: eachRef } = chain[at]!;
      if (merged !== null) {
        const own = ownSettings(each, resolve);
        const next: Own = { ...merged, formatted: merged.formatted || own.formatted, actions: merged.actions || own.actions };
        for (const key of inheritedKeys) if (Object.hasOwn(own, key)) next[key] = own[key];
        merged = next;
      }
      if (eachRef !== undefined) memo.set(eachRef, merged);
    }
    return merged;
  };

  return (widget: unknown): WidgetSettings => {
    const dict = resolve(widget);
    const merged = isDict(dict) ? mergedFor(dict, isRef(widget) ? widget : undefined) : null;
    if (!merged) return { readable: false, ft: undefined, ff: undefined, v: undefined, da: undefined, q: undefined, opt: undefined, rv: undefined, maxLen: undefined, formatted: false, actions: false };
    return {
      readable: true,
      ft: merged['/FT'],
      ff: merged['/Ff'],
      v: merged['/V'],
      da: Object.hasOwn(merged, '/DA') ? merged['/DA'] : formDa,
      q: Object.hasOwn(merged, '/Q') ? merged['/Q'] : formQ,
      opt: merged['/Opt'],
      rv: merged['/RV'],
      maxLen: merged['/MaxLen'],
      formatted: merged.formatted,
      actions: merged.actions,
    };
  };
}

/**
 * Every node the form's /Fields tree reaches, by reference, within `fieldDepthLimit` levels (an iterative walk, each
 * node once, each /Kids array held by reference listed once), and whether the walk was cut short: a /Kids list that
 * holds anything was met below `fieldDepthLimit` levels. qpdf walks every level, so neither Fill a form nor Flatten PDF
 * can count the names it builds past that (Fill a form's decision 8; fix-flatten-full-names).
 */
export function reachedFieldsOf(resolve: Resolve, acroForm: Dict | undefined): { reached: Set<string>; cut: boolean } {
  const reached = new Set<string>();
  let cut = false;
  if (!acroForm) return { reached, cut };
  const listedArrays = new Set<string>();
  const stack: { list: unknown; depth: number }[] = [{ list: acroForm['/Fields'], depth: 1 }];
  while (stack.length > 0) {
    const { list, depth } = stack.pop()!;
    if (isRef(list)) {
      if (listedArrays.has(list)) continue;
      listedArrays.add(list);
    }
    const items = resolve(list);
    if (!Array.isArray(items)) continue;
    if (depth > fieldDepthLimit) {
      if (items.length > 0) cut = true;
      continue;
    }
    for (const item of items) {
      if (!isRef(item) || reached.has(item)) continue;
      const node = resolve(item);
      if (!isDict(node)) continue;
      reached.add(item);
      if (node['/Kids'] !== undefined) stack.push({ list: node['/Kids'], depth: depth + 1 });
    }
  }
  return { reached, cut };
}

// ---------------------------------------------------------------------------
// Field text and fonts (design decision 3 of add-flatten-pdf).

/** The longest /DA qpdf may copy into a drawing, in bytes (Flatten PDF's `limits.da`). */
export const daLimit = 256;

const standardFont = characterRules['standard-font'];
const fontSafeEncodings = new Set(['/WinAnsiEncoding', '/MacRomanEncoding', '/StandardEncoding']);

/** A string as qpdf's JSON gives it, decoded, or undefined when qpdf could not give it as text (`b:`) or it is too long. */
export function textOf(value: unknown, most: number): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('u:')) return undefined;
  const text = value.slice(2);
  return text.length <= most ? text : undefined;
}

/** Whether every character can be drawn: the shared Western European set, and printable ASCII only unless the font is WinAnsi. */
export function drawable(text: string, encoding: string | undefined): boolean {
  for (const character of text) {
    const point = character.codePointAt(0)!;
    if (!standardFont.has(point)) return false;
    if (encoding !== '/WinAnsiEncoding' && (point > 0x7e || point === 0x27 || point === 0x60)) return false;
  }
  return true;
}

const daNumber = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const daName = /^\/[A-Za-z0-9_.+-]{1,127}$/;

/**
 * The font name in a /DA, when the /DA is exactly numbers, one `/Name size Tf` and at most one `g`, `rg` or `k` with
 * its numbers, in any order, and at most `most` bytes; undefined for anything else. Exported for the unit test.
 */
export function daFont(da: string, most: number = daLimit): string | undefined {
  if (new TextEncoder().encode(da).length > most) return undefined;
  const tokens = da.trim().split(/[\0\t\n\f\r ]+/).filter(Boolean);
  let operands: string[] = [];
  let font: string | undefined;
  let colour = false;
  for (const token of tokens) {
    if (daNumber.test(token) || daName.test(token)) {
      operands.push(token);
      continue;
    }
    if (token === 'Tf') {
      if (font !== undefined || operands.length !== 2 || !daName.test(operands[0]!) || !daNumber.test(operands[1]!)) return undefined;
      font = operands[0]!.slice(1);
    } else if (token === 'g' || token === 'rg' || token === 'k') {
      const count = token === 'g' ? 1 : token === 'rg' ? 3 : 4;
      if (colour || operands.length !== count || !operands.every((operand) => daNumber.test(operand))) return undefined;
      colour = true;
    } else return undefined;
    operands = [];
  }
  return operands.length === 0 ? font : undefined;
}

/** The field flag bits (`/Ff`) the rules read. */
export const flag = {
  readOnly: 1 << 0,
  required: 1 << 1,
  multiline: 1 << 12,
  password: 1 << 13,
  radio: 1 << 15,
  pushButton: 1 << 16,
  combo: 1 << 17,
  fileSelect: 1 << 20,
  multiSelect: 1 << 21,
  comb: 1 << 24,
  richText: 1 << 25,
};

/**
 * Whether every string can be drawn in this font, the one `fontPlace` found for a /DA's font name: a Type 1 or TrueType
 * font, not Symbol or Dingbats, with no encoding or a standard one, and every character drawable in it. No font (none
 * found, or an entry that is not a font) cannot draw.
 */
export function fontDraws(font: Dict | undefined, strings: readonly string[], resolve: Resolve): boolean {
  if (!font) return false;
  const subtype = font['/Subtype'];
  const base = font['/BaseFont'];
  const encoding = resolve(font['/Encoding']);
  if (subtype !== '/Type1' && subtype !== '/TrueType') return false;
  if (typeof base !== 'string' || /Symbol|Dingbats/i.test(base)) return false;
  if (encoding !== undefined && !(typeof encoding === 'string' && fontSafeEncodings.has(encoding))) return false;
  return strings.every((text) => drawable(text, encoding as string | undefined));
}

// ---------------------------------------------------------------------------
// Objects and drawings.

/**
 * A resolver over one read's objects: `resolve` gives a reference's value, or undefined for a stream or a missing object;
 * `streamDict` gives a stream's dictionary, so the two can be told apart.
 */
export type Resolver = { resolve: Resolve; streamDict: (value: unknown) => Dict | undefined };

/** The resolver over one read's objects. */
export function resolverFor(read: PagesRead): Resolver {
  const objects = read.objects!;
  const resolve: Resolve = (value) => {
    if (!isRef(value)) return value;
    const entry = objects.get(value);
    return entry && 'value' in entry ? entry.value : undefined;
  };
  const streamDict = (value: unknown) => {
    if (!isRef(value)) return undefined;
    const entry = objects.get(value);
    return entry && 'stream' in entry ? entry.stream.dict : undefined;
  };
  return { resolve, streamDict };
}

/** What the JSON file may hold for each stream beyond its data: its dictionary and keys (stage 2 round 3 of add-flatten-pdf). */
const measureAllowance = 1024;

/** Keys PDF.js reads before or instead of qpdf's: a stream with any of them, or with /DecodeParms but no filter, is not read. */
const unreadKeys = ['/F', '/FFilter', '/FDecodeParms', '/DP', '/DecodeParms'];

/** A text's length in qpdf's JSON as UTF-8 bytes, quotes and escapes included (qpdf writes UTF-8, unescaped). */
function jsonTextBytes(text: string): number {
  let bytes = 2;
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at);
    if (unit < 0x20) bytes += 6;
    else if (unit === 0x22 || unit === 0x5c) bytes += 2;
    else if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff && at + 1 < text.length) {
      const next = text.charCodeAt(at + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        at++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * The most a stream's dictionary can take in qpdf's JSON file. qpdf writes it indented by two spaces, a line for each
 * key and array item, in UTF-8, with each number as the file wrote it (JSON.parse keeps none of a long number's digits,
 * so every number counts as the file's longest, `longestNumber`). This works out that indented size as UTF-8 bytes,
 * walking the dictionary iteratively (no recursion, no string built), with 12 more bytes a line for the levels qpdf's
 * file adds around a stream's dictionary; twice that is the room given (stage 2, code review: counting UTF-16 units and
 * numbers as reprinted left a 6,000-character Chinese name or a 20,000-digit number without room).
 */
export function dictionaryRoom(dict: Dict, longestNumber = 0): number {
  let bytes = 0;
  let lines = 1;
  // Each item: a value at a depth; containers add their brackets, each member's indent, its key, separators and a line.
  const stack: { value: unknown; depth: number }[] = [{ value: dict, depth: 0 }];
  while (stack.length > 0) {
    const { value, depth } = stack.pop()!;
    if (typeof value === 'string') bytes += jsonTextBytes(value);
    else if (typeof value === 'number') bytes += Math.max(longestNumber, String(value).length);
    else if (value === null || typeof value === 'boolean') bytes += 5;
    else if (Array.isArray(value) || isDict(value)) {
      const entries: [string | undefined, unknown][] = Array.isArray(value) ? value.map((item) => [undefined, item]) : Object.entries(value);
      bytes += 2;
      if (entries.length === 0) continue;
      // The opening line break, and the closing bracket's own line at this depth.
      bytes += 1 + 2 * depth;
      lines += 1;
      for (const [key, member] of entries) {
        bytes += 2 * (depth + 1) + 2 + (key === undefined ? 0 : jsonTextBytes(key) + 2);
        lines += 1;
        stack.push({ value: member, depth: depth + 1 });
      }
    } else bytes += 5;
  }
  return 2 * (bytes + 12 * lines);
}

/** Thrown inside `drawingReads` once the unpacked bytes pass the budget; never leaves this module. */
class OverBudget extends Error {}

/** Takes a library from the tools the worker or a test passes in (the private copy each engine file keeps). */
async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/**
 * The form tools' field-drawing reads (fix-field-drawing-reads, design decisions 1 to 5): one fresh qpdf, always
 * started, so how many are started does not follow the file. Each named stream's stated /Length is added up first, from
 * the plan's own read: any that is not a direct whole number from 0 up counts as past the budget, and past the budget
 * the answer is 'over' with no call made. Otherwise one call asks qpdf for the raw data only (`--decode-level=none`),
 * inline, into a file capped at the stated sizes as base64, plus each dictionary's room (`dictionaryRoom`, as qpdf
 * writes the dictionaries beside the data), `measureAllowance` a stream and 4 KiB, and each drawing
 * is unpacked here by the shared strict decoder, one at a time, every unpacked byte counted against `budget`. qpdf never
 * unpacks a drawing for these reads. Hands each drawing's bytes (undefined for one the decoder does not take) to `take`,
 * which keeps what its caller needs, and gives 'read', or 'over'. `longestNumber` is the read's (`numbers: true`).
 */
async function drawingReads(
  tools: EngineTools,
  plain: Uint8Array,
  ids: readonly string[],
  budget: number,
  resolver: Resolver,
  longestNumber: number,
  take: (id: string, bytes: Uint8Array | undefined) => void,
): Promise<'read' | 'over'> {
  const qpdf = await freshQpdf(tools, plain);
  if (ids.length === 0) return 'read';
  let stated = 0;
  let room = 0;
  for (const id of ids) {
    const dict = resolver.streamDict(id);
    const length = dict?.['/Length'];
    if (!dict || typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) return 'over';
    stated += length;
    if (stated > budget) return 'over';
    room += dictionaryRoom(dict, longestNumber);
  }
  const cap = Math.ceil((stated * 4) / 3) + room + measureAllowance * ids.length + 4096;
  if (!Number.isSafeInteger(cap)) return 'over';
  qpdf.capFile('/drawings.json', cap);
  const args = ['--json=2', '--json-key=qpdf', '--decode-level=none', '--json-stream-data=inline', ...ids.map(objectArg), '/in.pdf', '/drawings.json'];
  const { code } = callWithArgumentFile(qpdf, args);
  if (qpdf.refused('/drawings.json') || !finished(code) || qpdf.size('/drawings.json') > cap) return 'over';
  let body: unknown;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(qpdf.read('/drawings.json')));
    qpdf.remove('/drawings.json');
    body = isDict(parsed) && Array.isArray(parsed.qpdf) ? (parsed.qpdf as unknown[])[1] : undefined;
  } catch {
    return 'over';
  }
  if (!isDict(body)) return 'over';
  let Inflate: InflateClass | undefined;
  let total = 0;
  const spend = (bytes: number) => {
    total += bytes;
    if (total > budget) throw new OverBudget();
  };
  try {
    for (const id of ids) {
      const entry = body[`obj:${id}`];
      const data = isDict(entry) && isDict(entry.stream) ? entry.stream.data : undefined;
      const dict = resolver.streamDict(id);
      if (typeof data !== 'string' || !dict) {
        take(id, undefined);
        continue;
      }
      const binary = atob(data);
      const raw = new Uint8Array(binary.length);
      for (let at = 0; at < binary.length; at++) raw[at] = binary.charCodeAt(at);
      const filter = resolver.resolve(dict['/Filter']);
      if (filter === undefined || filter === null) {
        // No filter: the data as it is, unless a key says readers may take it from elsewhere.
        if (unreadKeys.some((key) => Object.hasOwn(dict, key))) take(id, undefined);
        else {
          spend(raw.length);
          take(id, raw);
        }
        continue;
      }
      Inflate ??= (await need<{ Inflate: InflateClass }>(tools, 'fflate')).Inflate;
      const decoded = decodeContent(raw, dict, resolver.resolve, Inflate, spend);
      if (decoded.kind === 'too-large') return 'over';
      take(id, decoded.kind === 'decoded' ? decoded.data : undefined);
    }
  } catch (error) {
    if (error instanceof OverBudget) return 'over';
    throw error;
  }
  return 'read';
}

/**
 * The unpacked size of each of these field drawings in the plain copy (Flatten PDF), read by `drawingReads`. Gives the
 * sizes, or 'over' when they pass the budget or any drawing cannot be read with certainty (then the plan cannot be sure
 * what qpdf will read). The ids are distinct drawings of widget entries the plan counted, so at most `limits.total`.
 */
export async function measureDrawings(tools: EngineTools, plain: Uint8Array, ids: readonly string[], budget: number, resolver: Resolver, longestNumber = 0): Promise<Map<string, number> | 'over'> {
  // Only each size is kept: no drawing's bytes outlive its own turn (stage 2, architect).
  const sizes = new Map<string, number>();
  let unread = false;
  const read = await drawingReads(tools, plain, ids, budget, resolver, longestNumber, (id, bytes) => {
    if (bytes === undefined) unread = true;
    else sizes.set(id, bytes.length);
  });
  return read === 'over' || unread ? 'over' : sizes;
}

/** A resolver over no objects, for a read that names no drawing (Fill a form's call when the pages could not be read). */
export const noObjects: Resolver = { resolve: () => undefined, streamDict: () => undefined };

// ---------------------------------------------------------------------------
// Fields as Fill a form lists them (design decisions 3, 4 and 7 of add-fill-pdf-form).

/** The most UTF-16 units of one /T, /TU or state name looked at, and of a full name's memoised prefix. */
export const nameUnits = 400;

/** The first `units` UTF-16 units of `text`, never ending inside a surrogate pair. Nothing is copied when it is shorter. */
export function cutUnits(text: string, units: number = nameUnits): string {
  if (text.length <= units) return text;
  const unit = text.charCodeAt(units - 1);
  return text.slice(0, unit >= 0xd800 && unit <= 0xdbff ? units - 1 : units);
}

/** A text string from qpdf's JSON (`u:`), its first `nameUnits` + 2 UTF-16 units taken before anything else is done with it; undefined for none or `b:`. */
export function nameText(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('u:')) return undefined;
  // Two units more than are looked at, so `cleanLabel` can tell a cut name and end it with "…".
  return value.slice(2, 2 + nameUnits + 2);
}

/**
 * A label or choice word as the page shows it: tab, LF and CR to spaces, composed (NFC), every character the shared mark
 * cleaning replaces as U+FFFD, runs of white space to one space, trimmed, and cut to `maxLabel` characters with "…".
 * The input is cut to `nameUnits` first by the caller, so a long or shared string is never copied whole.
 */
export function cleanLabel(raw: string): string {
  // A name longer than `nameUnits` was cut: it ends with "…" whatever its length after cleaning.
  const longer = raw.length > nameUnits;
  const cleaned = markUnnamed(cutUnits(raw).replace(/[\t\n\r]/g, ' ').normalize('NFC'))
    .replace(/\s+/g, ' ')
    .trim();
  // Past `maxLabel` code points: the first `maxLabel - 1` and "…". No unpaired surrogate is left by the mark cleaning.
  let count = 0;
  let cut = 0;
  for (let index = 0; index < cleaned.length; index += 1) {
    const unit = cleaned.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) index += 1;
    count += 1;
    if (count === maxLabel - 1) cut = index + 1;
    if (count > maxLabel) return `${cleaned.slice(0, cut)}…`;
  }
  if (longer && cleaned !== '') return count === maxLabel ? `${cleaned.slice(0, cut)}…` : `${cleaned}…`;
  return cleaned;
}

/** A name from qpdf's JSON (`/On`, with any `#xx` left as written) as a word: the slash dropped and `#xx` decoded as UTF-8. */
export function stateWord(name: string): string {
  const raw = cutUnits(name.startsWith('/') ? name.slice(1) : name);
  if (!raw.includes('#')) return raw;
  const bytes: number[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const hex = raw.slice(index + 1, index + 3);
    if (raw[index] === '#' && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      index += 2;
    } else for (const byte of new TextEncoder().encode(raw[index]!)) bytes.push(byte);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Whether a node has a name qpdf builds a full name from: a /T string, text (`u:`) or binary (`b:`), resolved when indirect. */
function titled(node: Dict, resolve: Resolve): boolean {
  const title = resolve(node['/T']);
  return typeof title === 'string' && (title.startsWith('u:') || title.startsWith('b:'));
}

/** Where a widget's field is: the nearest node up its own /Parent chain with a /T, or the widget itself. */
export type FieldIdentity = {
  /** The field node's reference; the widget's own when no node above has a name. */
  field: string;
  /** The nodes from the widget up to, but not including, the field node (the widget first, unless it is the field). */
  below: string[];
  /** False when the chain loops, passes the depth limit or holds a node that is not a dictionary. */
  readable: boolean;
};

/**
 * Makes a reader of each widget's field (design decision 3): the nearest node from the widget up its own /Parent chain
 * holding a /T (text or binary, resolved when indirect, as qpdf reads it); a widget with none is its own field.
 * Memoised per node with the number of steps from it to its field (or to the top), so widgets sharing parents climb
 * each node once and a chain longer than `fieldDepthLimit` is found however its nodes were first met (stage 2).
 */
export function fieldIdentityReader(resolve: Resolve): (widget: string) => FieldIdentity {
  // Each node's nearest named node at or above it (undefined when none, null when its chain cannot be read), and the
  // nodes from it to that one, itself included.
  const memo = new Map<string, { found: string | null | undefined; steps: number }>();
  return (widget) => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let ref: string | undefined = widget;
    let found: string | null | undefined;
    let past = 0;
    while (ref !== undefined) {
      const known = memo.get(ref);
      if (known) {
        found = known.found;
        past = known.steps;
        break;
      }
      if (seen.has(ref) || chain.length >= fieldDepthLimit) {
        found = null;
        break;
      }
      seen.add(ref);
      const node = resolve(ref);
      if (!isDict(node)) {
        found = null;
        break;
      }
      chain.push(ref);
      if (titled(node, resolve)) {
        found = ref;
        break;
      }
      const parent: unknown = node['/Parent'];
      if (parent === undefined) {
        found = undefined;
        break;
      }
      if (!isRef(parent)) {
        found = null;
        break;
      }
      ref = parent;
    }
    if (found !== null && chain.length + past > fieldDepthLimit) found = null;
    for (let at = chain.length - 1, steps = past; at >= 0; at -= 1) {
      steps += 1;
      memo.set(chain[at]!, { found, steps: found === null ? Infinity : steps });
    }
    if (found === null) return { field: widget, below: [], readable: false };
    if (found === undefined) return { field: widget, below: [], readable: true };
    const below: string[] = [];
    // The nodes from the widget up to the field, climbed again (each at most `fieldDepthLimit`, and only for this widget).
    let at: unknown = widget;
    while (isRef(at) && at !== found && below.length < fieldDepthLimit) {
      below.push(at);
      const node = resolve(at);
      at = isDict(node) ? node['/Parent'] : undefined;
    }
    return { field: found, below, readable: at === found };
  };
}

/**
 * Makes a reader of each field node's full name (each named ancestor's text /T from the top, joined with "."), each
 * name resolved when indirect and cut to `nameUnits` before joining, and each node's prefix memoised with its depth and
 * cut to `nameUnits`, so a long name shared by many fields is never copied whole. Undefined for a node with no text name
 * in its chain, or a chain that loops or is deeper than `fieldDepthLimit`, however its nodes were first met (stage 2).
 */
export function fullNameReader(resolve: Resolve): (node: string) => string | undefined {
  const memo = new Map<string, { name: string | null; depth: number }>();
  return (start) => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let ref: string | undefined = start;
    let above: string | null = '';
    let depth = 0;
    while (ref !== undefined) {
      const known = memo.get(ref);
      if (known) {
        above = known.name;
        depth = known.depth;
        break;
      }
      if (seen.has(ref) || chain.length >= fieldDepthLimit) {
        above = null;
        break;
      }
      seen.add(ref);
      chain.push(ref);
      const node = resolve(ref);
      const parent: unknown = isDict(node) ? node['/Parent'] : undefined;
      if (parent === undefined) {
        above = '';
        break;
      }
      if (!isRef(parent)) {
        above = null;
        break;
      }
      ref = parent;
    }
    if (above !== null && chain.length + depth > fieldDepthLimit) above = null;
    for (let at = chain.length - 1; at >= 0; at -= 1) {
      depth += 1;
      const node = resolve(chain[at]!);
      const own = isDict(node) ? nameText(resolve(node['/T'])) : undefined;
      if (above !== null && own !== undefined) above = cutUnits(above === '' ? cutUnits(own) : `${above}.${cutUnits(own)}`, nameUnits + 2);
      memo.set(chain[at]!, { name: above, depth: above === null ? Infinity : depth });
    }
    return above === null || above === '' ? undefined : above;
  };
}

/** Where a field's font was found: its value as written there (so a reference stays a reference), its dictionary, and whether it came from /AcroForm /DR. */
export type FontPlace = { value: unknown; dict: Dict; fromDr: boolean };

/**
 * The font a field's /DA names, where qpdf takes it when it draws (fix-flatten-font-lookup, decisions 1 and 2): the
 * widget's own /AP /N drawing's /Resources /Font, else /AcroForm /DR /Font, and nothing else. In the drawing's list an
 * entry that is there ends the lookup, as qpdf's `getFontFromResource` takes any entry that is not null: a dictionary is
 * the font; anything else (a number, a string, an array, a stream) gives undefined, with no fall through to /DR, as qpdf
 * then draws with that entry. An entry of `null`, a reference to an object whose value is null, or a reference to a
 * missing object counts as none, as for qpdf. In /DR only a dictionary is a font. Undefined when there is no font.
 * At most `/AP /N` → `/Resources` → `/Font` → entry and `/AcroForm /DR` → `/Font` → entry, one resolve step each.
 */
export function fontPlace(fontName: string, drawingDict: Dict | undefined, acroForm: Dict | undefined, resolver: Resolver): FontPlace | undefined {
  const { resolve, streamDict } = resolver;
  const key = `/${fontName}`;
  const listOf = (resources: unknown): Dict | undefined => {
    const dict = resolve(resources);
    const list = isDict(dict) ? resolve(dict['/Font']) : undefined;
    return isDict(list) ? list : undefined;
  };
  const own = drawingDict ? listOf(drawingDict['/Resources']) : undefined;
  if (own && Object.hasOwn(own, key)) {
    const value = own[key];
    const resolved = resolve(value);
    const there = value !== null && resolved !== null && (resolved !== undefined || streamDict(value) !== undefined);
    if (there) return isDict(resolved) ? { value, dict: resolved, fromDr: false } : undefined;
  }
  const shared = acroForm ? listOf(acroForm['/DR']) : undefined;
  if (!shared || !Object.hasOwn(shared, key)) return undefined;
  const font = resolve(shared[key]);
  return isDict(font) ? { value: shared[key], dict: font, fromDr: true } : undefined;
}

/** The glyph names of printable ASCII, 32 to 126, in WinAnsi and Mac Roman; StandardEncoding differs at 39 and 96. */
const asciiGlyphs = (
  'space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen ' +
  'period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F ' +
  'G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j ' +
  'k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde'
).split(' ');

/** The standard glyph for an ASCII code under a base encoding. */
function standardGlyph(code: number, base: 'win' | 'mac' | 'standard'): string {
  if (base === 'standard' && code === 39) return 'quoteright';
  if (base === 'standard' && code === 96) return 'quoteleft';
  return asciiGlyphs[code - 32]!;
}

/** A subset font's name: six capital letters and a plus sign before the name. */
const subsetName = /^\/[A-Z]{6}\+/;

/**
 * Which characters a field's answers may use in this font (design decision 4 of add-fill-pdf-form; owner, 1 and 2 Dec
 * 2026): `'standard-font'` for a WinAnsi font; `'plain-ascii'` for Mac Roman, or an encoding dictionary on WinAnsi or Mac
 * Roman; `'plain-ascii-no-quotes'` with no base encoding or StandardEncoding, where qpdf draws `'` and `` ` `` curled.
 * Undefined, so the field is left, for anything else: not Type 1 or TrueType; Symbol or ZapfDingbats; a subset font
 * (letters may be missing); another encoding; or /Differences that give a code from 32 to 126 another glyph.
 */
export function fontRule(font: Dict, resolve: Resolve): FieldCharacterRule | undefined {
  const subtype = font['/Subtype'];
  if (subtype !== '/Type1' && subtype !== '/TrueType') return undefined;
  const baseFont = resolve(font['/BaseFont']);
  if (typeof baseFont !== 'string' || /Symbol|Dingbats/i.test(baseFont) || subsetName.test(baseFont)) return undefined;
  const descriptor = resolve(font['/FontDescriptor']);
  const fontName = isDict(descriptor) ? resolve(descriptor['/FontName']) : undefined;
  if (typeof fontName === 'string' && subsetName.test(fontName)) return undefined;
  const encoding = resolve(font['/Encoding']);
  const named = (name: unknown): 'win' | 'mac' | 'standard' | 'none' | undefined =>
    name === undefined ? 'none' : name === '/WinAnsiEncoding' ? 'win' : name === '/MacRomanEncoding' ? 'mac' : name === '/StandardEncoding' ? 'standard' : undefined;
  if (!isDict(encoding)) {
    const base = named(encoding);
    if (base === undefined) return undefined;
    return base === 'win' ? 'standard-font' : base === 'mac' ? 'plain-ascii' : 'plain-ascii-no-quotes';
  }
  const base = named(resolve(encoding['/BaseEncoding']));
  if (base === undefined) return undefined;
  const differences = resolve(encoding['/Differences']);
  if (differences !== undefined) {
    if (!Array.isArray(differences)) return undefined;
    let code = -1;
    for (const item of differences) {
      const value = resolve(item);
      if (typeof value === 'number') {
        if (!Number.isInteger(value)) return undefined;
        code = value;
      } else if (typeof value === 'string' && value.startsWith('/')) {
        if (code < 0) return undefined;
        if (code >= 32 && code <= 126 && value.slice(1) !== standardGlyph(code, base === 'standard' || base === 'none' ? 'standard' : base)) return undefined;
        code += 1;
      } else return undefined;
    }
  }
  return base === 'none' || base === 'standard' ? 'plain-ascii-no-quotes' : 'plain-ascii';
}

/**
 * The unpacked bytes of each of these field drawings in the plain copy (Fill a form), read by `drawingReads`: each
 * drawing's bytes, undefined for one the decoder does not take, or 'over' when they pass the budget. Bytes and sizes
 * only: nothing here reads a drawing's instructions.
 */
export async function readDrawings(tools: EngineTools, plain: Uint8Array, ids: readonly string[], budget: number, resolver: Resolver, longestNumber = 0): Promise<Map<string, Uint8Array | undefined> | 'over'> {
  const drawings = new Map<string, Uint8Array | undefined>();
  const read = await drawingReads(tools, plain, ids, budget, resolver, longestNumber, (id, bytes) => drawings.set(id, bytes));
  return read === 'over' ? 'over' : drawings;
}

/** A /T's length in qpdf's naming, in UTF-16 units for a text string (`u:`) or bytes for a binary one (`b:`); 0 for anything else. */
function nameLength(value: unknown): number {
  if (typeof value !== 'string') return 0;
  if (value.startsWith('u:')) return value.length - 2;
  if (value.startsWith('b:')) return Math.ceil((value.length - 2) / 2);
  return 0;
}

/**
 * The work qpdf's drawing call does naming fields (task 2.4's stop of add-fill-pdf-form, decision 8): it works out the
 * fully qualified name of every field it knows, from /Fields and from each widget on a page, whether or not the field
 * is drawn, each by climbing its own /Parent chain. This adds, once for each node of `nodes`, the length of that name
 * (each ancestor's /T, resolved when indirect, joined with ".") and the steps of its climb, at least one unit a node
 * climbed, so empty names still count. Each node's length and depth are memoised, so the walk is linear; qpdf climbs
 * with no limit of its own, so a climb that meets a node it already climbed (a loop), or whose depth (memoised or
 * climbed) passes `fieldDepthLimit`, cannot be counted and gives Infinity (stages 1 and 2, security). It stops once
 * past `most` and gives Infinity.
 *
 * A node given as a reference is memoised and so counted as often as it is given, once per reference; a node given as
 * a dictionary (a direct widget in a page's /Annots) is never memoised and is counted every time it is given, from its
 * /Parent's memoised length and depth, with its own /T and one step (fix-flatten-full-names, decision 3). A /Parent
 * present but not a reference (a dictionary given inline, or any other direct value) gives Infinity: qpdf climbs
 * through an inline dictionary, which has no reference to memoise, and ISO 32000 requires /Parent to be indirect, as
 * `widgetSettingsReader` already reads it (fix-flatten-full-names, stage 2).
 */
export function fullNameWork(resolve: Resolve, nodes: Iterable<string | Dict>, most: number): number {
  const memo = new Map<string, { length: number; depth: number }>();
  // A reference's full-name length and depth, memoised with every node climbed; null for a loop or a climb too deep.
  const climb = (start: unknown): { length: number; depth: number } | null => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let ref: unknown = start;
    let above = 0;
    let depth = 0;
    while (isRef(ref)) {
      const known = memo.get(ref);
      if (known !== undefined) {
        above = known.length;
        depth = known.depth;
        break;
      }
      if (seen.has(ref) || chain.length >= fieldDepthLimit) return null;
      seen.add(ref);
      chain.push(ref);
      const node = resolve(ref);
      ref = isDict(node) ? node['/Parent'] : undefined;
      // qpdf climbs through a /Parent given inline; it has no reference to memoise, so it cannot be counted (stage 2).
      if (ref !== undefined && !isRef(ref)) return null;
    }
    if (chain.length + depth > fieldDepthLimit) return null;
    for (let at = chain.length - 1; at >= 0; at -= 1) {
      const node = resolve(chain[at]!);
      const own = isDict(node) ? nameLength(resolve(node['/T'])) : 0;
      if (own > 0) above = above > 0 ? above + 1 + own : own;
      depth += 1;
      memo.set(chain[at]!, { length: above, depth });
    }
    return (typeof start === 'string' ? memo.get(start) : undefined) ?? { length: above, depth };
  };
  let total = 0;
  for (const start of nodes) {
    let counted: { length: number; depth: number } | null;
    if (isDict(start)) {
      if (start['/Parent'] !== undefined && !isRef(start['/Parent'])) return Infinity;
      const parent = climb(start['/Parent']);
      if (parent === null || parent.depth + 1 > fieldDepthLimit) return Infinity;
      const own = nameLength(resolve(start['/T']));
      counted = { length: own > 0 ? (parent.length > 0 ? parent.length + 1 + own : own) : parent.length, depth: parent.depth + 1 };
    } else counted = climb(start);
    if (counted === null) return Infinity;
    total += counted.length + counted.depth;
    if (total > most) return Infinity;
  }
  return total;
}

// ---------------------------------------------------------------------------
// qpdf's copies of resources, weighed (fix-flatten-font-lookup, decision 6; moved here from Flatten PDF's step 3b by
// fix-field-drawing-reads task 0.2, so Fill a form can charge the same copies).

/** The bytes one unit of a copied string, name or number stands for. */
const copyTextUnits = 32;

/** A length of text in copy units: at least one. */
export const copyUnitsOf = (length: number) => Math.max(1, Math.ceil(length / copyTextUnits));

/**
 * The weigher of what qpdf 12.2's `shallowCopy()` copies, which is every direct descendant down to the next indirect
 * object: each dictionary and array 1, each key its bytes, each leaf 1, but a string's, name's or number's bytes in
 * units of 32 and a reference 1. JSON.parse keeps none of a long number's digits, so every number is charged as the
 * longest the file holds (`longestNumber`). Walked iteratively, stopped once past `cap` (the weight given is then at
 * most `cap`), and remembered by the object walked, so direct objects, which form a tree, are each walked once.
 */
export function copyWeigher(cap: number, longestNumber: number | undefined): (value: unknown) => number {
  const numberUnits = copyUnitsOf(longestNumber ?? 0);
  const leafUnits = (value: unknown): number => {
    if (typeof value === 'number') return numberUnits;
    if (typeof value !== 'string') return 1;
    const text: string = value;
    if (isRef(value)) return 1;
    // A string: two hex digits a byte, or at most two bytes a character of decoded text; a name: its characters.
    if (text.startsWith('b:')) return copyUnitsOf(Math.ceil((text.length - 2) / 2));
    if (text.startsWith('u:')) return copyUnitsOf(2 * (text.length - 2));
    return copyUnitsOf(text.length);
  };
  const weights = new Map<object, number>();
  return (value: unknown): number => {
    if (!isDict(value) && !Array.isArray(value)) return leafUnits(value);
    const known = weights.get(value);
    if (known !== undefined) return known;
    let total = 0;
    const stack: unknown[] = [value];
    while (stack.length > 0 && total <= cap) {
      const item = stack.pop();
      if (Array.isArray(item)) {
        total += 1;
        for (const child of item) stack.push(child);
      } else if (isDict(item)) {
        total += 1;
        for (const [key, child] of Object.entries(item)) {
          total += copyUnitsOf(key.length);
          stack.push(child);
        }
      } else total += leafUnits(item);
    }
    const weight = Math.min(total, cap);
    weights.set(value, weight);
    return weight;
  };
}

/**
 * What qpdf copies when it draws a field with a font found only in /AcroForm /DR (`generateTextAppearance`): the
 * drawing's /Resources again when it is indirect (`indirect`), and its /Font when that is indirect, or 1 for the /Font
 * it makes when there is none (missing or null).
 */
export function drFontCopies(resources: Dict, indirect: boolean, resolve: Resolve, weigh: (value: unknown) => number): number {
  const fontRaw = Object.hasOwn(resources, '/Font') ? resources['/Font'] : undefined;
  return (indirect ? weigh(resources) : 0) + (fontRaw === undefined || fontRaw === null ? 1 : isRef(fontRaw) ? weigh(resolve(fontRaw)) : 0);
}
