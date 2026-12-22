// Compress to a target size: makes one PDF fit the size its page sets (100 KB to 2 MB, counted in thousands), by
// the owner's decisions of 24 Nov 2026: only pictures are made smaller, step by step ("Pictures only"); when the
// target cannot be reached the smallest file made is given and the page says so ("Give the smallest, say so");
// pictures stored without loss stay lossless ("No, keep them lossless").
//
// The pictures it may redo are Compress PDF's own candidates (`listCandidates` in ../shrink.ts), with a stated and a
// real length of at least 4 KB, at most the 10,000 largest, within a fixed budget of pixel work planned from the
// dictionaries before any raw data is read (`plan`). A ladder of seven steps runs from Compress PDF's own setting
// (150 pixels to the inch across the largest page, JPG quality 75) to a floor of 72 pixels to the inch and quality
// 40. Every picture is decoded once and measured at every step in one pass, keeping only sizes; the mildest step
// whose estimate fits within 99% of the target is written, and the written file's real size decides. At most three
// whole-file writes, each through `cappedWrite` with its own fresh qpdf. Text, drawings and fonts are written again
// by qpdf without loss; a password and restrictions are kept, as Compress PDF keeps them.

import { countJob, inspectPdf, spendBeforeWrite, spendOpening } from '../inspect';
import { PackAllowance, type PackGrant } from '../pack';
import type { OpeningAllowance } from '../opening';
import { freshQpdf, passwordFrom } from '../plain';
import { oneFileLimit, OutputLimit } from '../qpdf';
import { passwordArgsFor, rawBatches, readDictionaries, readRawStreams, writeUpdate, type Dict, type StreamReplacement } from '../qpdf-json';
import { fittedSize } from '../resample';
import {
  chargeKept,
  compressPackCharge,
  countHeld,
  decodeJpeg,
  decodeLossless as realDecodeLossless,
  encodeJpeg,
  encodeLossless as realEncodeLossless,
  jpegQuality,
  keepBelow,
  listCandidates,
  losslessOptionsFor,
  need,
  newDictionary,
  pictureContext,
  pixelLimit,
  pixelsPerInch,
  recompressProblem,
  statedLength,
  unpackedSize,
  type Candidate,
  type DecodedJpeg,
  type PictureDecoder,
  type RecompressCount,
} from '../shrink';
import type { JpegCanvasMaker } from '../thumbnail';
import type { Engine, EngineModule, EngineSignal, EngineTools, Inspector } from '../types';
import type { Fflate } from '../zlib';
import { acceptedTarget } from '../../widget/option-values';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate'] };

/**
 * The ladder, mildest first: pixels to the inch across the file's largest page, and the JPG quality as the canvas
 * encoder takes it. Step 1 is Compress PDF's own setting; step 7 is the floor, and nothing goes lower.
 */
export const ladder: readonly { ppi: number; quality: number }[] = [
  { ppi: pixelsPerInch, quality: jpegQuality },
  { ppi: 150, quality: 0.6 },
  { ppi: 120, quality: 0.55 },
  { ppi: 100, quality: 0.5 },
  { ppi: 100, quality: 0.4 },
  { ppi: 85, quality: 0.4 },
  { ppi: 72, quality: 0.4 },
];

/** The steps measured when the full plan is over the budget: 1, 4 and 7, counted from 0. */
export const cutSteps: readonly number[] = [0, 3, 6];

/**
 * The most pixel work a job may plan, in JPG pixels: every candidate's decoded and encoded pixels, over the
 * measuring pass and three writes at the step-1 sizes, summed. Calibrated in task 3.3 against a hostile JPG file and
 * a lossless worst case planned exactly at it, each to finish within 5 minutes in desktop Chromium.
 */
export const pixelWorkBudget = 12_000_000_000;

/**
 * What each byte of the file adds to the plan's budget, in the same units (bound-fflate-packing, stage 2, as Compress
 * PDF's lossless budget grows): a larger scanned file keeps its pictures, while a small crafted one stays bounded. 300
 * lets the 106 MB lossless scans plan all 12 pictures at every step; a crafted file of the slowest shape adds about
 * 0.5 s a MB in Node.
 */
