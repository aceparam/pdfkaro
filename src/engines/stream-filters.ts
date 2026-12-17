// The filter check every tool that reads PDFs runs on the reading's listing (fix-filter-chains, design decisions 2 and 3):
// qpdf unpacks some streams with no limit of its own, in `plainCopy` (its default write) and in every `qpdf --check`,
// which unpacks every stream it can whatever `--decode-level` says. Two shapes make a tiny file cost seconds and
// gigabytes there: several unpacking steps in one stream, whose ratios multiply, and decode parameters with a predictor
// row far larger than any picture row. A file holding either is turned away at reading, before any job, from the
// dictionaries alone: no qpdf call, no file bytes, no password. Repair PDF runs the same rules on what pdf-lib read from
// a file qpdf could not list (`filterProblemIn`), before pdf-lib's bytes reach qpdf.
//
// The work is one pass: each stream dictionary once, each reference followed once and each resolved filter or
// parameters value judged once (remembered by the value itself, so many references to one shared array cost one walk),
// no recursion. A reference chain longer than `referenceDepth` turns the file away, as every other bound does. Nothing
// of the file goes into an answer, an error or the console.

import { isDict, isRef, type Dict, type Dictionaries } from './qpdf-dicts';

/** The largest predictor row passed: 65,535 columns × 32 colours × 16 bits, the largest the format describes, rounded up to 4 MiB. */
export const maxPredictorRow = 4 * 1024 * 1024;
/** How many references deep a filter or parameter value is followed; a longer chain turns the file away. */
export const referenceDepth = 32;

/** Steps qpdf unpacks that can make more bytes than they read. */
const unpacking = new Set(['/FlateDecode', '/Fl', '/LZWDecode', '/LZW', '/RunLengthDecode', '/RL']);
/** Steps whose decode parameters may ask qpdf for predictor rows. */
const predicted = new Set(['/FlateDecode', '/Fl', '/LZWDecode', '/LZW']);

/**
 * Where the check reads streams: every stream dictionary once (`/Filter` and `/DecodeParms` are all it reads), and the
 * value an indirect reference (`N G R`) names, or undefined for a missing object or a stream. Values are in the
 * listing's shape: names `/Name`, references `N G R`, numbers, arrays and plain objects. `value` must give the same
 * object each time it is asked for the same reference.
 */
export type FilterSource = { streams: Iterable<Dict>; value: (ref: string) => unknown };

/** Thrown by a resolver from `resolverFor` when a reference chain passes `referenceDepth`. */
export class TooDeep extends Error {}

/**
 * A value with its references followed through `lookup`, at most `referenceDepth` deep (shared with the re-pack count,
 * bound-stream-unpacking). A loop or a missing object counts as null, as qpdf reads it; a longer chain throws
 * `TooDeep`. Each reference is followed once for the resolver's life: its answer is remembered.
 */
export function resolverFor(lookup: (ref: string) => unknown): (value: unknown) => unknown {
  const followed = new Map<string, unknown>();
  return (value: unknown): unknown => {
    if (!isRef(value)) return value;
    const seen: string[] = [];
    const visited = new Set<string>();
    let current: unknown = value;
    let answer: unknown = null;
    while (isRef(current)) {
      if (followed.has(current)) {
        answer = followed.get(current);
        break;
      }
      if (visited.has(current)) break;
      if (seen.length === referenceDepth) throw new TooDeep();
      seen.push(current);
      visited.add(current);
      const next = lookup(current);
      if (next === undefined) break;
      current = next;
      if (!isRef(current)) answer = current;
    }
    for (const id of seen) followed.set(id, answer);
    return answer;
  };
}

/** `filterProblemIn` on the reading's listing. */
export function filterProblem(listing: Dictionaries): 'packed' | undefined {
  if (!listing || !(listing.objects instanceof Map)) throw new Error('The filter check was given something other than a listing.');
  const { objects } = listing;
  function* streams(): Generator<Dict> {
    for (const entry of objects.values()) if ('stream' in entry) yield entry.stream.dict;
  }
  return filterProblemIn({
    streams: streams(),
    value: (ref) => {
      const entry = objects.get(ref);
      return entry && 'value' in entry ? entry.value : undefined;
    },
  });
}

