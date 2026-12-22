// Compress PDF: makes one PDF smaller, with our own recompression on qpdf, by
// the owner's decision of 13 Nov 2026 (no Ghostscript).
//
// First, pictures are made smaller where that saves space. Only pictures this
// file can safely redo are candidates (`canShrink`): 8-bit grey or RGB, a JPG
// (/DCTDecode) or stored without loss (/FlateDecode), with no key outside a
// short list, not a mask, and at most 50 million pixels. Everything else is
// left exactly as it was. A candidate's raw data is read in bounded batches,
// and decoded only within our own limits: a JPG's own frame must match its
// dictionary before the browser decodes it, and lossless data is inflated with
// a cap at exactly the size it should have. The picture steps are in
// `../shrink.ts`, shared with other tools that make pictures smaller.
//
// Then qpdf writes the whole file again without loss: object streams, every
// compressed stream compressed again, uncompressed streams compressed, and
// resources nothing uses removed. It packs at level 6 when what it packs,
// counted on the listing, fits the job's packing allowance, and at level 1 past
// it (bound-qpdf-packing). A file opened with its
// password is written with the same password and restrictions. The file is
// written afresh, so earlier saved versions inside it are not kept and a
// digital signature stops being valid, as the page says.
//
// When the result is not at least 1% smaller, the engine gives no file, and
// the page says the file could not be made smaller.

import { countJob, inspectPdf, spendBeforeWrite, spendOpening } from '../inspect';
import type { OpeningAllowance } from '../opening';
import { PackAllowance } from '../pack';
import { freshQpdf, passwordFrom } from '../plain';
import { passwordArgsFor, rawBatches, readDictionaries, readRawStreams, writeUpdate, type Dictionaries, type StreamReplacement } from '../qpdf-json';
import {
  chargeKept,
  compressPackCharge,
  countHeld,
  keepBelow,
  listCandidates,
  losslessBudgetFor,
  losslessOptionsFor,
  need,
  pastLosslessBudget,
  pictureContext,
  pixelLimit,
  recompressProblem,
  shrinkJpeg,
  shrinkLossless,
  statedLength,
  type PictureDecoder,
  type RecompressCount,
} from '../shrink';
import type { JpegCanvasMaker } from '../thumbnail';
import type { Engine, EngineModule, Inspector } from '../types';
import type { Fflate } from '../zlib';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate'] };

