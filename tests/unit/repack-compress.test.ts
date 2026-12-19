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
import { decodeLossless, encodeLossless } from '../../src/engines/shrink';
import { run as targetRun, shrinkToBytes } from '../../src/engines/tools/compress-to-target';
import type { EngineSignal, EngineTools } from '../../src/engines/types';
import { nodeInflate } from './listing-estimate-helpers';
import { nearWhiteScan, withGrants } from './packing-helpers';
import { basePlain, buildPdf } from './opening-helpers';
import { latin1, once } from './repack-helpers';
import { protectedCopy, writePdf, type Objects } from './page-tree-helpers';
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
async function timed(job: (onProgress: (progress: EngineSignal) => void) => Promise<Uint8Array[]>): Promise<{ outputs: Uint8Array[]; progress: EngineSignal[]; ms: number }> {
  const progress: EngineSignal[] = [];
  const begun = performance.now();
  const outputs = await job((step) => progress.push(step));
  return { outputs, progress, ms: performance.now() - begun };
}

/** The same-run reference rule (as entries 53 and 54): within 1.5 times the reference plus 200 ms, under a 10 s ceiling. */
function expectWithinReference(crafted: number, reference: number): void {
  expect(crafted).toBeLessThan(10_000);
  expect(crafted).toBeLessThanOrEqual(1.5 * reference + 200);
}

const kept = (progress: EngineSignal[]) => progress.filter((step) => step.stage === 'kept');

describe('task 1.7: the compress tools on the predictor file', () => {
  test('Compress PDF writes without --recompress-flate, says so first, and the result passes qpdf --check', async () => {
    const file = predictorFile(true, true);
    expect(file.length).toBeGreaterThan(100 * 1024);
    const referenceJob = recorded();
    const reference = await timed((onProgress) => compressRun([predictorFile(false, true)], {}, onProgress, referenceJob.tools));
    const job = recorded();
    const crafted = await timed((onProgress) => compressRun([file], {}, onProgress, job.tools));
    expect(recompressing(job.calls)).toEqual([]);
    // No qpdf instance is added or left out: the job's requests do not depend on the count (stage 2 privacy, task 7.7).
    expect(job.calls.length).toBe(referenceJob.calls.length);
    // The note is said before anything is written: the first progress the job sends.
    expect(kept(crafted.progress)).toHaveLength(1);
    expect(crafted.progress.findIndex((step) => step.stage === 'kept')).toBeLessThan(crafted.progress.findIndex((step) => step.stage === 'writing'));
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
    const referenceJob = recorded();
    const reference = await timed((onProgress) => targetRun([predictorFile(false, true)], { target: '100kb' }, onProgress, referenceJob.tools));
    const job = recorded();
    const crafted = await timed((onProgress) => targetRun([file], { target: '100kb' }, onProgress, job.tools));
    expect(recompressing(job.calls)).toEqual([]);
    expect(job.calls.length).toBe(referenceJob.calls.length);
    expect(kept(crafted.progress)).toHaveLength(1);
    expect(crafted.outputs).toHaveLength(1);
    expect(crafted.outputs[0]!.length).toBeGreaterThan(100_000);
    expect((await qpdfOn(crafted.outputs[0]!, ['--check'])).code).toBe(0);
    expectWithinReference(crafted.ms, reference.ms);
  }, 120_000);

  test('a file whose dictionaries cannot be listed is written without the option, with the note', async () => {
    // A file whose listing passes the 64 MiB cap. fix-listing-estimate's crafted file did this from object streams;
    // since bound-object-streams the opening count stops its job before any listing, so a plain dictionary holds a string
    // of 34 MiB of control bytes, each written as two hex digits in the listing, which the opening count charges nothing.
    const bomb = once('listing over from a plain string', () =>
      buildPdf({ plain: [[1, '<< /Type /Catalog /Pages 2 0 R /X 5 0 R >>'], ...basePlain.slice(1), [5, `<< /S (${'\x01'.repeat(34 * 1024 * 1024)}) >>`]] }),
    );
    for (const job of [
      (onProgress: (progress: EngineSignal) => void, tools: EngineTools) => compressRun([bomb], {}, onProgress, tools),
      (onProgress: (progress: EngineSignal) => void, tools: EngineTools) => targetRun([bomb], { target: '100kb' }, onProgress, tools),
    ]) {
      const recording = recorded();
      const done = await timed((onProgress) => job(onProgress, recording.tools));
      expect(recompressing(recording.calls)).toEqual([]);
      expect(kept(done.progress)).toHaveLength(1);
    }
  }, 120_000);
});

