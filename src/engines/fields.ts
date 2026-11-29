// Reading a form's widgets as a reader and qpdf read them: each widget's own
// settings, inherited up its own /Parent chain and then from /AcroForm, and
// which widgets the form's /Fields tree reaches. A self-contained pure step
// over qpdf's JSON values, with no qpdf call and no tool's rules, written for
// Flatten PDF and for Fill a form later (design decision 3 of add-flatten-pdf).
//
// Every walk is iterative, with a visited set and a depth limit, and each node
// is read once: a /Parent chain's settings are memoised per node, and a /Kids
// array shared by several fields is listed once. Nothing here throws on a
// hostile value; what cannot be read is reported, and the caller decides.

import { isDict, isRef, type Dict } from './qpdf-json';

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
