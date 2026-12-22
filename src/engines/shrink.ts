// The picture steps of Compress PDF, shared by every tool that makes a PDF's
// pictures smaller: which pictures a tool can safely redo (`canShrink`,
// `listCandidates`), how sharp a picture needs to be (`pixelLimit`), a JPG
// decoded once and encoded at a size and quality (`decodeJpeg`, `encodeJpeg`,
// composed as `shrinkJpeg`), a picture stored without loss inflated once and
// scaled down and stored without loss again (`decodeLossless`,
// `encodeLossless`, composed as `shrinkLossless`), and qpdf's options for writing
// the file again without loss. Pure functions: no page, no network; the
// decoder, the canvas and fflate come from `tools`.

import { inflateFrom } from './inspect';
import { outlineDepthLimit } from './outline';
import { cannotRedo, encodeJpeg, jpegForPdf, walkJpeg, type Decoded, type DecodedJpeg } from './picture';
import type { Qpdf } from './qpdf';
import { isDict, isRef, readRawHere, type Dict, type Dictionaries, type ObjectEntry, type StreamReplacement } from './qpdf-json';
import { boundOf, countedStreams, countStream, countWork, listingSource, overlapProblem, recompressBudget, type Counted } from './repack';
import { fittedSize, scaleDown, unpredict } from './resample';
import type { JpegCanvasMaker } from './thumbnail';
import type { EngineTools, InflateStart } from './types';
import type { PackAllowance, PackGrant } from './pack';
import { inflateLimited, isZlib, zlibDeflate, type Fflate, type InflateClass } from './zlib';

/** How sharp a picture may be, in pixels to the inch across the file's largest page. */
export const pixelsPerInch = 150;
/** The JPG quality pictures are saved at, as the canvas encoder takes it. */
export const jpegQuality = 0.75;
/** A JPG that is not too large is saved again only if that makes it at least this much smaller. */
export const jpegSaving = 0.1;
/** A result is given only if it is at most this share of the input. */
export const keepBelow = 0.99;
/** The most pixels a candidate picture may have. */
export const maxPixels = 50_000_000;

/**
 * qpdf's options for writing the file again without loss. No --decrypt: a protected file keeps its password. No
 * packing level: the qpdf wrapper sets it, level 6 under a grant from the job's packing allowance and level 1 past it
 * (`compressPackCharge`, bound-qpdf-packing; level 9 took up to 8.3 s per MiB packed).
 */
export const losslessOptions = ['--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--remove-unreferenced-resources=yes'];

/**
 * qpdf's options for writing the file again without loss, with `--recompress-flate` left out when the count passed its
 * budget (bound-stream-unpacking, design decision 7): pictures are still made smaller, uncompressed streams compressed,
 * and Flate streams kept as packed.
 */
export const losslessOptionsFor = (over: boolean): string[] => (over ? losslessOptions.filter((option) => option !== '--recompress-flate') : losslessOptions);

/**
 * The work `--recompress-flate` would do on a file (design decision 7), counted with the re-pack counters against
 * `recompressBudget` of its size: `over` once it passed the budget, or on any doubt. `held` gives the streams whose raw
 * data the tool reads itself (its picture candidates), which the listing's count leaves out: the tool adds each one it
 * keeps as it was with `countHeld`, from the raw data in hand, and every other one it did not replace with
 * `chargeKept`, at its dictionary bound (stage 2, task 7.3). `charged` names the held streams already added.
 */
export type RecompressCount = {
  over: boolean;
  work: number;
  readonly budget: number;
  readonly held: ReadonlyMap<string, Counted>;
  readonly charged: Set<string>;
  start?: InflateStart | null;
};

/**
 * Counts, on the qpdf that listed the file (the tool's own listing instance, so no instance is added), every Flate
 * stream `--recompress-flate` unpacks except those in `own`, whose raw data the tool reads itself. Raw reads pass the
 * listing's growth bound; a refused growth, a failed read, no listing (`dicts` null) or stated lengths that overlap
 * count as past the budget.
 */
