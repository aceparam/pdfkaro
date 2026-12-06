// Placements on the page as shown (add-page-placement, design decision 2): the engine-only steps, for an engine that
// draws placed items. A file of its own, not pages.ts: the page tools that read pages (Crop PDF, Grayscale PDF, the
// drawing step) must not fetch option-values-*.js through pages-*.js for steps they never use; and not option-values.ts,
// whose built file several tools' engines fetch after a pick (those with options). Only engines with a placement import it.

//
// The placement checks live here too (add-placement-contents, design decision 1): `acceptedPlacements`, its limits,
// `layerHundredths` and `PlacementRefused` moved from option-values.ts unchanged, so the option tools' shared file never
// carries them once an engine imports them (scripts/check-worker.mjs holds it). The rules they read
// (`placementRule`, `optionPlacements`) stay in option-values.ts, beside every other option's rules.

import { cleanText, optionPlacements, placementRule, textProblem, type Hundredths, type Place, type PlacedContent, type PlacementTable } from '../widget/option-values';

/** The largest page number an item may name, and the largest value of any other part: the 10^8-point side of pages.ts, in hundredths. */
export const placeLimits = { page: 1_000_000, value: 10_000_000_000 } as const;

/** The layer's side in whole hundredths, as both the page and the engine count it: rounded down, past float noise. */
export function layerHundredths(side: number): Hundredths {
  return Math.floor(side * 100 + 1e-6);
}

const placeKeys = ['page', 'left', 'top', 'width', 'height'] as const;

/**
 * For an engine: the list when `value` is one under the tool's own rule for `key`; else `undefined`, and the engine
 * throws `PlacementRefused` before it reads the file. A plain array (its prototype Array's own), of 1 to `maxItems`
 * items, read before any item; each item read by index (a hole is refused), a plain object whose own keys are exactly
 * the five, checked before any number; then each value a safe whole number from 0, the page from 1 to 1,000,000, every
 * other value at most 10^10, each side at least the rule's smallest, and left plus width, top plus height at most 10^10.
 */
export function acceptedPlacements(tool: string, key: string, value: unknown, table: PlacementTable = optionPlacements): readonly Place[] | undefined {
  const rule = placementRule(tool, key, table);
  if (rule === undefined || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
  const list: unknown[] = value;
  if (list.length < 1 || list.length > rule.maxItems) return undefined;
  const items: Record<string, unknown>[] = [];
  for (let index = 0; index < list.length; index += 1) {
    if (!Object.hasOwn(list, index)) return undefined;
    const item: unknown = list[index];
    if (typeof item !== 'object' || item === null || Object.getPrototypeOf(item) !== Object.prototype) return undefined;
    const keys = Object.keys(item);
    // Exactly the five, as enumerable own keys: a hidden one beside a fifth other key is refused.
    if (keys.length !== placeKeys.length || !keys.every((each) => (placeKeys as readonly string[]).includes(each))) return undefined;
    items.push(item as Record<string, unknown>);
  }
  const least = Math.ceil(rule.minSide * 100);
  const places: Place[] = [];
  for (const item of items) {
    const numbers: number[] = [];
    for (const each of placeKeys) {
      const v: unknown = item[each];
      if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) return undefined;
      numbers.push(v);
    }
    const [page, left, top, width, height] = numbers as [number, number, number, number, number];
    if (page < 1 || page > placeLimits.page) return undefined;
    if (left > placeLimits.value || top > placeLimits.value || width > placeLimits.value || height > placeLimits.value) return undefined;
    if (width < least || height < least) return undefined;
    if (left + width > placeLimits.value || top + height > placeLimits.value) return undefined;
    places.push({ page, left, top, width, height });
  }
  return places;
}


/**
 * For an engine, after `acceptedPlacements` took `count` places: the contents sent beside them under a placement with
 * kinds (add-placement-contents, design decision 2), item i holding place i's; else `undefined`, and the engine throws
 * `PlacementRefused` before it reads the file. A plain array (its prototype Array's own) exactly `count` long, its
 * length read before any entry; each entry read by index (a hole is refused), a plain object whose own keys are exactly
 * `kind`, or `kind` and `text`, checked before any value; the kind an own key of the rule's kinds; a text present
 * exactly when that kind holds one, a string no longer than 8 × its limit in UTF-16 units before it is cleaned, then
 * already cleaned and with no problem under its rule. A placement with no kinds takes no contents. Own keys only.
 */
export function acceptedContents(tool: string, key: string, value: unknown, count: number, table: PlacementTable = optionPlacements): readonly PlacedContent[] | undefined {
  const rule = placementRule(tool, key, table);
  const kinds = rule?.kinds;
  if (kinds === undefined || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
  const list: unknown[] = value;
  if (list.length !== count || count < 1) return undefined;
  const entries: Record<string, unknown>[] = [];
  for (let index = 0; index < count; index += 1) {
    if (!Object.hasOwn(list, index)) return undefined;
    const entry: unknown = list[index];
    if (typeof entry !== 'object' || entry === null || Object.getPrototypeOf(entry) !== Object.prototype) return undefined;
    const keys = Object.keys(entry);
    // Exactly `kind`, or `kind` and `text`, as enumerable own keys: a hidden one beside another key is refused.
    if (keys.length > 2 || !keys.includes('kind') || !keys.every((each) => each === 'kind' || each === 'text')) return undefined;
    entries.push(entry as Record<string, unknown>);
  }
  const contents: PlacedContent[] = [];
  for (const entry of entries) {
    const kind: unknown = entry.kind;
    if (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)) return undefined;
    const textRule = kinds[kind]?.text;
    const hasText = Object.keys(entry).includes('text');
    if (textRule === undefined) {
      if (hasText) return undefined;
      contents.push({ kind });
      continue;
    }
    if (!hasText) return undefined;
    const text: unknown = entry.text;
    // Counted before cleaning, so a long paste is never normalised (the form rule of add-form-fields).
    if (typeof text !== 'string' || text.length > 8 * textRule.maxLength) return undefined;
    if (cleanText(text) !== text || textProblem(text, textRule) !== null) return undefined;
    contents.push({ kind, text });
  }
  return contents;
}

/** Thrown by an engine that refuses its placement. Known to the worker by its name. Its message is fixed text, never a value sent or a page size. */
export class PlacementRefused extends Error {
  override name = 'PlacementRefused';
  constructor() {
    super('The placement was refused.');
  }
}

/**
 * Once the engine has a page's layer size (`PagePlace.width`, `height`): the place held inside the page as shown. One
 * hundredth over an edge is taken and held inside (PDF.js and qpdf can reach the same side by different steps); more
 * is refused (PlacementRefused), as is a box larger than the page.
 */
export function fitPlace(place: Place, layer: { width: number; height: number }): Place {
  const W = layerHundredths(layer.width);
  const H = layerHundredths(layer.height);
  if (place.width > W || place.height > H) throw new PlacementRefused();
  if (place.left + place.width > W + 1 || place.top + place.height > H + 1) throw new PlacementRefused();
  return { page: place.page, left: Math.min(place.left, W - place.width), top: Math.min(place.top, H - place.height), width: place.width, height: place.height };
}

/** The box in pdf-lib's layer units: points from the bottom-left, as `stampPages`' `draw` receives its page. The one place y is flipped. */
export function placeToLayer(place: Place, layer: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  return { x: place.left / 100, y: layer.height - (place.top + place.height) / 100, width: place.width / 100, height: place.height / 100 };
}