export const pixelWorkPerByte = 300;

/** The plan's budget for a file of `size` bytes. */
export const pixelBudgetFor = (size: number): number => pixelWorkBudget + pixelWorkPerByte * size;

/**
 * How many JPG pixels one lossless pixel counts as, for each of its components: inflating, area averaging and deflating
 * run in our own JavaScript. 25 since bound-fflate-packing (stage 2; was 10, counted by pixels): a plan filling the budget
 * with lossless pictures of the slowest shape ends in about 20 s in Node, under the 30 s ceiling.
 */
export const losslessPixelCost = 25;

/** A step is chosen when its estimate is at most this share of the target. */
export const fitShare = 0.99;

/** A picture whose stated or real raw length is under this is left alone. */
export const minPictureBytes = 4 * 1024;

/** At most this many pictures, the largest by stated length, are candidates. */
export const maxCandidates = 10_000;

/** The most whole-file writes in one job. */
export const maxWrites = 3;

/** The sentences this engine throws. Fixed words: never a file's content, name or password. */
const oneFile = 'Compress to a target size takes one file.';
const unknownTarget = 'The target size was not one this tool knows.';
const tooLargeSize = 'A picture step was asked for a size larger than the picture.';

type Size = { width: number; height: number };

/** A candidate as the plan sees it: its kind, pixels and components from its dictionary, and its stated raw length. */
export type Planned = { id: string; kind: Candidate['kind']; width: number; height: number; components: number; stated: number };

/** What the plan keeps: the steps to measure (counted from 0), the candidates kept, and the planned work. */
export type Plan = { steps: number[]; kept: Planned[]; work: number };

/** The size a picture is drawn at under a step's pixel limit: its own when it is not larger. Never larger than its own. */
export function sizeUnder(picture: Size, limit: number): Size {
  if (Math.max(picture.width, picture.height) <= limit) return { width: picture.width, height: picture.height };
  return fittedSize(picture.width, picture.height, limit);
}

const pixels = (size: Size) => size.width * size.height;

/**
 * One candidate's planned work over the measuring pass and three writes, in JPG pixels. A JPG is decoded once per
 * pass (its frame's pixels) and encoded at each measured step, and at the step-1 size in each write. A lossless
 * picture is worked on only when some measured step scales it: inflated once per pass and scaled and deflated at
 * each distinct size, weighted by `losslessPixelCost` for each component, as our own code works on every byte (an RGB
 * picture three times a grey one's, as Compress PDF's `losslessWork` counts bytes; bound-fflate-packing, stage 2).
 */
export function workOf(candidate: Planned, limits: readonly number[], steps: readonly number[]): number {
  const own = pixels(candidate);
  const first = sizeUnder(candidate, limits[steps[0]!]!);
  if (candidate.kind === 'jpeg') {
    const encoded = steps.reduce((sum, step) => sum + pixels(sizeUnder(candidate, limits[step]!)), 0);
    return own + encoded + maxWrites * (own + pixels(first));
  }
  const scaled = new Map<string, number>();
  for (const step of steps) {
    if (Math.max(candidate.width, candidate.height) <= limits[step]!) continue;
    const size = sizeUnder(candidate, limits[step]!);
    scaled.set(`${size.width}x${size.height}`, pixels(size));
  }
  if (scaled.size === 0) return 0;
  const largest = Math.max(...scaled.values());
  const encoded = [...scaled.values()].reduce((sum, each) => sum + each, 0);
  return losslessPixelCost * candidate.components * (own + encoded + maxWrites * (own + largest));
}

/** The object number of an id `N G R`, for ties. */
const objectNumber = (id: string) => Number(id.split(' ')[0]);

/**
 * The plan, from dictionaries alone: every step and every candidate when the work fits `budget`; else only steps
 * 1, 4 and 7, and then, while still over, the lowest-priority candidates left alone (the smallest stated length
 * first, ties by the lower object number). It always fits in the end, with no candidate if need be.
 */