export async function recompressProblem(
  qpdf: Qpdf,
  passwordArgs: readonly string[],
  dicts: Dictionaries | null,
  own: ReadonlySet<string>,
  size: number,
  tools: EngineTools,
  /** Spends one opening of the job's allowance for each raw read (bound-object-streams); false, the read is not made. */
  canRead: () => boolean = () => true,
): Promise<RecompressCount> {
  const budget = recompressBudget(size);
  const held = new Map<string, Counted>();
  const charged = new Set<string>();
  // Streams whose stated lengths add up past the file (stage 2, task 7.1) are one more doubt.
  if (!dicts || overlapProblem(dicts, size) === 'packed') return { over: true, work: Number.POSITIVE_INFINITY, budget, held, charged };
  const plan = countedStreams(listingSource(dicts), 'recompress');
  if (plan === 'packed') return { over: true, work: Number.POSITIVE_INFINITY, budget, held, charged };
  const listed = plan.filter((stream) => {
    if (!own.has(stream.id)) return true;
    held.set(stream.id, stream);
    return false;
  });
  let call = 0;
  let start: InflateStart | undefined | null = null;
  const starter = async () => {
    if (start === null) start = await inflateFrom(tools);
    return start;
  };
  // The metadata's own budget is the reading's; here every stream is counted against the one budget.
  const found = await countWork(listed, {
    budget,
    metadataBudget: Number.POSITIVE_INFINITY,
    trusted: dicts.clean === true,
    read: (ids) => (canRead() ? readRawHere(qpdf, passwordArgs, ids, call++) : 'over'),
    start: starter,
  });
  return { ...found, budget, held, charged, start };
}

/**
 * Adds one held stream the tool keeps as it was, from the raw data it read: its work counted as at reading. Each held
 * stream is added once; once over, nothing more is counted.
 */
export async function countHeld(count: RecompressCount, id: string, raw: Uint8Array, tools: EngineTools): Promise<void> {
  const stream = count.held.get(id);
  if (count.over || !stream || count.charged.has(id)) return;
  count.charged.add(id);
  if (count.start === undefined || count.start === null) count.start = (await inflateFrom(tools)) ?? undefined;
  const found = await countStream(raw, stream.steps, count.budget - count.work, count.start ?? undefined);
  count.work += found.work;
  if (count.work > count.budget) count.over = true;
}

/**
 * Adds, at its dictionary bound (`Infinity` with no known length), every held stream not yet added and not in
 * `replaced` (stage 2, task 7.3): a picture no raw-data pass gave, or one a pass left as it was uncounted, is still
 * unpacked again by `--recompress-flate`, so the count fails closed.
 */
export function chargeKept(count: RecompressCount, replaced: ReadonlySet<string>): void {
  for (const [id, stream] of count.held) {
    if (count.over) return;
    if (count.charged.has(id) || replaced.has(id)) continue;
    count.charged.add(id);
    count.work += boundOf(stream).work;
    if (!(count.work <= count.budget)) count.over = true;
  }
}

/** The only keys a candidate picture's dictionary may have. Anything else means it is left alone. */
const allowedKeys = new Set([
  '/Type',
  '/Subtype',
  '/Width',
  '/Height',
  '/ColorSpace',
  '/BitsPerComponent',
  '/Filter',
  '/DecodeParms',
  '/Length',
  '/Interpolate',
  '/Intent',
  '/Metadata',
  '/StructParent',
  '/ID',
  '/Name',
  '/OC',
  '/SMask',
]);

/** The keys a replaced picture does not keep from its old dictionary: they are written afresh. */
const rewrittenKeys = new Set(['/Width', '/Height', '/Filter', '/DecodeParms', '/Length']);

/** A picture that can be made smaller, as its dictionary describes it. */
export type Candidate = {
  kind: 'jpeg' | 'lossless';
  width: number;
  height: number;
  /** 1 for grey, 3 for RGB. */
  components: 1 | 3;
  /** Whether its colours are /DeviceGray, the one case whose colour space changes (to /DeviceRGB) when saved as a JPG. */
  deviceGray: boolean;
  /** Whether its lossless data has a PNG predictor, one byte in front of each row. */
  predictor: boolean;
};

