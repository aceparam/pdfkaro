// Reading a form's widgets as a reader and qpdf read them: each widget's own
// settings, inherited up its own /Parent chain and then from /AcroForm, and
// which widgets the form's /Fields tree reaches; the field rules qpdf's drawing
// needs (the /DA grammar, the field flag bits, field text and the font and
// encoding check); a resolver over one read's objects; and the measuring of
// field drawings, the one step here that calls qpdf, through the `tools` it is
// given. Written for Flatten PDF (design decision 3 of add-flatten-pdf) and
// moved here for Fill a form (design decision 2a of add-fill-pdf-form).
//
// Every walk is iterative, with a visited set and a depth limit, and each node
// is read once: a /Parent chain's settings are memoised per node, and a /Kids
// array shared by several fields is listed once. Nothing here throws on a
// hostile value; what cannot be read is reported, and the caller decides.

import { characterRules } from '../widget/option-values';
import type { PagesRead } from './pages';
import { freshQpdf } from './plain';
import { finished } from './qpdf';
import { callWithArgumentFile, isDict, isRef, objectArg, type Dict } from './qpdf-json';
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
  formatted: boolean;
};

/** The keys a field passes down to its kids (PDF 1.7, 12.7.3.1 and 12.7.4). */
const inheritedKeys = ['/FT', '/Ff', '/V', '/DA', '/Q', '/Opt', '/RV'] as const;
type Own = Partial<Record<(typeof inheritedKeys)[number], unknown>> & { formatted: boolean };

/** The settings a node holds itself. */
function ownSettings(node: Dict, resolve: Resolve): Own {
  const own: Own = { formatted: false };
  for (const key of inheritedKeys) if (Object.hasOwn(node, key)) own[key] = resolve(node[key]);
  const actions = resolve(node['/AA']);
  if (isDict(actions) && Object.hasOwn(actions, '/F')) own.formatted = true;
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
        above = { formatted: false };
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
        const next: Own = { ...merged, formatted: merged.formatted || own.formatted };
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
    if (!merged) return { readable: false, ft: undefined, ff: undefined, v: undefined, da: undefined, q: undefined, opt: undefined, rv: undefined, formatted: false };
    return {
      readable: true,
      ft: merged['/FT'],
      ff: merged['/Ff'],
      v: merged['/V'],
      da: Object.hasOwn(merged, '/DA') ? merged['/DA'] : formDa,
      q: Object.hasOwn(merged, '/Q') ? merged['/Q'] : formQ,
      opt: merged['/Opt'],
      rv: merged['/RV'],
      formatted: merged.formatted,
    };
  };
}

/**
 * Every node the form's /Fields tree reaches, by reference, within `fieldDepthLimit` levels: an iterative walk, each
 * node once, each /Kids array held by reference listed once.
 */
export function reachedFields(resolve: Resolve, acroForm: Dict | undefined): Set<string> {
  const reached = new Set<string>();
  if (!acroForm) return reached;
  const listedArrays = new Set<string>();
  const stack: { list: unknown; depth: number }[] = [{ list: acroForm['/Fields'], depth: 1 }];
  while (stack.length > 0) {
    const { list, depth } = stack.pop()!;
    if (isRef(list)) {
      if (listedArrays.has(list)) continue;
      listedArrays.add(list);
    }
    const items = resolve(list);
    if (!Array.isArray(items) || depth > fieldDepthLimit) continue;
    for (const item of items) {
      if (!isRef(item) || reached.has(item)) continue;
      const node = resolve(item);
      if (!isDict(node)) continue;
      reached.add(item);
      if (node['/Kids'] !== undefined) stack.push({ list: node['/Kids'], depth: depth + 1 });
    }
  }
  return reached;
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
export const flag = { multiline: 1 << 12, password: 1 << 13, radio: 1 << 15, pushButton: 1 << 16, comb: 1 << 24 };

/**
 * Whether every string can be drawn in the font a /DA names, looked up in `fonts` (a /Font dictionary): a Type 1 or
 * TrueType font, not Symbol or Dingbats, with no encoding or a standard one, and every character drawable in it.
 */
export function fontDraws(fonts: unknown, font: string, strings: readonly string[], resolve: Resolve): boolean {
  const fontDict = isDict(fonts) ? resolve(fonts[`/${font}`]) : undefined;
  if (!isDict(fontDict)) return false;
  const subtype = fontDict['/Subtype'];
  const base = fontDict['/BaseFont'];
  const encoding = resolve(fontDict['/Encoding']);
  if (subtype !== '/Type1' && subtype !== '/TrueType') return false;
  if (typeof base !== 'string' || /Symbol|Dingbats/i.test(base)) return false;
  if (encoding !== undefined && !(typeof encoding === 'string' && fontSafeEncodings.has(encoding))) return false;
  return strings.every((text) => drawable(text, encoding as string | undefined));
}

// ---------------------------------------------------------------------------
// Objects and drawings.

/** A resolver over one read's objects: a reference gives its value, or undefined for a stream or a missing object. */
export function resolverFor(read: PagesRead): { resolve: Resolve; streamDict: (value: unknown) => Dict | undefined } {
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

/** What the JSON file may hold for each measured stream beyond its data: its dictionary and keys (stage 2, round 3). */
const measureAllowance = 1024;

/**
 * The decoded size of each of these Flate streams in the plain copy, decoded by qpdf in one call into a JSON file in
 * its memory that refuses to grow past what `budget` bytes of decoded data take as base64, plus `measureAllowance` for
 * each stream, so a bomb stops there. One fresh qpdf whether or not there is anything to measure, so how many are
 * started does not follow the file's drawings (owner question 10). The ids are distinct drawings of widget entries the
 * plan counted, so at most Flatten PDF's `limits.total`.
 * Gives the sizes, or 'over' when they pass the budget (or a stream cannot be measured: then the plan cannot be sure).
 */
export async function measureDrawings(tools: EngineTools, plain: Uint8Array, ids: readonly string[], budget: number): Promise<Map<string, number> | 'over'> {
  const sizes = new Map<string, number>();
  const qpdf = await freshQpdf(tools, plain);
  // With no object named, qpdf would write every object: nothing is asked.
  if (ids.length === 0) return sizes;
  const cap = Math.ceil((budget * 4) / 3) + measureAllowance * ids.length + 4096;
  qpdf.capFile('/sizes.json', cap);
  const args = ['--json=2', '--json-key=qpdf', '--decode-level=generalized', '--json-stream-data=inline', ...ids.map(objectArg), '/in.pdf', '/sizes.json'];
  const { code } = callWithArgumentFile(qpdf, args);
  if (qpdf.refused('/sizes.json') || !finished(code) || qpdf.size('/sizes.json') > cap) return 'over';
  let body: unknown;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(qpdf.read('/sizes.json')));
    body = isDict(parsed) && Array.isArray(parsed.qpdf) ? (parsed.qpdf as unknown[])[1] : undefined;
  } catch {
    return 'over';
  }
  if (!isDict(body)) return 'over';
  let total = 0;
  for (const id of ids) {
    const entry = body[`obj:${id}`];
    const streamEntry = isDict(entry) && isDict(entry.stream) ? entry.stream : undefined;
    // A stream qpdf could not decode keeps its filter: the plan cannot know what qpdf will read.
    if (!streamEntry || typeof streamEntry.data !== 'string' || (isDict(streamEntry.dict) && streamEntry.dict['/Filter'] !== undefined)) return 'over';
    const data = streamEntry.data;
    const size = Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
    sizes.set(id, size);
    total += size;
    if (total > budget) return 'over';
  }
  return sizes;
}
