// The pictures placed items hold (add-placement-pictures, design decisions 3 and 7): read under the item's kind's rule
// with the picture option's reader (`pictureOutcome` in picture.ts, unchanged), after their unpacking work has been
// counted from their headers, and checked again by the engine before it reads its file. Engines only: imported by an
// engine whose placement has a kind that holds a picture (the harness's, then Edit PDF's), never by places.ts, so an
// engine that places nothing holding a picture fetches none of this.
//
// Types only from option-values.ts: the placement table is passed in by the engine, so this file never puts that module
// in a chunk graph it was not in (check:worker). Values only from picture.ts and item-limits.ts.
//
// Every read is bounds-checked and every loop capped; nothing here decodes a pixel or inflates anything before the work
// is counted.

import { pictureJobWorkLimit, pictureWorkLimit } from '../widget/item-limits';
import type { PictureRule, PlacedContent, PlacementTable } from '../widget/option-values';
import { pictureOutcome, pngDataSize, readPicture, shownSize } from './picture';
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

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const u32 = (bytes: Uint8Array, at: number) => ((bytes[at]! << 24) >>> 0) + ((bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!);
const isType = (bytes: Uint8Array, at: number, type: string) =>
  bytes[at] === type.charCodeAt(0) && bytes[at + 1] === type.charCodeAt(1) && bytes[at + 2] === type.charCodeAt(2) && bytes[at + 3] === type.charCodeAt(3);
/** The depths each PNG colour type allows, as walkPng in picture.ts checks them. */
const validDepths: Readonly<Record<number, readonly number[]>> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
/** The most chunks walked, as picture.ts caps them. */
const maxChunks = 100_000;
/** Bytes allowed past the size the header implies, as picture.ts's `pngDataMargin`. */
const dataMargin = 1024;

/**
 * The unpacking work a picture's own header implies, in bytes, counted before any of its data is unpacked: for a JPG 0
 * (nothing is inflated: its segments are walked in time linear in the file); for a PNG the size its image data inflates
 * to (`pngDataSize`) plus picture.ts's 1,024-byte margin. `undefined` for anything else, a PNG whose header PNG does not
 * allow (checked here before anything is computed: the signature, an IHDR of length 13, sides from 1 to 2^31 − 1, a
 * colour type and depth PNG allows, compression and filter 0, interlace 0 or 1), a result that is not a safe whole
 * number, chunks that run past the file or past 100,000, or packed image data longer than any encoder would write for its
 * size (more than its size, plus 1/8,192 of it, plus 4 KiB: a stored block costs 5 bytes per 65,535, zlib's header and
 * check 6), so that inflating any picture handles about its claimed size of input, never megabytes that unpack to nothing.
 */
export function pictureWork(bytes: Uint8Array): number | undefined {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 0;
  if (bytes.length < 8 + 25 || !pngSignature.every((byte, index) => bytes[index] === byte)) return undefined;
  if (u32(bytes, 8) !== 13 || !isType(bytes, 12, 'IHDR')) return undefined;
  const width = u32(bytes, 16);
  const height = u32(bytes, 20);
  const depth = bytes[24]!;
  const colourType = bytes[25]!;
  if (width < 1 || height < 1 || width > 0x7fffffff || height > 0x7fffffff) return undefined;
  if (!Object.hasOwn(validDepths, colourType) || !validDepths[colourType]!.includes(depth)) return undefined;
  if (bytes[26] !== 0 || bytes[27] !== 0 || (bytes[28] !== 0 && bytes[28] !== 1)) return undefined;
  const size = pngDataSize(width, height, colourType, depth, bytes[28] === 1);
  const work = size + dataMargin;
  if (!Number.isSafeInteger(size) || !Number.isSafeInteger(work)) return undefined;
  // The chunks' headers only: their data is never read here.
  const most = size + Math.floor(size / 8192) + 4096;
  let packed = 0;
  let at = 8;
  for (let count = 0; count < maxChunks; count += 1) {
    if (at + 12 > bytes.length) return undefined;
    const length = u32(bytes, at);
    if (length > 0x7fffffff || at + 12 + length > bytes.length) return undefined;
    if (isType(bytes, at + 4, 'IDAT')) {
      packed += length;
      if (packed > most) return undefined;
    }
    if (isType(bytes, at + 4, 'IEND')) return work;
    at += 12 + length;
  }
  return undefined;
}

/**
 * One item's picture read under its kind's rule: its work counted first (`pictureWork`), so a picture whose header the
 * reader cannot count is damaged and one over the per-picture budget is `over-budget`, both before any data is inflated;
 * else `pictureOutcome`, unchanged, and when ready its work and its size as shown after its camera turn.
 */
export function itemPictureOutcome(bytes: Uint8Array, rule: PictureRule, fflate: { Inflate: InflateClass }): PictureOutcome {
  const work = pictureWork(bytes);
  if (work === undefined) return { kind: 'damaged' };
  if (work > pictureWorkLimit) return { kind: 'over-budget', work };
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