export function plan(candidates: readonly Planned[], limits: readonly number[], budget: number): Plan {
  const all = ladder.map((_, index) => index);
  const total = (steps: readonly number[]) => candidates.reduce((sum, each) => sum + workOf(each, limits, steps), 0);
  const full = total(all);
  if (full <= budget) return { steps: all, kept: [...candidates], work: full };
  const steps = [...cutSteps];
  let work = total(steps);
  const dropped = new Set<string>();
  const order = [...candidates].sort((a, b) => a.stated - b.stated || objectNumber(a.id) - objectNumber(b.id));
  for (const each of order) {
    if (work <= budget) break;
    work -= workOf(each, limits, steps);
    dropped.add(each.id);
  }
  return { steps, kept: candidates.filter((each) => !dropped.has(each.id)), work: Math.max(0, work) };
}

/** The steps the lossless picture work goes through; replaced by a test to count pixels without doing the work. */
export type LosslessSteps = { decode: typeof realDecodeLossless; encode: typeof realEncodeLossless };

/** Test-only knobs: a smaller budget, and the lossless steps. Left out, the constants and the real steps. */
export type TestKnobs = { budget?: number; lossless?: LosslessSteps };

/** One whole-file write: its step (counted from 0), its length, the length handed over for each measured picture, and F. */
export type WritePass = { step: number; length: number; handed: Map<string, number>; rest: number };

/** What `shrinkToBytes` found, for tests: the answer and how it was reached. */
export type Trace = {
  /** The new file, or undefined for no new file. */
  output: Uint8Array | undefined;
  /** The step of the file given, counted from 1; null with no measured picture or no file given. */
  step: number | null;
  /** Each step's estimate before any write, by step counted from 0; undefined for a step not measured. */
  estimates: (number | undefined)[];
  writes: number;
  plan: Plan | null;
  /** Each measured picture's size at each step, by step counted from 0. */
  sizes: Map<string, (number | undefined)[]>;
  passes: WritePass[];
};

/** A kept candidate, with its dictionary and what `canShrink` read from it. */
type Kept = Planned & { dict: Dict; candidate: Candidate };

/** Gives progress, never backwards: a reading at or below the last given is dropped. */
function monotone(onProgress: (signal: EngineSignal) => void) {
  let last = -1;
  return {
    picture(done: number, total: number) {
      onProgress({ stage: 'working', unit: 'picture', done, total });
    },
    writing(percent: number) {
      const rounded = Math.round(percent * 10) / 10;
      if (rounded <= last) return;
      last = rounded;
      onProgress({ stage: 'writing', percent: rounded });
    },
  };
}

/** Where each write's progress goes, from 75: its raw-data pass, then qpdf's write. */
const writeBands: readonly { pass: [number, number]; qpdf: [number, number] }[] = [
  { pass: [75, 86], qpdf: [86, 90] },
  { pass: [91, 93], qpdf: [93, 95] },
  { pass: [96, 97], qpdf: [97, 98] },
];

/**
 * Makes `file` fit `targetBytes` as the module comment says, and says how. The password goes only through
 * `passwordArgs`. A file at or under the target gives no file at once.
 */