type Options = { passwords?: unknown };

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Compress takes one file.');
  const passwordArgs = passwordArgsFor(passwordFrom(options));
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });

  const replacements = new Map<string, StreamReplacement>();
  // One packing allowance for the job, made before the first deflate. A lossless picture asks it for a deflate grant once
  // it decodes only when the final write will not pack it again (`count.over`: no --recompress-flate); otherwise our
  // deflate packs it at level 1 and the final write, which repacks it under --recompress-flate, keeps the allowance
  // (bound-fflate-packing, design decision 2 and stage 2).
  const allowance = new PackAllowance(file.length);
  let max = 0;
  let dicts: Dictionaries | null;
  let limit: number | undefined;
  let candidates: ReturnType<typeof candidatesOf> = [];
  // Lossless pictures past the job's lossless work budget, left as they were (bound-fflate-packing, design decision 6).
  let pastBudget = new Set<string>();
  let count: RecompressCount;
  let opening: OpeningAllowance;
  // Whether picture batches were left unread because the job's openings ran out.
  let openingsKept = false;
  {
    // Every dictionary, with no stream data. A JSON too large, or any problem, skips the pictures; the file is still
    // written again. The qpdf is held only in this block, so it is let go before the candidates' raw data is read.
    const listing = await freshQpdf(tools, file);
    // The opening count (bound-object-streams), on the listing's instance before qpdf opens the file. One opening is
    // always held back for the final write: past the rest, no more raw reads or picture batches are made, and what
    // they would have changed is kept as it was, with the kept note.
    opening = await countJob(listing, file, passwordArgs, tools);
    spendOpening(opening);
    dicts = readDictionaries(listing, passwordArgs);
    limit = dicts ? pixelLimit(dicts.objects) : undefined;
    if (dicts && limit !== undefined) {
      candidates = candidatesOf(dicts);
      pastBudget = pastLosslessBudget(candidates, limit, losslessBudgetFor(file.length));
      candidates = candidates.filter(({ id }) => !pastBudget.has(id));
    }
    // The --recompress-flate count (bound-stream-unpacking, design decision 7), on the listing's qpdf: every Flate
    // stream but the picture candidates, whose raw data this job reads itself and counts when it keeps one as it was.
    // Pictures past the lossless work budget are held too: never read, they count at their dictionary bound.
    const held = opening;
    count = await recompressProblem(listing, passwordArgs, dicts, new Set([...candidates.map(({ id }) => id), ...pastBudget]), file.length, tools, () => spendBeforeWrite(held));
  }
  if (dicts && limit !== undefined) {
    max = dicts.max;
    const { objects } = dicts;
    const total = candidates.length;
    if (total > 0) {
      const byId = new Map(candidates.map((each) => [each.id, each]));
      const needsJpeg = candidates.some((each) => each.candidate.kind === 'jpeg');
      const needsLossless = candidates.some((each) => each.candidate.kind === 'lossless');
      const decoder = needsJpeg ? await need<PictureDecoder>(tools, 'decodePicture') : undefined;
      const canvases = needsJpeg ? await need<JpegCanvasMaker>(tools, 'canvas') : undefined;
      const fflate = needsLossless ? await need<Fflate>(tools, 'fflate') : undefined;
      const batches = rawBatches(candidates.map(({ id, dict }) => ({ id, length: statedLength(dict, objects) })));
      let done = 0;
      const held = opening;
      // A batch is read only while one more opening and the final write's still fit the job's allowance.
      const allowed: string[][] = [];
      for (const batch of batches) {
        if (!spendBeforeWrite(held)) {
          openingsKept = true;
          break;
        }
        allowed.push(batch);
      }
      for await (const batch of readRawStreams(() => freshQpdf(tools, file), passwordArgs, allowed)) {
        for (const [id, raw] of batch) {
          const found = byId.get(id);
          // readRawStreams gives only ids it was asked for; anything else is left alone.
          if (!found) continue;
          const { dict, candidate } = found;
          onProgress({ stage: 'working', unit: 'picture', done: ++done, total });
          let replacement: StreamReplacement | undefined;
          try {
            replacement =
              candidate.kind === 'jpeg'
                ? await shrinkJpeg(raw, dict, candidate, limit, decoder!, canvases!)
                : shrinkLossless(raw, dict, candidate, limit, fflate!, count.over ? allowance : undefined, !count.over);
          } catch {
            // A picture the browser or our code cannot redo is left as it was.
            replacement = undefined;
          }
          if (replacement) replacements.set(id, replacement);
          // A picture kept as it was is unpacked again by --recompress-flate: counted from the raw data in hand.
          else await countHeld(count, id, raw, tools);
          // The raw data is let go as soon as its picture is done.
          batch.delete(id);
        }
      }
      // Streams a batch gave no data for are left as they were, and still count, so the line reaches its total.
      if (done < total) onProgress({ stage: 'working', unit: 'picture', done: total, total });
    }
  }
  // Every candidate left as it was and not yet counted (a batch gave no data for it, or it was past the lossless work
  // budget and never read) counts at its dictionary bound (stage 2, task 7.3).
  chargeKept(count, new Set(replacements.keys()));

  // Past the count's budget, or with no listing, the file is written without --recompress-flate; past the lossless work
  // budget, some pictures were left as they were: either way the result says so.
  if (count.over || pastBudget.size > 0 || openingsKept) onProgress({ stage: 'kept' });
  onProgress({ stage: 'writing', percent: 75 });
  // The write's packing grant, counted on the listing before the replacements are handed to qpdf (bound-qpdf-packing).
  const pack = allowance.grant(compressPackCharge(count, dicts, replacements));
  // A fresh qpdf, once the reading ones are let go.
  spendOpening(opening);
  const output = writeUpdate(await freshQpdf(tools, file), passwordArgs, max, replacements, losslessOptionsFor(count.over), undefined, pack);
  replacements.clear();
  // No 100% here: the result follows at once, and a full bar beside "Writing" would say the work is done before it is.
  return output.length <= file.length * keepBelow ? [output] : [];
};

/** The picture candidates of a listing. */
function candidatesOf(dicts: Dictionaries) {
  return listCandidates(dicts.objects, pictureContext(dicts.objects));
}

export const inspect: Inspector = inspectPdf;
