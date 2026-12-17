// Compress's `--recompress-flate` (bound-stream-unpacking, task 1.7, design decision 7): on a small file whose one
// Flate stream carries a costly predictor, Compress PDF and Compress to a target size count every Flate stream before
// their first write and, past the budget, write without `--recompress-flate`, say so through the kept note, and still
// give a file that passes qpdf's check, within a same-run reference. A file whose dictionaries cannot be listed is
// written without the option too. Imports nothing from repack.ts, so it runs against main to fail first.

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { run as compressRun } from '../../src/engines/tools/compress-pdf';
import { run as targetRun } from '../../src/engines/tools/compress-to-target';
import type { EngineTools, Progress } from '../../src/engines/types';
import { nodeInflate } from './listing-estimate-helpers';
import { latin1, once } from './repack-helpers';
import { writePdf, type Objects } from './page-tree-helpers';
import { qpdfOn } from './repair-helpers';
import { recordingTools } from './stamp-helpers';
import { pictureDecoder, jpegCanvasMaker } from './thumbnail-helpers';

/** Recording tools with the browser's decompressor and the picture helpers, as the worker gives them. */
function recorded(): { tools: EngineTools; calls: string[][][] } {
  const recording = recordingTools();
  return {
    tools: { ...recording.tools, inflateStream: async () => ({ start: nodeInflate }), decodePicture: async () => pictureDecoder, canvas: async () => jpegCanvasMaker },
    calls: recording.calls,
  };
}

const recompressing = (calls: string[][][]) => calls.flat().filter((args) => args.includes('--recompress-flate'));

/** A stream object of `data` with `dict` before its length. */
const stream = (dict: string, data: Uint8Array) => `<< ${dict} /Length ${data.length} >>\nstream\n${latin1(Buffer.from(data))}\nendstream`;

/**
 * A one-page file whose drawing names three forms: a 1-bit, 8-column TIFF predictor stream (the costliest measured
 * shape) over 72 MiB of zeros, packed to about 70 KB; with `rest`, 60 KB of random bytes stored as they are and 64 KB
 * of repeated drawing stored unpacked, which qpdf compresses, so the result is smaller and still over 100 KB.
 */
function predictorFile(predicted: boolean, rest: boolean): Uint8Array {
  return once(`compress ${predicted} ${rest}`, () => {
    const zeros = deflateSync(Buffer.alloc(72 * 1024 * 1024), { level: 9 });
    const heavy = predicted
      ? stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Filter /FlateDecode /DecodeParms << /Predictor 2 /Colors 1 /BitsPerComponent 1 /Columns 8 >>', zeros)
      : // The reference: the same size of random bytes under one plain Flate step, cheap to unpack and pack again.
        stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Filter /FlateDecode', deflateSync(randomBytes(zeros.length), { level: 0 }));
    const objects: Objects = new Map([
      [1, '<< /Type /Catalog /Pages 2 0 R >>'],
      [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
      [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /XObject << /A 5 0 R /B 6 0 R /C 7 0 R >> >> >>'],
      [4, stream('', Buffer.from('/A Do /B Do /C Do\n'))],
      [5, heavy],
      [6, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', rest ? randomBytes(60 * 1024) : Buffer.from(''))],
      [7, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', Buffer.from((rest ? '0 0 m 1 1 l S\n'.repeat(4681) : '')))],
    ]);
    return writePdf(objects);
  });
}

/** Runs `job`, gives its outputs, the progress it sent and how long it took. */
async function timed(job: (onProgress: (progress: Progress) => void) => Promise<Uint8Array[]>): Promise<{ outputs: Uint8Array[]; progress: Progress[]; ms: number }> {
  const progress: Progress[] = [];
  const begun = performance.now();
  const outputs = await job((step) => progress.push(step));
  return { outputs, progress, ms: performance.now() - begun };
}

/** The same-run reference rule (as entries 53 and 54): within 1.5 times the reference plus 200 ms, under a 10 s ceiling. */
function expectWithinReference(crafted: number, reference: number): void {
  expect(crafted).toBeLessThan(10_000);
  expect(crafted).toBeLessThanOrEqual(1.5 * reference + 200);
}

const kept = (progress: Progress[]) => progress.filter((step) => (step.stage as string) === 'kept');

describe('task 1.7: the compress tools on the predictor file', () => {
  test('Compress PDF writes without --recompress-flate, says so first, and the result passes qpdf --check', async () => {
    const file = predictorFile(true, true);
    expect(file.length).toBeGreaterThan(100 * 1024);
    const reference = await timed((onProgress) => compressRun([predictorFile(false, true)], {}, onProgress, recorded().tools));
    const job = recorded();
    const crafted = await timed((onProgress) => compressRun([file], {}, onProgress, job.tools));
    expect(recompressing(job.calls)).toEqual([]);
    // The note is said before anything is written: the first progress the job sends.
    expect(kept(crafted.progress)).toHaveLength(1);
    expect(crafted.progress.findIndex((step) => (step.stage as string) === 'kept')).toBeLessThan(crafted.progress.findIndex((step) => step.stage === 'writing'));
    expect(crafted.outputs).toHaveLength(1);
    expect((await qpdfOn(crafted.outputs[0]!, ['--check'])).code).toBe(0);
    // The ordinary file is still written with the option, and says nothing.
    expect(kept(reference.progress)).toEqual([]);
    expectWithinReference(crafted.ms, reference.ms);
  }, 120_000);

  test('a file that cannot be made smaller gives no file, with the note', async () => {
    const job = recorded();
    const crafted = await timed((onProgress) => compressRun([predictorFile(true, false)], {}, onProgress, job.tools));
    expect(crafted.outputs).toEqual([]);
    expect(kept(crafted.progress)).toHaveLength(1);
    expect(recompressing(job.calls)).toEqual([]);
    expect(crafted.ms).toBeLessThan(10_000);
  }, 120_000);

  test('Compress to a target size: an over-target result with the note, and no write with --recompress-flate', async () => {
    const file = predictorFile(true, true);
    const reference = await timed((onProgress) => targetRun([predictorFile(false, true)], { target: '100kb' }, onProgress, recorded().tools));
    const job = recorded();
    const crafted = await timed((onProgress) => targetRun([file], { target: '100kb' }, onProgress, job.tools));
    expect(recompressing(job.calls)).toEqual([]);
    expect(kept(crafted.progress)).toHaveLength(1);
    expect(crafted.outputs).toHaveLength(1);
    expect(crafted.outputs[0]!.length).toBeGreaterThan(100_000);
    expect((await qpdfOn(crafted.outputs[0]!, ['--check'])).code).toBe(0);
    expectWithinReference(crafted.ms, reference.ms);
  }, 120_000);

  test('a file whose dictionaries cannot be listed is written without the option, with the note', async () => {
    // A 140 KB file whose listing passes the 64 MiB cap (fix-listing-estimate's crafted file).
    const bomb = new Uint8Array(readFileSync(join(__dirname, '../fixtures/compress-json-bomb.pdf')));
    for (const job of [
      (onProgress: (progress: Progress) => void, tools: EngineTools) => compressRun([bomb], {}, onProgress, tools),
      (onProgress: (progress: Progress) => void, tools: EngineTools) => targetRun([bomb], { target: '100kb' }, onProgress, tools),
    ]) {
      const recording = recorded();
      const done = await timed((onProgress) => job(onProgress, recording.tools));
      expect(recompressing(recording.calls)).toEqual([]);
      expect(kept(done.progress)).toHaveLength(1);
    }
  }, 120_000);
});