export async function shrinkToBytes(
  file: Uint8Array,
  targetBytes: number,
  passwordArgs: readonly string[],
  tools: EngineTools,
  onProgress: (signal: EngineSignal) => void,
  knobs: TestKnobs = {},
): Promise<Trace> {
  const trace: Trace = { output: undefined, step: null, estimates: ladder.map(() => undefined), writes: 0, plan: null, sizes: new Map(), passes: [] };
  if (file.length <= targetBytes) return trace;
  const budget = knobs.budget ?? pixelBudgetFor(file.length);
  const lossless = knobs.lossless ?? { decode: realDecodeLossless, encode: realEncodeLossless };
  const progress = monotone(onProgress);
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });

  // Every dictionary, with no stream data. A JSON too large, or any problem, leaves every picture alone; the file is
  // still written again. The listing's qpdf is held only in this block, so it is let go before any picture is read.
  let dicts: ReturnType<typeof readDictionaries>;
  // Each step's limit, from a resolution of the fixed ladder only. All are undefined when no page has a usable box.
  let limits: number[] | undefined;
  // The candidates: Compress PDF's own, with a stated length of at least 4 KB, the 10,000 largest, then the plan.
  let kept: Kept[] = [];
  let count: RecompressCount;
  let opening: OpeningAllowance;
  // Whether raw reads were left unmade because the job's openings ran out.
  let openingsKept = false;
  {
    const listing = await freshQpdf(tools, file);
    // The opening count (bound-object-streams), on the listing's instance before qpdf opens the file. One opening is
    // held back for each write still to come (at most three): past the rest, no more raw reads or picture batches are
    // made, and what they would have changed is kept as it was, with the kept note.
    opening = await countJob(listing, file, passwordArgs, tools);
    spendOpening(opening);
    dicts = readDictionaries(listing, passwordArgs);
    const listed = dicts;
    const limitByPpi = new Map<number, number | undefined>();
    for (const { ppi } of ladder) if (!limitByPpi.has(ppi)) limitByPpi.set(ppi, listed ? pixelLimit(listed.objects, ppi) : undefined);
    const stepLimits = ladder.map(({ ppi }) => limitByPpi.get(ppi));
    limits = stepLimits.every((limit): limit is number => limit !== undefined) ? stepLimits : undefined;
    if (listed && limits) {
      const found = listCandidates(listed.objects, pictureContext(listed.objects)).flatMap(({ id, dict, candidate }) => {
        const stated = statedLength(dict, listed.objects);
        if (stated === undefined || !Number.isFinite(stated) || stated < minPictureBytes) return [];
        return [{ id, dict, candidate, kind: candidate.kind, width: candidate.width, height: candidate.height, components: candidate.components, stated }];
      });
      const largest = new Set(
        [...found]
          .sort((a, b) => b.stated - a.stated || objectNumber(a.id) - objectNumber(b.id))
          .slice(0, maxCandidates)
          .map((each) => each.id),
      );
      const chosen = found.filter((each) => largest.has(each.id));
      trace.plan = plan(chosen, limits, budget);
      const keptIds = new Set(trace.plan.kept.map((each) => each.id));
      kept = chosen.filter((each) => keptIds.has(each.id));
    }
    // The --recompress-flate count (bound-stream-unpacking, design decision 7), once per job before the first write, on
    // the listing's qpdf: every Flate stream but the kept pictures, whose raw data the measuring pass reads and counts.
    const held = opening;
    count = await recompressProblem(listing, passwordArgs, dicts, new Set(kept.map(({ id }) => id)), file.length, tools, () => spendBeforeWrite(held, maxWrites));
  }
  const jobOpening = opening;
  // Writes not yet made, each with an opening held back for it.
  let writesLeft = maxWrites;
  const max = dicts?.max ?? 0;
  // One packing allowance for the job: each of its at most three writes asks a grant from it.
  const allowance = new PackAllowance(file.length);
  const steps = trace.plan?.steps ?? [];
  const byId = new Map(kept.map((each) => [each.id, each]));
  const needsJpeg = kept.some((each) => each.kind === 'jpeg');
  const needsLossless = kept.some((each) => each.kind === 'lossless');
  const decoder = needsJpeg ? await need<PictureDecoder>(tools, 'decodePicture') : undefined;
  const canvases = needsJpeg ? await need<JpegCanvasMaker>(tools, 'canvas') : undefined;
  const fflate = needsLossless ? await need<Fflate>(tools, 'fflate') : undefined;
  // Each lossless picture's packing level, settled once here, before the first deflate (bound-fflate-packing, design
  // decision 4): one deflate grant covering every encode it may make (each distinct size measured once, and the
  // largest written in each of the at most three writes), asked largest first. Every encode of the picture uses it,
  // so its measured and written sizes are packed at the same level, under a grant or past the allowance.
  const grants = new Map<string, PackGrant | undefined>();
  if (limits) {
    const encodes = kept.flatMap((picture) => {
      if (picture.kind !== 'lossless') return [];
      const sizes = new Map<string, number>();
      for (const step of steps) {
        if (Math.max(picture.width, picture.height) <= limits[step]!) continue;
        const size = sizeUnder(picture, limits[step]!);
        sizes.set(`${size.width}x${size.height}`, unpackedSize(size, picture.candidate));
      }
      if (sizes.size === 0) return [];
      const each = [...sizes.values()];
      return [{ id: picture.id, bytes: each.reduce((sum, bytes) => sum + bytes, 0) + maxWrites * Math.max(...each), uses: sizes.size + maxWrites }];
    });
    encodes.sort((a, b) => b.bytes - a.bytes || objectNumber(a.id) - objectNumber(b.id));
    for (const { id, bytes, uses } of encodes) grants.set(id, allowance.deflateGrant(bytes, uses));
  }
  // Pictures that threw, or that a step cannot redo, are left alone in every later pass.
  const skipped = new Set<string>();
  const rawLength = new Map<string, number>();

  /** The size each step draws `picture` at, never larger than its own. */
  const sizeAt = (picture: Kept, step: number): Size => {
    const size = sizeUnder(picture, limits![step]!);
    // Belt and braces: `sizeUnder` never gives a larger size, so this cannot happen; it is kept so a later change cannot ask for one.
    if (size.width > picture.width || size.height > picture.height) throw new Error(tooLargeSize);
    return size;
  };

  /** A JPG decoded once, at the step-1 size, whatever steps are asked of it afterwards. */
  const decodeJpg = (raw: Uint8Array, picture: Kept) => decodeJpeg(raw, picture.candidate, sizeAt(picture, steps[0]!), decoder!);

  /** A decoded JPG at one step: its data when the encoder wrote one usable frame of the step's size; else undefined. */
  const jpegAt = async (decoded: DecodedJpeg, picture: Kept, step: number) => {
    const size = sizeAt(picture, step);
    // Belt and braces: every step's limit is at most step 1's, so this cannot happen either; kept for the same reason.
    if (size.width > decoded.width || size.height > decoded.height) throw new Error(tooLargeSize);
    const written = await encodeJpeg(decoded, size, ladder[step]!.quality, canvases!);
    if (!written || (picture.candidate.components === 3 && written.components !== 3)) return undefined;
    return { size, ...written };
  };

  /** Each raw-data pass reads the kept pictures not skipped, in bounded batches, each by its own fresh qpdf. */
  async function* rawPass(): AsyncGenerator<[Kept, Uint8Array]> {
    const wanted = kept.filter((each) => !skipped.has(each.id));
    const allowed: string[][] = [];
    for (const batch of rawBatches(wanted.map(({ id, stated }) => ({ id, length: stated })))) {
      if (!spendBeforeWrite(jobOpening, writesLeft)) {
        openingsKept = true;
        break;
      }
      allowed.push(batch);
    }
    for await (const batch of readRawStreams(() => freshQpdf(tools, file), passwordArgs, allowed)) {
      for (const [id, raw] of batch) {
        const picture = byId.get(id);
        // The raw data is let go as soon as its picture is done.
        batch.delete(id);
        if (!picture || skipped.has(id)) continue;
        // A picture whose real raw data is under 4 KB is left alone in every pass, and is unpacked again by
        // --recompress-flate: counted from the raw data in hand (stage 2, task 7.3; an AES stream's stated length
        // passes 4 KB while its data is under it).
        if (raw.length < minPictureBytes) {
          await countHeld(count, id, raw, tools);
          skipped.add(id);
          continue;
        }
        yield [picture, raw];
      }
    }
  }

  // ---- Measure: one pass, each picture decoded once and measured at every planned step, keeping only sizes.
  if (kept.length > 0) {
    let done = 0;
    const total = kept.length;
    for await (const [picture, raw] of rawPass()) {
      progress.picture(++done, total);
      rawLength.set(picture.id, raw.length);
      let sizes: (number | undefined)[] | undefined;
      try {
        sizes = await measure(picture, raw);
        if (sizes) trace.sizes.set(picture.id, sizes);
        else skipped.add(picture.id);
      } catch {
        // A picture the browser or our code cannot redo is left as it was, in every pass.
        skipped.add(picture.id);
      }
      // A picture some planned step leaves as it was is unpacked again by --recompress-flate in that write: counted
      // from the raw data in hand, before the first write.
      if (!sizes || steps.some((step) => (sizes[step] ?? raw.length) >= raw.length)) await countHeld(count, picture.id, raw, tools);
    }
    if (done < total) progress.picture(total, total);
  }
  // Every held picture not yet counted is unpacked again by --recompress-flate in some write unless every planned step
  // replaces it: one no pass gave counts at its dictionary bound (stage 2, task 7.3).
  chargeKept(count, new Set([...trace.sizes].filter(([id, sizes]) => steps.every((step) => (sizes[step] ?? Number.POSITIVE_INFINITY) < (rawLength.get(id) ?? 0))).map(([id]) => id)));

  async function measure(picture: Kept, raw: Uint8Array): Promise<(number | undefined)[] | undefined> {
    const sizes: (number | undefined)[] = ladder.map(() => undefined);
    if (picture.kind === 'jpeg') {
      const decoded = await decodeJpg(raw, picture);
      if (!decoded) return undefined;
      try {
        for (const step of steps) {
          const written = await jpegAt(decoded, picture, step);
          sizes[step] = written ? Math.min(raw.length, written.bytes.length) : raw.length;
        }
      } finally {
        decoded.picture.close();
      }
      return sizes;
    }
    // A lossless picture is inflated only when some step scales it, and each distinct size is stored once.
    const scales = steps.some((step) => Math.max(picture.width, picture.height) > limits![step]!);
    const decoded = scales ? lossless.decode(raw, picture.candidate, fflate!.Inflate) : undefined;
    if (scales && !decoded) return undefined;
    const bySize = new Map<string, number>();
    for (const step of steps) {
      if (!decoded || Math.max(picture.width, picture.height) <= limits![step]!) {
        sizes[step] = raw.length;
        continue;
      }
      const size = sizeAt(picture, step);
      const key = `${size.width}x${size.height}`;
      if (!bySize.has(key)) bySize.set(key, lossless.encode(decoded, size, fflate!, grants.get(picture.id)).length);
      sizes[step] = Math.min(raw.length, bySize.get(key)!);
    }
    return sizes;
  }

  // Past the count's budget, or with no listing, every write leaves out --recompress-flate, and the result says so,
  // once, before the first write that leaves it out.
  let said = false;
  const sayKept = () => {
    if (!(count.over || openingsKept) || said) return;
    said = true;
    onProgress({ stage: 'kept' });
  };
  sayKept();

  // ---- Choose: estimate(s) = F + Σ size[i][s], with F0 = the input less the measured pictures' raw data.
  // A picture that cannot be redone in a write, though it was measured, leaves the measured set at once: its raw data
  // then counts in F, so every later estimate is still made from what was written.
  let measured = [...trace.sizes.keys()];
  const unmeasure = (id: string) => {
    trace.sizes.delete(id);
    measured = measured.filter((each) => each !== id);
  };
  const sum = (step: number) => measured.reduce((total, id) => total + trace.sizes.get(id)![step]!, 0);
  const f0 = file.length - measured.reduce((total, id) => total + rawLength.get(id)!, 0);
  for (const step of steps) trace.estimates[step] = f0 + sum(step);
  const fitLine = fitShare * targetBytes;
  /** The mildest of `among` whose estimate with `rest` fits within 99% of the target. */
  const mildestFitting = (among: readonly number[], rest: number) => among.find((step) => rest + sum(step) <= fitLine);
  /** The step of `among` with the smallest estimate with `rest`, the milder on a tie. */
  const smallest = (among: readonly number[], rest: number) =>
    among.reduce<number | undefined>((best, step) => (best === undefined || rest + sum(step) < rest + sum(best) ? step : best), undefined);

  // ---- Write: a raw-data pass encodes each measured picture at the step with the same functions, then one capped write.
  async function write(step: number | null, cap: number, band: (typeof writeBands)[number]): Promise<{ bytes: Uint8Array; handed: Map<string, number> }> {
    const replacements = new Map<string, StreamReplacement>();
    const handed = new Map<string, number>();
    const dropped: string[] = [];
    const scale = ([from, to]: [number, number], share: number) => from + (to - from) * Math.min(1, Math.max(0, share));
    progress.writing(band.pass[0]);
    if (step !== null && measured.length > 0) {
      let done = 0;
      const total = measured.length;
      for await (const [picture, raw] of rawPass()) {
        if (!trace.sizes.has(picture.id)) continue;
        progress.writing(scale(band.pass, ++done / total));
        let replacement: StreamReplacement | undefined;
        let failed = false;
        try {
          replacement = await redo(picture, raw, step);
        } catch {
          replacement = undefined;
          failed = true;
          skipped.add(picture.id);
        }
        // The length handed over, recorded here, before writeUpdate empties the map.
        handed.set(picture.id, replacement ? replacement.data.length : raw.length);
        if (replacement) replacements.set(picture.id, replacement);
        else {
          // A picture this write keeps as it was after a good measure is counted before the write (stage 2, task 7.3).
          await countHeld(count, picture.id, raw, tools);
          // Measured smaller than written, or thrown: no longer measured (it is written at its raw length).
          if (failed || trace.sizes.get(picture.id)![step]! < raw.length) dropped.push(picture.id);
        }
      }
    }
    for (const id of dropped) unmeasure(id);
    // A measured picture a pass gave no data for is still counted, at its raw length, so F stays exact.
    for (const id of measured) if (!handed.has(id)) handed.set(id, rawLength.get(id)!);
    // Held pictures this write keeps as they were and no pass counted are counted at their dictionary bound.
    chargeKept(count, new Set(replacements.keys()));
    sayKept();
    progress.writing(band.qpdf[0]);
    // A fresh qpdf, once the reading ones are let go.
    // Each write's packing grant, from the job's one allowance, counted on the listing (bound-qpdf-packing).
    const pack = allowance.grant(compressPackCharge(count, dicts, replacements));
    writesLeft = Math.max(0, writesLeft - 1);
    spendOpening(jobOpening);
    const bytes = writeUpdate(
      await freshQpdf(tools, file),
      passwordArgs,
      max,
      replacements,
      losslessOptionsFor(count.over),
      {
        bytes: cap,
        onWriting: (percent) => progress.writing(scale(band.qpdf, percent / 100)),
      },
      pack,
    );
    replacements.clear();
    return { bytes, handed };
  }

  async function redo(picture: Kept, raw: Uint8Array, step: number): Promise<StreamReplacement | undefined> {
    if (picture.kind === 'jpeg') {
      const decoded = await decodeJpg(raw, picture);
      if (!decoded) return undefined;
      let written: Awaited<ReturnType<typeof jpegAt>>;
      try {
        written = await jpegAt(decoded, picture, step);
      } finally {
        decoded.picture.close();
      }
      // Used only when smaller.
      if (!written || written.bytes.length >= raw.length) return undefined;
      // A grey picture comes back from the canvas as an RGB JPG; its pixels stay grey.
      const space = picture.candidate.deviceGray && written.components === 3 ? '/DeviceRGB' : undefined;
      return { dict: newDictionary(picture.dict, written.size, '/DCTDecode', space), data: written.bytes };
    }
    if (Math.max(picture.width, picture.height) <= limits![step]!) return undefined;
    const decoded = lossless.decode(raw, picture.candidate, fflate!.Inflate);
    if (!decoded) return undefined;
    const size = sizeAt(picture, step);
    const data = lossless.encode(decoded, size, fflate!, grants.get(picture.id));
    if (data.length >= raw.length) return undefined;
    return { dict: newDictionary(picture.dict, size, '/FlateDecode'), data, unpacked: unpackedSize(size, picture.candidate) };
  }

  const record = (step: number | null, bytes: Uint8Array, handed: Map<string, number>): number => {
    const rest = bytes.length - measured.reduce((total, id) => total + handed.get(id)!, 0);
    if (step !== null) trace.passes.push({ step, length: bytes.length, handed, rest });
    trace.writes += 1;
    return rest;
  };

  // With no measured picture, one write, with no replacements.
  if (measured.length === 0) {
    const { bytes } = await write(null, oneFileLimit(file.length), writeBands[0]!);
    trace.writes = 1;
    trace.output = answer(bytes);
    return trace;
  }

  // Write 1: the mildest step whose estimate fits, or the step with the smallest estimate. Capped at 2 × input + 16 MB.
  const chosen = mildestFitting(steps, f0) ?? smallest(steps, f0)!;
  // Only the best file is held between writes: write 1's result goes straight into `best`.
  let best: { bytes: Uint8Array; step: number };
  let rest: number;
  {
    const { bytes, handed } = await write(chosen, oneFileLimit(file.length), writeBands[0]!);
    rest = record(chosen, bytes, handed);
    best = { bytes, step: chosen };
  }
  const written = new Set([chosen]);

  if (best.bytes.length <= targetBytes) {
    // Write 1 fits: a milder step estimated to fit is tried once, capped at the target.
    const milder = mildestFitting(
      steps.filter((step) => step < chosen),
      rest,
    );
    if (milder !== undefined) {
      try {
        const second = await write(milder, targetBytes, writeBands[1]!);
        record(milder, second.bytes, second.handed);
        if (second.bytes.length <= targetBytes) best = { bytes: second.bytes, step: milder };
      } catch (error) {
        // A write stopped by its cap loses: the best file so far is kept.
        if (!(error instanceof OutputLimit)) throw error;
        trace.writes += 1;
      }
    }
  } else {
    // Write 1 is over: stronger steps, at most two more writes, each capped at the best so far.
    let last = chosen;
    while (trace.writes < maxWrites && best.bytes.length > targetBytes) {
      const later = steps.filter((step) => step > last && !written.has(step));
      let next = mildestFitting(later, rest);
      if (next === undefined) {
        const least = smallest(later, rest);
        // Nothing stronger is estimated to be smaller than what was just written: nothing more is written.
        if (least === undefined || rest + sum(least) >= rest + sum(last)) break;
        next = least;
      }
      written.add(next);
      let made: Awaited<ReturnType<typeof write>>;
      try {
        made = await write(next, best.bytes.length, writeBands[trace.writes]!);
      } catch (error) {
        if (!(error instanceof OutputLimit)) throw error;
        trace.writes += 1;
        break;
      }
      rest = record(next, made.bytes, made.handed);
      last = next;
      if (made.bytes.length < best.bytes.length || made.bytes.length <= targetBytes) best = { bytes: made.bytes, step: next };
    }
  }

  trace.output = answer(best.bytes);
  trace.step = trace.output ? best.step + 1 : null;
  return trace;

  /** Any file at or under the target is given; else the smallest, when at most 99% of the input; else none. */
  function answer(bytes: Uint8Array): Uint8Array | undefined {
    if (bytes.length <= targetBytes) return bytes;
    return bytes.length <= file.length * keepBelow ? bytes : undefined;
  }
}

type Options = { passwords?: unknown; target?: unknown };

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const target = acceptedTarget(options.target);
  if (!target) throw new Error(unknownTarget);
  const file = files[0];
  if (!file || files.length !== 1) throw new Error(oneFile);
  const { output } = await shrinkToBytes(file, target.bytes, passwordArgsFor(passwordFrom(options)), tools, onProgress);
  // No 100% here: the result follows at once, and a full bar beside "Writing" would say the work is done before it is.
  return output ? [output] : [];
};

export const inspect: Inspector = inspectPdf;