/** Every object's dictionary, and the objects other pictures name as their /SMask or /Mask. */
export type PictureContext = { objects: ReadonlyMap<string, ObjectEntry>; masks: ReadonlySet<string> };

/** A stream's dictionary, or undefined for an object that is not a stream. */
export const streamDict = (entry: ObjectEntry | undefined): Dict | undefined => (entry && 'stream' in entry ? entry.stream.dict : undefined);
const isWhole = (value: unknown, least: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= least;

/** The objects named as another object's /SMask or /Mask, which are never scaled. */
export function pictureContext(objects: ReadonlyMap<string, ObjectEntry>): PictureContext {
  const masks = new Set<string>();
  for (const entry of objects.values()) {
    const dict = streamDict(entry);
    if (!dict) continue;
    for (const key of ['/SMask', '/Mask']) if (isRef(dict[key])) masks.add(dict[key]);
  }
  return { objects, masks };
}

/** A name, or a one-element array holding it, as a filter may be written. */
const single = (value: unknown): unknown => (Array.isArray(value) && value.length === 1 ? value[0] : value);
const absent = (value: unknown) => value === undefined || value === null || (Array.isArray(value) && value.length === 1 && value[0] === null);

/** The number of colours: 1 or 3 for /DeviceGray, /DeviceRGB, or an RGB ICC profile. Grey ICC pictures are left alone, so their tone does not change. */
function coloursOf(space: unknown, objects: ReadonlyMap<string, ObjectEntry>): { components: 1 | 3; deviceGray: boolean } | undefined {
  if (space === '/DeviceGray') return { components: 1, deviceGray: true };
  if (space === '/DeviceRGB') return { components: 3, deviceGray: false };
  if (Array.isArray(space) && space.length === 2 && space[0] === '/ICCBased' && isRef(space[1])) {
    const profile = streamDict(objects.get(space[1]));
    if (profile && profile['/N'] === 3) return { components: 3, deviceGray: false };
  }
  return undefined;
}

/**
 * Whether a picture can be made smaller, read from dictionaries only. A
 * candidate is an 8-bit grey or RGB picture, a JPG with no /DecodeParms or
 * stored with /FlateDecode with none or a matching PNG predictor, with no key
 * outside the list, not itself another picture's mask, whose own soft mask (if
 * any) has no /Matte, and of at most 50 million pixels. Anything else is null.
 */
export function canShrink(id: string, dict: Dict, all: PictureContext): Candidate | null {
  if (dict['/Subtype'] !== '/Image' || dict['/BitsPerComponent'] !== 8) return null;
  if (Object.keys(dict).some((key) => !allowedKeys.has(key))) return null;
  const width = dict['/Width'];
  const height = dict['/Height'];
  if (!isWhole(width, 1) || !isWhole(height, 1) || width * height > maxPixels) return null;
  const colours = coloursOf(dict['/ColorSpace'], all.objects);
  if (!colours) return null;
  if (all.masks.has(id)) return null;
  if ('/SMask' in dict) {
    const mask = isRef(dict['/SMask']) ? streamDict(all.objects.get(dict['/SMask'])) : undefined;
    // A /Matte ties the picture's size to its soft mask's.
    if (!mask || '/Matte' in mask) return null;
  }
  const filter = single(dict['/Filter']);
  const parms = dict['/DecodeParms'];
  if (filter === '/DCTDecode') {
    if (!absent(parms)) return null;
    return { kind: 'jpeg', width, height, ...colours, predictor: false };
  }
  if (filter === '/FlateDecode') {
    if (absent(parms)) return { kind: 'lossless', width, height, ...colours, predictor: false };
    const own = single(parms);
    if (!isDict(own)) return null;
    if (Object.keys(own).some((key) => !['/Predictor', '/Colors', '/BitsPerComponent', '/Columns'].includes(key))) return null;
    const predictor = own['/Predictor'];
    if (!isWhole(predictor, 10) || predictor > 15) return null;
    if ((own['/Colors'] ?? 1) !== colours.components || (own['/BitsPerComponent'] ?? 8) !== 8 || (own['/Columns'] ?? 1) !== width) return null;
    return { kind: 'lossless', width, height, ...colours, predictor: true };
  }
  return null;
}

/** A box of four finite numbers, as its width and height in points; undefined for anything else. */
function boxSize(box: unknown): { width: number; height: number } | undefined {
  if (!Array.isArray(box) || box.length !== 4 || !box.every((value) => typeof value === 'number' && Number.isFinite(value))) return undefined;
  const [x1, y1, x2, y2] = box as number[];
  const width = Math.abs(x2! - x1!);
  const height = Math.abs(y2! - y1!);
  return width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height) ? { width, height } : undefined;
}