/**
 * `'packed'` when a stream holds two or more unpacking steps, or a Flate or LZW step beside a decode parameters
 * dictionary whose predictor row passes `maxPredictorRow` or whose predictor values are not whole numbers of at least 1,
 * or when a filter or parameter value is reached through more than `referenceDepth` references; otherwise undefined.
 * Every parameters dictionary counts, wherever it sits, as qpdf applies them loosely.
 */
export function filterProblemIn(source: FilterSource): 'packed' | undefined {
  const resolve = resolverFor(source.value);
  // Remembered by the resolved value itself, so any number of references to one array cost one walk.
  const stepsJudged = new WeakMap<object, Steps>();
  const parmsJudged = new WeakMap<object, boolean>();
  try {
    for (const dict of source.streams) {
      const filter = resolve(dict['/Filter']);
      let steps = typeof filter === 'object' && filter !== null ? stepsJudged.get(filter) : undefined;
      if (steps === undefined) {
        steps = stepsOf(filter, resolve);
        if (typeof filter === 'object' && filter !== null) stepsJudged.set(filter, steps);
      }
      if (steps.unpacking >= 2) return 'packed';
      if (!steps.predicted) continue;
      const parms = resolve(dict['/DecodeParms']);
      if (typeof parms !== 'object' || parms === null) continue;
      let bad = parmsJudged.get(parms);
      if (bad === undefined) {
        bad = parmsTooLarge(parms, resolve);
        parmsJudged.set(parms, bad);
      }
      if (bad) return 'packed';
    }
  } catch (error) {
    if (error instanceof TooDeep) return 'packed';
    throw error;
  }
  return undefined;
}

export type Steps = { unpacking: number; predicted: boolean };

/** The unpacking steps of a resolved /Filter value (a name or an array of names; anything else is not unpacked), stopping at two. */
export function stepsOf(filter: unknown, resolve: (value: unknown) => unknown): Steps {
  const steps: Steps = { unpacking: 0, predicted: false };
  const count = (name: unknown) => {
    if (typeof name !== 'string') return;
    if (unpacking.has(name)) steps.unpacking += 1;
    if (predicted.has(name)) steps.predicted = true;
  };
  if (Array.isArray(filter)) {
    for (const item of filter) {
      count(resolve(item));
      if (steps.unpacking >= 2) break;
    }
  } else count(filter);
  return steps;
}

/** Whether any parameters dictionary in a resolved /DecodeParms value (itself, or each array entry) asks for too large a row. */
function parmsTooLarge(parms: object, resolve: (value: unknown) => unknown): boolean {
  if (isDict(parms)) return rowTooLarge(parms, resolve);
  if (!Array.isArray(parms)) return false;
  for (const item of parms) {
    const dict = resolve(item);
    if (isDict(dict) && rowTooLarge(dict, resolve)) return true;
  }
  return false;
}

/** Whether one parameters dictionary asks qpdf for predictor rows past the bound, or gives predictor values that are not whole numbers of at least 1. */
function rowTooLarge(parms: Dict, resolve: (value: unknown) => unknown): boolean {
  if (!('/Predictor' in parms)) return false;
  const value = (key: string, missing: number): number | undefined => {
    if (!(key in parms)) return missing;
    const given = resolve(parms[key]);
    return typeof given === 'number' && Number.isInteger(given) && given >= 1 ? given : undefined;
  };
  const predictor = value('/Predictor', 1);
  if (predictor === undefined) return true;
  if (predictor === 1) return false;
  const columns = value('/Columns', 1);
  const colors = value('/Colors', 1);
  const bits = value('/BitsPerComponent', 8);
  if (columns === undefined || colors === undefined || bits === undefined) return true;
  return Math.ceil((columns * colors * bits) / 8) > maxPredictorRow;
}