/**
 * bound-fflate-packing, stage 2 round 2: with the count over from the start (no --recompress-flate, so the final write
 * keeps streams as they are), each lossless picture Compress PDF scales asks a deflate grant, and replaces its source
 * only when smaller. One A4 page draws the predictor form that turns the count over and two 2,480 × 3,508 grey
 * pictures that are scaled to 1,241 × 1,755: a smooth ramp stored unpacked, which packs far smaller scaled, and a clean
 * scan of text on white packed at level 6, which scaled packs larger than it was stored (the shape of
 * `compress-pdf.test.ts`' "keeps a scaled picture larger…"), so it is left as it was.
 */
function overCountWithPictures(): Uint8Array {
  return once('compress over count with pictures', () => {
    const zeros = deflateSync(Buffer.alloc(72 * 1024 * 1024), { level: 9 });
    const width = 2480;
    const height = 3508;
    const ramp = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) ramp.fill(Math.floor((y * 255) / (height - 1)), y * width, (y + 1) * width);
    const picture = (data: Uint8Array) => stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, data);
    const objects: Objects = new Map([
      [1, '<< /Type /Catalog /Pages 2 0 R >>'],
      [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
      [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /XObject << /A 5 0 R /R 6 0 R /S 7 0 R >> >> >>'],
      [4, stream('', Buffer.from('/A Do q 595 0 0 842 0 0 cm /R Do Q q 595 0 0 842 0 0 cm /S Do Q\n'))],
      [5, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Filter /FlateDecode /DecodeParms << /Predictor 2 /Colors 1 /BitsPerComponent 1 /Columns 8 >>', zeros)],
      [6, picture(deflateSync(ramp, { level: 0 }))],
      [7, picture(deflateSync(nearWhiteScan(5, 0), { level: 6 }))],
    ]);
    return writePdf(objects);
  });
}

describe('Compress PDF with the count over from the start (bound-fflate-packing, stage 2 round 2)', () => {
  test('each scaled lossless picture asks a deflate grant, no write repacks, and a picture that would grow is left', async () => {
    const file = overCountWithPictures();
    const job = recorded();
    const progress: EngineSignal[] = [];
    const { value: outputs, deflated } = await withGrants(() => compressRun([file], {}, (step) => progress.push(step), job.tools));
    expect(recompressing(job.calls)).toEqual([]);
    expect(kept(progress)).toHaveLength(1);
    // Both pictures decode and are scaled, so each asks a grant of its scaled unpacked size (1,241 × 1,755 grey).
    expect(deflated).toEqual([1241 * 1755, 1241 * 1755]);
    expect(outputs).toHaveLength(1);
    expect((await qpdfOn(outputs[0]!, ['--check'])).code).toBe(0);
    const listed = JSON.parse((await qpdfOn(outputs[0]!, ['--json=2', '--json-key=qpdf', '--json-stream-data=none'])).out).qpdf[1] as Record<string, { stream?: { dict: Record<string, unknown> } }>;
    const sizes = Object.values(listed)
      .flatMap(({ stream: each }) => (each?.dict['/Subtype'] === '/Image' ? [`${each.dict['/Width']}x${each.dict['/Height']}`] : []))
      .sort();
    // The ramp is replaced; the clean scan, larger once scaled and packed, is left as it was.
    expect(sizes).toEqual(['1241x1755', '2480x3508']);
  }, 180_000);
});

/**
 * Stage 2 (task 7.3): `count` lossless Flate pictures of `side` × `side` grey pixels, zeros behind a PNG predictor
 * (weighed 32), on a page of `page` points (150 ppi across it is the largest size Compress PDF keeps), drawn by the
 * page, and 120 KB of random bytes stored as they are, so the file is over 100 KB.
 */
function heldPictures(count: number, side: number, page: number, noise = false): Uint8Array {
  return once(`held ${count} ${side} ${page} ${noise}`, () => {
    // With `noise`, random pixels: Flate barely packs them, so the dictionary bound is about 1,000 times the work.
    const rows = noise ? randomBytes((side + 1) * side) : Buffer.alloc((side + 1) * side);
    for (let row = 0; row < side; row += 1) rows[row * (side + 1)] = 2;
    const data = deflateSync(rows, { level: 9 });
    const objects: Objects = new Map([
      [1, '<< /Type /Catalog /Pages 2 0 R >>'],
      [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
      [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page} ${page}] /Contents 4 0 R /Resources << /XObject << /R 5 0 R ${Array.from({ length: count }, (_, at) => `/I${at} ${10 + at} 0 R`).join(' ')} >> >> >>`],
      [4, stream('', Buffer.from(`/R Do\n${Array.from({ length: count }, (_, at) => `q 100 0 0 100 0 0 cm /I${at} Do Q`).join('\n')}`))],
      [5, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', randomBytes(120 * 1024))],
    ]);
    for (let at = 0; at < count; at += 1) {
      objects.set(
        10 + at,
        stream(`/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 1 /BitsPerComponent 8 /Columns ${side} >>`, data),
      );
    }
    return writePdf(objects);
  });
}

/**
 * Stage 2 security's AES case: `count` pictures whose raw data, zeros at level 9, is under 4 KB while its stated length
 * once encrypted (IV and padding) passes it, each unpacking to about 4 MB, in an AES-256 file.
 */
async function smallEncryptedPictures(count: number): Promise<Uint8Array> {
  let size = 4_200_000;
  let packed = deflateSync(Buffer.alloc(size), { level: 9 });
  while (packed.length > 4095) {
    size -= 20_000;
    packed = deflateSync(Buffer.alloc(size), { level: 9 });
  }
  const objects: Objects = new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /XObject << ${Array.from({ length: count }, (_, at) => `/I${at} ${10 + at} 0 R`).join(' ')} >> >> >>`],
    [4, stream('', Buffer.from(Array.from({ length: count }, (_, at) => `q 10 0 0 10 0 0 cm /I${at} Do Q`).join('\n')))],
  ]);
  for (let at = 0; at < count; at += 1) objects.set(10 + at, stream('/Type /XObject /Subtype /Image /Width 300 /Height 300 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', packed));
  return protectedCopy(writePdf(objects), 'held-pictures');
}

/** Recorded tools whose raw-data batches (not the count's raw reads on the listing) give nothing. */
function withoutBatches(): { tools: EngineTools; calls: string[][][]; refused: number[] } {
  const recording = { ...recorded(), refused: [0] };
  const qpdf = recording.tools.qpdf!;
  recording.tools = {
    ...recording.tools,
    qpdf: async () => {
      const made = (await qpdf()) as Awaited<ReturnType<NonNullable<EngineTools['qpdf']>>> & { call: (args: string[], options?: unknown) => unknown; read: (path: string) => Uint8Array };
      const call = made.call.bind(made);
      made.call = (args: string[], options?: unknown) => {
        // Arguments may come in an argument file (`@/args`), read here as the recording reads them.
        const given = args.flatMap((arg) => (arg.startsWith('@') ? new TextDecoder().decode(made.read(arg.slice(1))).split('\n') : [arg]));
        if (given.includes('/raw.json')) {
          recording.refused[0]! += 1;
          throw new Error('A batch that gives nothing.');
        }
        return options === undefined ? call(args) : call(args, options);
      };
      return made;
    },
  } as EngineTools;
  return recording;
}

describe('task 7.3: every held picture kept as it was is counted', () => {
  // 3 pictures of 2,000 × 2,000 behind a predictor: each 4 MB unpacked, weighed 32, about 128 M units; two fit the
  // budget (256 MiB plus 32 times about 170 KB), three do not. Everything else in the file is far within it.
  const pictures = 3;
  const side = 2000;
  const run = { pdf: (file: Uint8Array, onProgress: (progress: EngineSignal) => void, tools: EngineTools) => compressRun([file], {}, onProgress, tools),
    target: (file: Uint8Array, onProgress: (progress: EngineSignal) => void, tools: EngineTools) => targetRun([file], { target: '100kb' }, onProgress, tools) };

  test.each(['pdf', 'target'] as const)('%s: pictures kept as they were pass the budget, so no write recompresses', async (tool) => {
    // On a 1,000-point page 150 ppi is 2,084 pixels: Compress PDF keeps them, and Compress to a target size's first
    // step does.
    const file = heldPictures(pictures, side, 1000);
    const job = recorded();
    const done = await timed((onProgress) => run[tool](file, onProgress, job.tools));
    expect(recompressing(job.calls)).toEqual([]);
    expect(kept(done.progress)).toHaveLength(1);
  }, 120_000);

  test.each(['pdf', 'target'] as const)('%s: the opposite: pictures replaced at every step leave the option and say nothing', async (tool) => {
    // On a 200-point page every step scales them down.
    const file = heldPictures(pictures, side, 200);
    const job = recorded();
    const done = await timed((onProgress) => run[tool](file, onProgress, job.tools));
    expect(recompressing(job.calls).length).toBeGreaterThan(0);
    expect(kept(done.progress)).toEqual([]);
  }, 120_000);

  test.each(['pdf', 'target'] as const)('%s: a batch that gives nothing counts its pictures at their dictionary bound', async (tool) => {
    const file = heldPictures(pictures, side, 1000);
    const job = withoutBatches();
    const done = await timed((onProgress) => run[tool](file, onProgress, job.tools));
    // The batches were asked for, and gave nothing.
    expect(job.refused[0]).toBeGreaterThan(0);
    expect(recompressing(job.calls)).toEqual([]);
    expect(kept(done.progress)).toHaveLength(1);
  }, 120_000);

  test.each(['pdf', 'target'] as const)('%s: a picture kept as it was counts its real work, not its bound', async (tool) => {
    // One 1,000 × 1,000 noise picture: 1 MB unpacked, about 32 M units, within the budget; its bound, from about 1 MB
    // stated, is far past it. Counted from its raw data, the file is still recompressed.
    const file = heldPictures(1, 1000, 1000, true);
    const job = recorded();
    const done = await timed((onProgress) => run[tool](file, onProgress, job.tools));
    expect(recompressing(job.calls).length).toBeGreaterThan(0);
    expect(kept(done.progress)).toEqual([]);
  }, 120_000);

  test('Compress to a target size: AES pictures whose data is under 4 KB are counted', async () => {
    const file = await smallEncryptedPictures(100);
    const job = recorded();
    const done = await timed((onProgress) => targetRun([file], { target: '100kb', passwords: ['held-pictures'] }, onProgress, job.tools));
    expect(recompressing(job.calls)).toEqual([]);
    expect(kept(done.progress)).toHaveLength(1);
  }, 180_000);

  test("Compress to a target size: a picture a write keeps after a good measure counts its real work, before that write", async () => {
    // One 1,000 × 1,000 noise picture on a 200-point page: every step scales it smaller, so the measure counts nothing
    // and leaves it out of the measure's dictionary-bound charge. The write's redo then fails (its second decode
    // throws), so the write keeps it as it was: counted from its raw data it is within the budget and the write still
    // recompresses; charged at its bound, far past the budget, it would not.
    const file = heldPictures(1, 1000, 200, true);
    const job = recorded();
    const progress: EngineSignal[] = [];
    let decodes = 0;
    const lossless = {
      decode: (...args: Parameters<typeof decodeLossless>) => {
        decodes += 1;
        if (decodes > 1) throw new Error('A second decode that fails.');
        return decodeLossless(...args);
      },
      encode: encodeLossless,
    };
    const trace = await shrinkToBytes(file, 100_000, [], job.tools, (step) => progress.push(step), { lossless });
    // Measured once, then redone once in the first write, which failed.
    expect(decodes).toBe(2);
    expect([...trace.sizes.keys()]).toEqual([]);
    expect(recompressing(job.calls).length).toBeGreaterThan(0);
    expect(kept(progress)).toEqual([]);
  }, 120_000);
});