/** A page's /CropBox, or else its /MediaBox, each looked for up the /Parent chain, with a depth limit and no object visited twice. */
function pageBox(page: Dict, objects: ReadonlyMap<string, ObjectEntry>): { width: number; height: number } | undefined {
  const find = (key: string) => {
    let node: Dict | undefined = page;
    const seen = new Set<string>();
    for (let depth = 0; node && depth <= outlineDepthLimit; depth++) {
      if (key in node) return node[key];
      const parent: unknown = node['/Parent'];
      if (!isRef(parent) || seen.has(parent)) return undefined;
      seen.add(parent);
      const entry = objects.get(parent);
      node = entry && 'value' in entry && isDict(entry.value) ? entry.value : undefined;
    }
    return undefined;
  };
  return boxSize(find('/CropBox')) ?? boxSize(find('/MediaBox'));
}

/**
 * The most pixels a picture's longer side needs: `ppi` (150 when left out) to
 * the inch across the file's largest page, each page's box scaled by its
 * /UserUnit. Undefined when no page has a usable box, so the pictures step is
 * skipped.
 */
export function pixelLimit(objects: ReadonlyMap<string, ObjectEntry>, ppi: number = pixelsPerInch): number | undefined {
  let longest = 0;
  for (const entry of objects.values()) {
    if (!('value' in entry) || !isDict(entry.value) || entry.value['/Type'] !== '/Page') continue;
    const box = pageBox(entry.value, objects);
    if (!box) continue;
    const unit = entry.value['/UserUnit'];
    const scale = typeof unit === 'number' && Number.isFinite(unit) && unit > 0 ? unit : 1;
    const side = Math.max(box.width, box.height) * scale;
    if (Number.isFinite(side)) longest = Math.max(longest, side);
  }
  if (longest <= 0) return undefined;
  return Math.max(1, Math.ceil((longest / 72) * ppi));
}

/** The new dictionary: every allowed key of the old one but those written afresh, then the new size and filter. */
export function newDictionary(old: Dict, size: { width: number; height: number }, filter: '/DCTDecode' | '/FlateDecode', colourSpace?: string): Dict {
  const dict: Dict = {};
  for (const [key, value] of Object.entries(old)) if (allowedKeys.has(key) && !rewrittenKeys.has(key)) dict[key] = value;
  dict['/Width'] = size.width;
  dict['/Height'] = size.height;
  dict['/Filter'] = filter;
  if (colourSpace) dict['/ColorSpace'] = colourSpace;
  return dict;
}

// ---------------------------------------------------------------------------
// The tools pictures need, from the worker or a test.

/** The browser's image decoder, at `width` by `height`, with colours left as they are. */
export type PictureDecoder = { decode(bytes: Uint8Array, width: number, height: number, options?: { colours?: 'none' }): Promise<Decoded> };

/** A tool from the worker or a test, by name; throws when it was not given. */
export async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

