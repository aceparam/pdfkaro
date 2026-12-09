// The pictures placed items hold (add-placement-pictures, design decisions 3 and 7): read under the item's kind's rule
// with the picture option's reader (`pictureOutcome` in picture.ts, unchanged), after their unpacking work has been
// counted from their headers, and checked again by the engine before it reads its file. Engines only: imported by an
// engine whose placement has a kind that holds a picture (the harness's, then Edit PDF's), never by places.ts, so an
// engine that places nothing holding a picture fetches none of this.
//
// Types only from option-values.ts: the placement table is passed in by the engine, so this file never puts that module
// in a chunk graph it was not in (check:worker). Values only from picture.ts, picture-work.ts (the header count,
// `pictureWork`, moved there by fix-sign-picture-budget and shared with Sign PDF) and item-limits.ts. Item pictures
// charge their data only: moving them onto `pdfLibWork` is add-edit-pdf-images' must-fix.
//
// Every read is bounds-checked and every loop capped; nothing here decodes a pixel or inflates anything before the work
// is counted.

import { pictureJobWorkLimit, pictureWorkLimit } from '../widget/item-limits';
import type { PictureRule, PlacedContent, PlacementTable } from '../widget/option-values';
import { pictureOutcome, readPicture, shownSize } from './picture';
import { pictureWork, workProblem } from './picture-work';
import type { PictureOutcome } from './types';
import type { InflateClass } from './zlib';

/**
 * The picture rule of one kind of a tool's placement, or `undefined` when the tool, the placement or the kind is not its
 * own key, or the kind holds no picture. Only own keys count, as in `placementRule`.
 */
export function kindPictureRule(tool: string, key: string, kind: string, table: PlacementTable): PictureRule | undefined {
  if (!Object.hasOwn(table, tool)) return undefined;
  const byKey = table[tool];
  if (byKey === undefined || !Object.hasOwn(byKey, key)) return undefined;
  const kinds = byKey[key]?.kinds;
  if (kinds === undefined || !Object.hasOwn(kinds, kind)) return undefined;
  return kinds[kind]?.picture;
}

/**
 * One item's picture read under its kind's rule: its work counted first (`pictureWork`), so a picture whose header the
 * reader cannot count is damaged and one over the per-picture budget is `over-budget`, both before any data is inflated;
 * else `pictureOutcome`, unchanged, and when ready its work and its size as shown after its camera turn.
 */
export function itemPictureOutcome(bytes: Uint8Array, rule: PictureRule, fflate: { Inflate: InflateClass }): PictureOutcome {
  const work = pictureWork(bytes);
  const problem = workProblem(work);
  if (problem !== undefined || work === undefined) return problem ?? { kind: 'damaged' };
  const outcome = pictureOutcome(bytes, rule, fflate);
  if (outcome.kind !== 'ready') return outcome;
  const read = readPicture(bytes);
  if (read.kind !== 'ok') return { kind: 'damaged' };
  const shown = shownSize(read.picture);
  return { kind: 'ready', pixels: outcome.pixels, width: shown.width, height: shown.height, work };
}

/**
 * For an engine, after `acceptedContents`: the item pictures it was sent under its placement's pictures key, when they
 * are a plain array exactly as long as the contents (its length read before any entry), with no hole and no extra key,
 * each item of one of the placement's kinds, holding bytes at each item whose kind holds a picture and exactly `null` at
 * every other; then the work of every picture
 * counted from its header, none over the per-picture budget and all together within the job's, before anything is
 * inflated; then each picture ready under its kind's rule. Else `undefined`, and the engine throws `PictureRefused`
 * before it reads its file. A large picture within the budget is taken.
 */
export function acceptedItemPictures(
  tool: string,
  key: string,
  contents: readonly PlacedContent[],
  value: unknown,
  fflate: { Inflate: InflateClass },
  table: PlacementTable,
): readonly (Uint8Array | null)[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
  const list: unknown[] = value;
  const length = list.length;
  if (length !== contents.length) return undefined;
  if (Object.keys(list).length !== length) return undefined;
  // The placement's kinds, by own keys: an item of a kind the placement does not have is refused, whatever it holds.
  const byKey = Object.hasOwn(table, tool) ? table[tool] : undefined;
  const kinds = byKey !== undefined && Object.hasOwn(byKey, key) ? byKey[key]?.kinds : undefined;
  if (kinds === undefined) return undefined;
  const rules: (PictureRule | undefined)[] = [];
  const pictures: (Uint8Array | null)[] = [];
  for (let index = 0; index < length; index += 1) {
    if (!Object.hasOwn(list, index)) return undefined;
    const entry: unknown = list[index];
    const kind = contents[index]?.kind;
    if (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)) return undefined;
    const rule = kindPictureRule(tool, key, kind, table);
    if (rule === undefined) {
      if (entry !== null) return undefined;
    } else if (!(entry instanceof Uint8Array)) {
      return undefined;
    }
    rules.push(rule);
    pictures.push(entry as Uint8Array | null);
  }
  // The job's work, from the headers, before anything is inflated.
  let total = 0;
  for (const picture of pictures) {
    if (picture === null) continue;
    const work = pictureWork(picture);
    if (work === undefined || work > pictureWorkLimit) return undefined;
    total += work;
    if (total > pictureJobWorkLimit) return undefined;
  }
  for (let index = 0; index < length; index += 1) {
    const picture = pictures[index];
    const rule = rules[index];
    if (picture === null || picture === undefined || rule === undefined) continue;
    if (pictureOutcome(picture, rule, fflate).kind !== 'ready') return undefined;
  }
  return pictures;
}