// `Decoded`, `DecodedJpeg`, `encodeJpeg` and the `cannotRedo` sentence live in picture.ts, so a tool that saves a
// decoded picture as a JPG need not fetch this file; they are re-exported here for the compress tools.
export { cannotRedo, encodeJpeg, type Decoded, type DecodedJpeg } from './picture';

/**
 * A JPG picture decoded at `size`, or undefined to leave it. Its own frame must
 * match the dictionary (one 8-bit frame, the same width, height and colours)
 * before it is decoded. It is rebuilt without camera details or a colour
 * profile, then decoded by the browser at `size`, with colours left as they
 * are. The caller closes what it gives.
 */
export async function decodeJpeg(
  raw: Uint8Array,
  candidate: Candidate,
  size: { width: number; height: number },
  decoder: PictureDecoder,
): Promise<DecodedJpeg | undefined> {
  const walk = walkJpeg(raw);
  if (walk.kind !== 'ok') return undefined;
  const { precision, width, height, components } = walk.frame;
  if (precision !== 8 || width !== candidate.width || height !== candidate.height || components !== candidate.components) return undefined;
  const cleaned = jpegForPdf(raw);
  if (!cleaned) return undefined;
  const picture = await decoder.decode(cleaned.bytes, size.width, size.height, { colours: 'none' });
  return { picture, width: size.width, height: size.height };
}

/**
 * A JPG picture made smaller, or undefined to leave it: decoded at its new
 * size (`decodeJpeg`), drawn and saved at quality 75 (`encodeJpeg`). It
 * replaces the old one when the old one was too large and the new one is
 * smaller, or when the new one is at least 10% smaller.
 */
export async function shrinkJpeg(
  raw: Uint8Array,
  dict: Dict,
  candidate: Candidate,
  limit: number,
  decoder: PictureDecoder,
  canvases: JpegCanvasMaker,
): Promise<StreamReplacement | undefined> {
  const { width, height } = candidate;
  const tooLarge = Math.max(width, height) > limit;
  const size = tooLarge ? fittedSize(width, height, limit) : { width, height };
  const decoded = await decodeJpeg(raw, candidate, size, decoder);
  if (!decoded) return undefined;
  let written: { bytes: Uint8Array; components: 1 | 3 } | undefined;
  try {
    written = await encodeJpeg(decoded, size, jpegQuality, canvases);
  } finally {
    decoded.picture.close();
  }
  if (!written) return undefined;
  if (candidate.components === 3 && written.components !== 3) return undefined;
  // Too large: used only when smaller. Not too large: only when at least 10% smaller.
  if (written.bytes.length >= raw.length) return undefined;
  if (!tooLarge && written.bytes.length > raw.length * (1 - jpegSaving)) return undefined;
  // A grey picture comes back from the canvas as an RGB JPG; its pixels stay grey.
  const space = candidate.deviceGray && written.components === 3 ? '/DeviceRGB' : undefined;
  return { dict: newDictionary(dict, size, '/DCTDecode', space), data: written.bytes };
}

/** A picture stored without loss, inflated: its 8-bit samples with no predictor bytes, ready to be scaled and stored once or more. */
export type DecodedLossless = { samples: Uint8Array; width: number; height: number; components: 1 | 3 };

/**
 * A picture stored without loss, inflated, or undefined to leave it: its data
 * must start with a zlib header, is inflated with a cap at exactly the size it
 * should have (with one predictor byte per row), and any predictor is undone.
 */
export function decodeLossless(raw: Uint8Array, candidate: Candidate, Inflate: InflateClass): DecodedLossless | undefined {
  const { width, height, components, predictor } = candidate;
  if (!isZlib(raw)) return undefined;
  const expected = (width * components + (predictor ? 1 : 0)) * height;
  const inflated = inflateLimited(raw.subarray(2), Inflate, expected);
  if (!inflated || inflated.length !== expected) return undefined;
  const samples = predictor ? unpredict(inflated, width, height, components) : inflated;
  if (!samples) return undefined;
  return { samples, width, height, components };
}

/**
 * An inflated picture scaled down to `size` by area averaging and stored
 * without loss again, as zlib data /FlateDecode reads. `size` is never larger
 * than the picture.
 */
export function encodeLossless(decoded: DecodedLossless, size: { width: number; height: number }, fflate: Fflate, grant?: PackGrant): Uint8Array {
  const { samples, width, height, components } = decoded;
  if (!isWhole(size.width, 1) || !isWhole(size.height, 1) || size.width > width || size.height > height) throw new Error(cannotRedo);
  return zlibDeflate(scaleDown(samples, width, height, components, size.width, size.height), fflate, grant);
}

/**
 * A picture stored without loss, made smaller, or undefined to leave it. Only
 * a picture too large for the page is redone: inflated (`decodeLossless`),
 * scaled down by area averaging and stored without loss again
 * (`encodeLossless`). It replaces the old one only when smaller, unless `repacked`: the final write packs it again
 * (`--recompress-flate`), so what this pass packs at level 1 is not what the file keeps, and the whole file is judged
 * instead (bound-fflate-packing, stage 2). Once it decodes, it asks `allowance`, when given, for a one-use deflate grant
 * of its scaled unpacked size: level 6 when that fits, level 1 otherwise (bound-fflate-packing).
 */
export function shrinkLossless(
  raw: Uint8Array,
  dict: Dict,
  candidate: Candidate,
  limit: number,
  fflate: Fflate,
  allowance?: PackAllowance,
  repacked = false,
): StreamReplacement | undefined {
  const { width, height } = candidate;
  if (Math.max(width, height) <= limit) return undefined;
  const decoded = decodeLossless(raw, candidate, fflate.Inflate);
  if (!decoded) return undefined;
  const size = fittedSize(width, height, limit);
  const data = encodeLossless(decoded, size, fflate, allowance?.deflateGrant(unpackedSize(size, candidate)));
  if (!repacked && data.length >= raw.length) return undefined;
  return { dict: newDictionary(dict, size, '/FlateDecode'), data, unpacked: unpackedSize(size, candidate) };
}

/**
 * Compress PDF's lossless work budget (bound-fflate-packing, design decision 6 and stage 2), in bytes of work counted
 * from dictionaries before any raw data is read (`losslessWork`): every picture stored without loss that a job redoes is
 * inflated and scaled (its source's unpacked bytes, weight 1) and packed by our deflate and again by qpdf's final write
 * (its scaled bytes, weight `scaledWeight`). Measured in Node (task 3.4) on crafted two-valued pictures, about 22 ms of
 * work a unit. The budget is `losslessWorkBase` and `losslessWorkPerByte` bytes for each byte of the file
 * (`losslessBudgetFor`), so larger scanned files keep shrinking while a small crafted file stays bounded; the 106 MB
 * lossless scans (12 A4 pages at 300 ppi) count 523 MiB and fit.
 */
export const losslessWorkBase = 576 * 1024 * 1024;
/** What each byte of the file adds to the lossless work budget (stage 2). */
export const losslessWorkPerByte = 16;
/** The lossless work budget of a file of `size` bytes. */
export const losslessBudgetFor = (size: number): number => losslessWorkBase + losslessWorkPerByte * size;
/** What one scaled byte counts against the lossless work budget, against one byte of the source. */
export const scaledWeight = 3;

/** A lossless candidate's work against the lossless work budget under `limit`: 0 when it is not scaled, so not redone. */
export function losslessWork(candidate: Candidate, limit: number): number {
  const { width, height, components, predictor } = candidate;
  if (candidate.kind !== 'lossless' || Math.max(width, height) <= limit) return 0;
  const source = (width * components + (predictor ? 1 : 0)) * height;
  return source + scaledWeight * unpackedSize(fittedSize(width, height, limit), candidate);
}

/**
 * The lossless candidates a job leaves as they were, past `budget` (`losslessBudgetFor` the file's size): taken largest
 * work first, each one whose work would pass what is left is left (ties by listing order).
 */
export function pastLosslessBudget(candidates: readonly Listed[], limit: number, budget: number): Set<string> {
  const left = new Set<string>();
  const order = candidates.map((each, index) => ({ id: each.id, index, work: losslessWork(each.candidate, limit) })).filter(({ work }) => work > 0);
  order.sort((a, b) => b.work - a.work || a.index - b.index);
  let spent = 0;
  for (const { id, work } of order) {
    if (spent + work > budget) left.add(id);
    else spent += work;
  }
  return left;
}

/** The bytes `encodeLossless` packs for a picture of `size`: what `--recompress-flate` unpacks and packs again. */
export const unpackedSize = (size: { width: number; height: number }, candidate: { components: number }) => size.width * size.height * candidate.components;

/**
 * What a compress tool's final write packs, in bytes, for its grant from the job's packing allowance (bound-qpdf-packing,
 * design decision 3), counted on the listing it already made, with no qpdf instance added:
 * - every stream `--recompress-flate` unpacks, when the write keeps it (`count.work`: the re-packed streams with it);
 *   otherwise the streams qpdf's default write unpacks and packs again, at their dictionary bound;
 * - every uncompressed stream's stated length (qpdf compresses them);
 * - twice the listing's length, the bound on the object text put into object streams (qpdf's JSON writes a string's
 *   `(` and `)` as one byte each, where the object text escapes them);
 * - each replacement's unpacked size: a lossless picture's (`unpacked`), which `--recompress-flate` packs again; a JPG
 *   (`/DCTDecode`) is copied as it is, so nothing.
 * Infinity, so no grant, with no listing or for any part not known.
 */
export function compressPackCharge(count: Pick<RecompressCount, 'over' | 'work'>, dicts: Dictionaries | null, replacements: ReadonlyMap<string, StreamReplacement>): number {
  if (!dicts || dicts.bytes === undefined) return Number.POSITIVE_INFINITY;
  let charge = 2 * dicts.bytes;
  if (!count.over) charge += count.work;
  else {
    const plan = countedStreams(listingSource(dicts), 'repack');
    if (plan === 'packed') return Number.POSITIVE_INFINITY;
    for (const stream of plan) charge += boundOf(stream).work;
  }
  for (const [id, entry] of dicts.objects) {
    if (!('stream' in entry) || replacements.has(id)) continue;
    // A filter given by reference is read through it (one step: a reference to a reference names no filter).
    const given = entry.stream.dict['/Filter'];
    const held = isRef(given) ? dicts.objects.get(given) : undefined;
    const filter = isRef(given) ? (held && 'value' in held ? held.value : undefined) : given;
    if (typeof filter === 'string' || (Array.isArray(filter) && filter.length > 0)) continue;
    charge += statedLength(entry.stream.dict, dicts.objects) ?? Number.POSITIVE_INFINITY;
  }
  for (const { dict, unpacked } of replacements.values()) {
    if (dict['/Filter'] === '/DCTDecode') continue;
    charge += unpacked ?? Number.POSITIVE_INFINITY;
  }
  return charge;
}

/** A stream's stated length: a number, or a reference to one. */
export function statedLength(dict: Dict, objects: ReadonlyMap<string, ObjectEntry>): number | undefined {
  const length = dict['/Length'];
  if (typeof length === 'number') return length;
  if (isRef(length)) {
    const entry = objects.get(length);
    if (entry && 'value' in entry && typeof entry.value === 'number') return entry.value;
  }
  return undefined;
}

/** A candidate picture with its object id and dictionary. */
export type Listed = { id: string; dict: Dict; candidate: Candidate };

/** Every stream object that `canShrink` takes, in the order the objects are listed. */
export function listCandidates(objects: ReadonlyMap<string, ObjectEntry>, context: PictureContext): Listed[] {
  const candidates: Listed[] = [];
  for (const [id, entry] of objects) {
    const dict = streamDict(entry);
    const candidate = dict ? canShrink(id, dict, context) : null;
    if (dict && candidate) candidates.push({ id, dict, candidate });
  }
  return candidates;
}
