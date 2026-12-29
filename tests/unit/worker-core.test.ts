import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EngineModule, EngineSignal } from '../../src/engines/types';
import { toolLibrary } from '../../src/workers/libraries';
import { isFromWorker, type FromWorker } from '../../src/workers/messages';
import { createHandler, failureKind, ownBuffers } from '../../src/workers/worker-core';

const blob = (text: string) => new Blob([text]);

/** A made-up engine; one that declares no libraries loads none. */
type TestEngine = Omit<EngineModule, 'loads'> & { loads?: EngineModule['loads'] };
const none: EngineModule['loads'] = { read: [], job: [] };
const withLoads = (engine: TestEngine): EngineModule => ({ loads: none, ...engine });

/** The replies other than the one `prepared` each reading worker posts once its pick set has settled. */
function replies<T extends { message: FromWorker } | FromWorker>(posted: T[]): T[] {
  return posted.filter((entry) => ('message' in entry ? (entry as { message: FromWorker }).message : (entry as FromWorker)).type !== 'prepared');
}

function setup(engine: TestEngine | undefined | 'throws') {
  const posted: { message: FromWorker; transfer?: Transferable[] }[] = [];
  const handle = createHandler({
    loadEngine: async () => {
      if (engine === 'throws') throw new Error('network');
      return engine && withLoads(engine);
    },
    libraries: {},
    tools: {},
    post: (message, transfer) => posted.push({ message, transfer }),
    settleHoldMs: 50,
  });
  return { handle, posted: posted as typeof posted, replies: () => replies(posted) };
}

// A made-up engine that joins its inputs and reports progress.
const joiner: TestEngine = {
  run: async (files, options, onProgress) => {
    files.forEach((_, index) => onProgress({ stage: 'reading', unit: 'file', done: index + 1, total: files.length }));
    const passwords = (options as { passwords?: unknown[] }).passwords;
    const joined = new TextEncoder().encode(files.map((file) => new TextDecoder().decode(file)).join('+') + `|${JSON.stringify(passwords)}`);
    return [joined];
  },
  inspect: async (file, password) => (password === 'wrong' ? { kind: 'needs-password' } : { kind: 'ready', pages: file.length }),
};

describe('the tool worker', () => {
  it('runs an engine on the files in order and moves the result back', async () => {
    const { handle, posted } = setup(joiner);
    await handle({ type: 'run', requestId: 7, toolId: 'merge-pdf', files: [blob('a'), blob('b')], passwords: [undefined, 'pw'], options: {} });
    const progress = posted.filter(({ message }) => message.type === 'progress').map(({ message }) => message);
    expect(progress).toHaveLength(2);
    const done = posted.at(-1)!;
    expect(done.message.type).toBe('done');
    if (done.message.type !== 'done') return;
    expect(new TextDecoder().decode(done.message.outputs[0])).toBe('a+b|[null,"pw"]');
    expect(done.transfer).toEqual([done.message.outputs[0]!.buffer]);
  });

  it('reads one file with its password', async () => {
    const { handle, posted } = setup(joiner);
    await handle({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file: blob('abc') });
    await handle({ type: 'inspect', requestId: 2, toolId: 'merge-pdf', file: blob('abc'), password: 'wrong' });
    expect(replies(posted).map(({ message }) => message)).toEqual([
      { type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } },
      { type: 'inspected', requestId: 2, outcome: { kind: 'needs-password' } },
    ]);
  });

  it('says the engine could not be loaded, when it is missing or its file fails to load', async () => {
    for (const engine of [undefined, 'throws'] as const) {
      const { handle, posted } = setup(engine);
      await handle({ type: 'inspect', requestId: 3, toolId: 'merge-pdf', file: blob('a') });
      expect(replies(posted)).toEqual([{ message: { type: 'failed', requestId: 3, kind: 'engine-load' }, transfer: undefined }]);
    }
  });

  it('sends back the kind of failure and nothing of the error', async () => {
    const { handle, posted } = setup({ run: async () => { throw new Error('/in/0.pdf: secret-name.pdf broke'); } });
    await handle({ type: 'run', requestId: 4, toolId: 'merge-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 4, kind: 'engine' }, transfer: undefined }]);
    expect(JSON.stringify(posted)).not.toContain('secret-name');
  });

  it('passes on an engine that gives no file, as an empty list, which the page accepts', async () => {
    const { handle, posted } = setup({ run: async () => [] });
    await handle({ type: 'run', requestId: 9, toolId: 'compress-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'done', requestId: 9, outputs: [] }, transfer: [] }]);
    expect(isFromWorker(posted[0]!.message)).toBe(true);
  });

  it('turns the kept note into a flag on done, never posting it as progress (bound-stream-unpacking)', async () => {
    const { handle, posted } = setup({
      run: async (_files: Uint8Array[], _options: unknown, onProgress: (progress: EngineSignal) => void) => {
        onProgress({ stage: 'kept' });
        onProgress({ stage: 'writing', percent: 75 });
        return [];
      },
    });
    await handle({ type: 'run', requestId: 9, toolId: 'compress-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted.map(({ message }) => message)).toEqual([
      { type: 'progress', requestId: 9, progress: { stage: 'writing', percent: 75 } },
      { type: 'done', requestId: 9, outputs: [], kept: true },
    ]);
    for (const { message } of posted) expect(isFromWorker(message)).toBe(true);
  });

  it('ignores a message of the wrong shape', async () => {
    const { handle, posted } = setup(joiner);
    await handle({ type: 'run', requestId: 5, toolId: 'merge-pdf' });
    await handle('hello');
    expect(posted).toEqual([]);
  });
});

describe('failureKind', () => {
  it('knows an engine that would pass the most it makes at once by its name, as it knows a zip that is too big', async () => {
    const { TooManyPictures, TooBigForZip } = await import('../../src/widget/zip-limits');
    expect(failureKind(new TooManyPictures())).toBe('too-many-pictures');
    expect(failureKind(Object.assign(new Error('x'), { name: 'TooManyPictures' }))).toBe('too-many-pictures');
    expect(failureKind(new TooBigForZip('files'))).toBe('too-many-files');
  });

  it("knows the drawing step's size budget by its name, and its message is not taken for running out of memory", async () => {
    const { OutputLimit } = await import('../../src/engines/stamp');
    expect(failureKind(new OutputLimit())).toBe('output-limit');
    expect(failureKind(Object.assign(new Error('x'), { name: 'OutputLimit' }))).toBe('output-limit');
    expect(failureKind(new Error(new OutputLimit().message))).toBe('engine');
  });

  it('knows a page that could not be placed safely by its name (pages.ts), and its message is not taken for anything else', async () => {
    const { UnsafePage } = await import('../../src/engines/pages');
    expect(failureKind(new UnsafePage())).toBe('unsafe-page');
    expect(failureKind(Object.assign(new Error('x'), { name: 'UnsafePage' }))).toBe('unsafe-page');
    expect(failureKind(new Error(new UnsafePage().message))).toBe('engine');
    // A page out of pageBox's range is the engine's failure, as before.
    expect(failureKind(new Error('A page is too small or too large to draw on.'))).toBe('engine');
  });

  it('knows a refused text by its name, and its message is not taken for anything else', async () => {
    const { TextRefused } = await import('../../src/widget/option-values');
    expect(failureKind(new TextRefused())).toBe('text-refused');
    expect(failureKind(Object.assign(new Error('x'), { name: 'TextRefused' }))).toBe('text-refused');
    expect(failureKind(new Error(new TextRefused().message))).toBe('engine');
  });

  it('knows a refused new password by its name, and its message holds nothing of a password', async () => {
    const { PasswordRefused } = await import('../../src/widget/option-values');
    expect(failureKind(new PasswordRefused())).toBe('password-refused');
    expect(failureKind(Object.assign(new Error('x'), { name: 'PasswordRefused' }))).toBe('password-refused');
    expect(failureKind(new Error(new PasswordRefused().message))).toBe('engine');
  });

  it('knows a refused drawing by its name, and its message is not taken for anything else', async () => {
    const { DrawingRefused } = await import('../../src/widget/option-values');
    expect(failureKind(new DrawingRefused())).toBe('drawing-refused');
    expect(failureKind(Object.assign(new Error('x'), { name: 'DrawingRefused' }))).toBe('drawing-refused');
    expect(failureKind(new Error(new DrawingRefused().message))).toBe('engine');
  });

  it('tells running out of memory from other failures', () => {
    expect(failureKind(new RangeError('Array buffer allocation failed'))).toBe('memory');
    expect(failureKind(new Error('Aborted(OOM)'))).toBe('memory');
    expect(failureKind(new Error('Cannot enlarge memory arrays'))).toBe('memory');
    expect(failureKind(new RangeError('Maximum call stack size exceeded'))).toBe('engine');
    expect(failureKind(new RangeError('Offset is outside the bounds of the DataView'))).toBe('engine');
    expect(failureKind(new Error('qpdf exited with 2'))).toBe('engine');
    // A typed array too large to make, as pdf-lib's PNG decoder meets on a very large picture.
    expect(failureKind(new RangeError('Invalid typed array length: 1024000000'))).toBe('memory');
    expect(failureKind(new RangeError('Array buffer allocation failed'))).toBe('memory');
    expect(failureKind(new RangeError('Invalid array buffer length'))).toBe('memory');
  });
});

describe('ownBuffers', () => {
  it('moves a result that fills its own buffer without copying it', () => {
    const whole = new Uint8Array([1, 2, 3]);
    const { outputs, transfer } = ownBuffers([whole]);
    expect(outputs[0]).toBe(whole);
    expect(transfer).toEqual([whole.buffer]);
  });

  it('copies a result that is part of a larger buffer', () => {
    const big = new Uint8Array([9, 1, 2, 3, 9]);
    const part = big.subarray(1, 4);
    const { outputs, transfer } = ownBuffers([part]);
    expect(Array.from(outputs[0]!)).toEqual([1, 2, 3]);
    expect(outputs[0]!.buffer).not.toBe(big.buffer);
    expect(transfer[0]!.byteLength).toBe(3);
  });

  it('copies the second of two results that share a buffer, so no buffer is listed twice', () => {
    const one = new Uint8Array([1, 2]);
    const again = new Uint8Array(one.buffer);
    const { outputs, transfer } = ownBuffers([one, again]);
    expect(outputs[0]).toBe(one);
    expect(outputs[1]).not.toBe(again);
    expect(new Set(transfer).size).toBe(2);
    // The list can really be moved: structuredClone refuses a buffer listed twice.
    expect(() => structuredClone(outputs, { transfer })).not.toThrow();
  });
});

describe('several outputs, zipped in the worker', async () => {
  const { unzipSync, zipSync } = await import('fflate');
  // A made-up engine that gives back as many files as its first input says.
  const splitter: EngineModule = {
    loads: { read: [], job: ['fflate'] },
    run: async (files) => {
      const count = Number(new TextDecoder().decode(files[0]));
      return Array.from({ length: count }, (_, index) => new TextEncoder().encode(`part ${index + 1}`));
    },
  };
  function zipSetup() {
    const posted: { message: FromWorker; transfer?: Transferable[] }[] = [];
    const log: string[] = [];
    const handle = createHandler({
      loadEngine: async () => {
        log.push('engine');
        return splitter;
      },
      libraries: {
        fflate: async () => {
          log.push('fflate');
          return { zipSync };
        },
      },
      tools: {},
      post: (message, transfer) => posted.push({ message, transfer }),
    });
    return { handle, posted, log };
  }
  const zip = { stem: 'report', partSuffix: 'part' };

  it('gives three files back as one zip, numbered so they sort, with how many it holds', async () => {
    const { handle, posted, log } = zipSetup();
    await handle({ type: 'run', requestId: 1, toolId: 'split-pdf', files: [blob('3')], passwords: [undefined], options: {}, zip });
    expect(log).toEqual(['engine', 'fflate']);
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error(`expected done, got ${done.message.type}`);
    expect(done.message.parts).toBe(3);
    expect(done.message.outputs).toHaveLength(1);
    expect(done.transfer).toEqual([done.message.outputs[0]!.buffer]);
    const entries = unzipSync(done.message.outputs[0]!);
    expect(Object.keys(entries)).toEqual(['report-part-1.pdf', 'report-part-2.pdf', 'report-part-3.pdf']);
    expect(new TextDecoder().decode(entries['report-part-2.pdf'])).toBe('part 2');
  });

  it('names the files with the extension it is given: pictures inside the zip, padded to the count', async () => {
    const { handle, posted } = zipSetup();
    await handle({ type: 'run', requestId: 1, toolId: 'pdf-to-images', files: [blob('12')], passwords: [undefined], options: {}, zip: { stem: 'report', partSuffix: 'page', extension: 'jpg' } });
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error('expected done');
    const names = Object.keys(unzipSync(done.message.outputs[0]!));
    expect(names[0]).toBe('report-page-01.jpg');
    expect(names[11]).toBe('report-page-12.jpg');
  });

  // Outputs of two kinds (add-extract-images, design decision 11): each named .jpg or .png by its first bytes.
  const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2]);
  function pictureSetup(outputs: Uint8Array[]) {
    const posted: { message: FromWorker; transfer?: Transferable[] }[] = [];
    const handle = createHandler({
      loadEngine: async () => ({ loads: { read: [], job: ['fflate'] }, run: async () => outputs.map((output) => output.slice()) }),
      libraries: { fflate: async () => ({ zipSync }) },
      tools: {},
      post: (message, transfer) => posted.push({ message, transfer }),
    });
    return { handle, posted };
  }
  const pictureZip = { stem: 'report', partSuffix: 'picture', extension: 'picture' as const };

  it("names each picture .jpg or .png by what it holds, with 'picture' as the extension", async () => {
    const { handle, posted } = pictureSetup([jpgBytes, pngBytes, jpgBytes]);
    await handle({ type: 'run', requestId: 1, toolId: 'extract-images', files: [blob('x')], passwords: [undefined], options: {}, zip: pictureZip });
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error('expected done');
    expect(done.message.parts).toBe(3);
    const entries = unzipSync(done.message.outputs[0]!);
    expect(Object.keys(entries)).toEqual(['report-picture-1.jpg', 'report-picture-2.png', 'report-picture-3.jpg']);
    expect([...entries['report-picture-2.png']!]).toEqual([...pngBytes]);
  });

  it('pads twelve pictures to report-picture-01 to -12', async () => {
    const { handle, posted } = pictureSetup(Array.from({ length: 12 }, (_, index) => (index % 2 ? pngBytes : jpgBytes)));
    await handle({ type: 'run', requestId: 1, toolId: 'extract-images', files: [blob('x')], passwords: [undefined], options: {}, zip: pictureZip });
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error('expected done');
    const names = Object.keys(unzipSync(done.message.outputs[0]!));
    expect(names[0]).toBe('report-picture-01.jpg');
    expect(names[1]).toBe('report-picture-02.png');
    expect(names[11]).toBe('report-picture-12.png');
  });

  it('gives one picture back as it is, for the page to name', async () => {
    const { handle, posted } = pictureSetup([pngBytes]);
    await handle({ type: 'run', requestId: 1, toolId: 'extract-images', files: [blob('x')], passwords: [undefined], options: {}, zip: pictureZip });
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error('expected done');
    expect(done.message.parts).toBeUndefined();
    expect([...done.message.outputs[0]!]).toEqual([...pngBytes]);
  });

  it('fails the job as the engine\'s failure when an output is neither a JPG nor a PNG, alone or among others, before anything is zipped', async () => {
    for (const outputs of [[jpgBytes, new TextEncoder().encode('%PDF-1.7')], [new TextEncoder().encode('GIF89a')]]) {
      const { handle, posted } = pictureSetup(outputs);
      await handle({ type: 'run', requestId: 5, toolId: 'extract-images', files: [blob('x')], passwords: [undefined], options: {}, zip: pictureZip });
      expect(posted.map((each) => each.message)).toEqual([{ type: 'failed', requestId: 5, kind: 'engine' }]);
    }
  });

  it('ignores a run whose zip extension is not in the closed set', async () => {
    const { handle, posted, log } = zipSetup();
    await handle({ type: 'run', requestId: 1, toolId: 'pdf-to-images', files: [blob('3')], passwords: [undefined], options: {}, zip: { stem: 'report', partSuffix: 'page', extension: 'exe' } });
    expect(posted).toEqual([]);
    expect(log).toEqual([]);
  });

  it('pads the numbers to the count, so 12 parts sort as 01 to 12', async () => {
    const { handle, posted } = zipSetup();
    await handle({ type: 'run', requestId: 1, toolId: 'split-pdf', files: [blob('12')], passwords: [undefined], options: {}, zip });
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error('expected done');
    const names = Object.keys(unzipSync(done.message.outputs[0]!));
    expect(names[0]).toBe('report-part-01.pdf');
    expect(names[11]).toBe('report-part-12.pdf');
  });

  it('loads fflate even when the run gives one file, and gives that file back as it is', async () => {
    const { handle, posted, log } = zipSetup();
    await handle({ type: 'run', requestId: 1, toolId: 'split-pdf', files: [blob('1')], passwords: [undefined], options: {}, zip });
    expect(log).toEqual(['engine', 'fflate']);
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error('expected done');
    expect(done.message.parts).toBeUndefined();
    expect(new TextDecoder().decode(done.message.outputs[0])).toBe('part 1');
  });

  it('loads fflate for every job of a tool that declares it, zip naming or not, so the files fetched never follow the job', async () => {
    const { handle, posted, log } = zipSetup();
    await handle({ type: 'run', requestId: 1, toolId: 'split-pdf', files: [blob('2')], passwords: [undefined], options: {} });
    expect(log).toEqual(['engine', 'fflate']);
    const done = posted.at(-1)!;
    if (done.message.type !== 'done') throw new Error('expected done');
    expect(done.message.outputs).toHaveLength(2);
  });

  it('fails a zip run as engine-load when the tool does not declare fflate for its job', async () => {
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async () => ({ ...splitter, loads: none }),
      libraries: { fflate: async () => ({ zipSync }) },
      tools: {},
      post: (message) => posted.push(message),
    });
    await handle({ type: 'run', requestId: 4, toolId: 'split-pdf', files: [blob('3')], passwords: [undefined], options: {}, zip });
    expect(posted).toEqual([{ type: 'failed', requestId: 4, kind: 'engine-load' }]);
  });

  it('says the tool could not be loaded when fflate fails to load', async () => {
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async () => splitter,
      libraries: {
        fflate: async () => {
          throw new Error('network');
        },
      },
      tools: {},
      post: (message) => posted.push(message),
    });
    await handle({ type: 'run', requestId: 4, toolId: 'split-pdf', files: [blob('3')], passwords: [undefined], options: {}, zip });
    expect(posted).toEqual([{ type: 'failed', requestId: 4, kind: 'engine-load' }]);
  });
});

describe('putting several files into one zip, as the worker does it', async () => {
  const { zipSync } = await import('fflate');
  const engine = (count: number, size = 1): EngineModule => ({ loads: { read: [], job: ['fflate'] }, run: async () => Array.from({ length: count }, () => new Uint8Array(size)) });
  const handler = (count: number) => {
    const posted: FromWorker[] = [];
    const handle = createHandler({ loadEngine: async () => engine(count), libraries: { fflate: async () => ({ zipSync }) }, tools: {}, post: (message) => posted.push(message) });
    return { handle, posted };
  };
  const zip = { stem: 'report', partSuffix: 'part' };

  it('says it is writing before it zips several files, and not for one', async () => {
    const several = handler(3);
    await several.handle({ type: 'run', requestId: 1, toolId: 'split-pdf', files: [blob('x')], passwords: [undefined], options: {}, zip });
    expect(several.posted.map((message) => message.type)).toEqual(['progress', 'done']);
    expect(several.posted[0]).toEqual({ type: 'progress', requestId: 1, progress: { stage: 'writing', percent: 100 } });
    const one = handler(1);
    await one.handle({ type: 'run', requestId: 2, toolId: 'split-pdf', files: [blob('x')], passwords: [undefined], options: {}, zip });
    expect(one.posted.map((message) => message.type)).toEqual(['done']);
  });

  it('refuses to zip more files than one zip can hold, whatever the engine checked', async () => {
    const { handle, posted } = handler(65_536);
    await handle({ type: 'run', requestId: 3, toolId: 'split-pdf', files: [blob('x')], passwords: [undefined], options: {}, zip });
    expect(posted.at(-1)).toEqual({ type: 'failed', requestId: 3, kind: 'too-many-files' });
  });
});

describe('how a tool draws its thumbnails', () => {
  const box = { width: 104, height: 136 };
  const thumb = (toolId: string, documentKey = 'f1') => ({ type: 'thumbnail', requestId: 1, toolId, file: blob('x'), page: 1, box, documentKey });
  function drawing(engines: Record<string, TestEngine>) {
    const kinds: unknown[] = [];
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async (toolId) => (engines[toolId] ? withLoads(engines[toolId]) : undefined),
      libraries: {},
      tools: {},
      post: (message) => posted.push(message),
      openDocument: async (_file, _password, _tools, kind) => {
        kinds.push(kind);
        return { render: async () => new Uint8Array([1]), close: async () => {} };
      },
    });
    return { handle, kinds, posted };
  }

  it('tells the drawer a picture tool draws pictures, and never a PDF tool', async () => {
    const { handle, kinds } = drawing({ 'merge-pdf': joiner, 'images-to-pdf': { ...joiner, thumbnails: 'picture' } });
    await handle(thumb('merge-pdf', 'f1'));
    await handle(thumb('images-to-pdf', 'f2'));
    await handle(thumb('merge-pdf', 'f3'));
    expect(kinds).toEqual([undefined, 'picture', undefined]);
  });

  it('draws nothing when the engine cannot be loaded', async () => {
    const { handle, kinds, posted } = drawing({});
    await handle(thumb('images-to-pdf'));
    expect(kinds).toEqual([]);
    expect(replies(posted)).toEqual([{ type: 'thumbnail', requestId: 1, image: null }]);
  });
});

describe('a file too damaged to repair', () => {
  it('is known by its name (Repair PDF’s RepairFailed), its message taken for nothing', async () => {
    const { RepairFailed } = await import('../../src/engines/tools/repair-pdf');
    expect(failureKind(new RepairFailed())).toBe('too-damaged');
    expect(failureKind(Object.assign(new Error('x'), { name: 'RepairFailed' }))).toBe('too-damaged');
    expect(failureKind(new Error(new RepairFailed().message))).toBe('engine');
    const { handle, posted } = setup({ run: async () => { throw new RepairFailed(); } });
    await handle({ type: 'run', requestId: 5, toolId: 'repair-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 5, kind: 'too-damaged' }, transfer: undefined }]);
  });
});

describe('an output past what the tool makes at once (PDF to text)', () => {
  it('is known by its name (text-limits.ts), and only its limit, a whole number of bytes, goes to the page', async () => {
    const { OutputTooLarge, maxTextBytes } = await import('../../src/widget/text-limits');
    expect(failureKind(new OutputTooLarge(maxTextBytes))).toBe('output-too-large');
    expect(failureKind(new OutputTooLarge())).toBe('output-too-large');
    expect(failureKind(new Error(new OutputTooLarge(1).message))).toBe('engine');
    const sized = setup({ run: async () => { throw new OutputTooLarge(maxTextBytes); } });
    await sized.handle({ type: 'run', requestId: 9, toolId: 'pdf-to-text', files: [blob('a')], passwords: [undefined], options: {} });
    expect(sized.posted).toEqual([{ message: { type: 'failed', requestId: 9, kind: 'output-too-large', limit: maxTextBytes }, transfer: undefined }]);
    // The work stop carries no limit.
    const work = setup({ run: async () => { throw new OutputTooLarge(); } });
    await work.handle({ type: 'run', requestId: 2, toolId: 'pdf-to-text', files: [blob('a')], passwords: [undefined], options: {} });
    expect(work.posted).toEqual([{ message: { type: 'failed', requestId: 2, kind: 'output-too-large' }, transfer: undefined }]);
  });

  it('sends no limit that is not a whole number from 1, and none with any other kind', async () => {
    for (const limit of [0, 1.5, '1024']) {
      const { handle, posted } = setup({ run: async () => { throw Object.assign(new Error('x'), { name: 'OutputTooLarge', limit }); } });
      await handle({ type: 'run', requestId: 3, toolId: 'pdf-to-text', files: [blob('a')], passwords: [undefined], options: {} });
      expect(posted).toEqual([{ message: { type: 'failed', requestId: 3, kind: 'output-too-large' }, transfer: undefined }]);
    }
    const { handle, posted } = setup({ run: async () => { throw Object.assign(new Error('x'), { name: 'TooManyPictures', limit: 1024 }); } });
    await handle({ type: 'run', requestId: 4, toolId: 'pdf-to-text', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 4, kind: 'too-many-pictures' }, transfer: undefined }]);
  });
});

describe('a page whose drawing is too large', () => {
  it('is known by its name (content.ts), its message taken for nothing, and only its page number goes to the page', async () => {
    const { PageTooLarge } = await import('../../src/engines/content');
    expect(failureKind(new PageTooLarge(14))).toBe('page-too-large');
    expect(failureKind(Object.assign(new Error('x'), { name: 'PageTooLarge' }))).toBe('page-too-large');
    expect(failureKind(new Error(new PageTooLarge(14).message))).toBe('engine');
    const { handle, posted } = setup({ run: async () => { throw new PageTooLarge(12_000); } });
    await handle({ type: 'run', requestId: 9, toolId: 'grayscale-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 9, kind: 'page-too-large', page: 12_000 }, transfer: undefined }]);
  });

  it("is the drawing step's own PageTooLarge too (PDF.js's bounds), with its page only when it carries one", async () => {
    const { PageTooLarge } = await import('../../src/engines/thumbnail');
    expect(failureKind(new PageTooLarge(2))).toBe('page-too-large');
    expect(failureKind(new PageTooLarge())).toBe('page-too-large');
    // A copy of content.ts's class: the same name and message.
    const content = await import('../../src/engines/content');
    expect(new PageTooLarge().message).toBe(new content.PageTooLarge(1).message);
    expect(new PageTooLarge(2).name).toBe(new content.PageTooLarge(2).name);
    expect(() => new PageTooLarge(0)).toThrow();
    for (const [toolId, error, message] of [
      ['pdf-to-images', new PageTooLarge(2), { type: 'failed', requestId: 5, kind: 'page-too-large', page: 2 }],
      ['pdf-to-text', new PageTooLarge(), { type: 'failed', requestId: 5, kind: 'page-too-large' }],
    ] as const) {
      const { handle, posted } = setup({ run: async () => { throw error; } });
      await handle({ type: 'run', requestId: 5, toolId, files: [blob('a')], passwords: [undefined], options: {} });
      expect(posted).toEqual([{ message, transfer: undefined }]);
    }
  });

  it('sends no page when the error carries none that is a whole number from 1, and none with any other kind', async () => {
    for (const page of [undefined, 0, 1.5, '14']) {
      const { handle, posted } = setup({ run: async () => { throw Object.assign(new Error('x'), { name: 'PageTooLarge', page }); } });
      await handle({ type: 'run', requestId: 3, toolId: 'grayscale-pdf', files: [blob('a')], passwords: [undefined], options: {} });
      expect(posted).toEqual([{ message: { type: 'failed', requestId: 3, kind: 'page-too-large' }, transfer: undefined }]);
    }
    const { handle, posted } = setup({ run: async () => { throw Object.assign(new Error('x'), { name: 'OutputLimit', page: 14 }); } });
    await handle({ type: 'run', requestId: 4, toolId: 'grayscale-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 4, kind: 'output-limit' }, transfer: undefined }]);
  });
});

describe('damage found while converting (stage 2, code C1)', () => {
  it('is known by its name, and only the file number goes to the page', async () => {
    const damaged = (file: unknown) => Object.assign(new Error('whatever the message'), { name: 'FileDamaged', file });
    expect(failureKind(damaged(2))).toBe('file-damaged');
    const { handle, posted } = setup({ run: async () => { throw damaged(2); } });
    await handle({ type: 'run', requestId: 9, toolId: 'webp-tiff-to-pdf', files: [blob('a'), blob('b')], passwords: [undefined, undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 9, kind: 'file-damaged', file: 2 }, transfer: undefined }]);
    for (const file of [undefined, 0, 1.5, '2']) {
      const again = setup({ run: async () => { throw damaged(file); } });
      await again.handle({ type: 'run', requestId: 3, toolId: 'webp-tiff-to-pdf', files: [blob('a')], passwords: [undefined], options: {} });
      expect(again.posted).toEqual([{ message: { type: 'failed', requestId: 3, kind: 'file-damaged' }, transfer: undefined }]);
    }
  });
});

describe('a job that runs out of memory', () => {
  it('is sorted as memory, and the client ends the worker after it and on Cancel', async () => {
    const { handle, posted } = setup({ run: async () => { throw new RangeError('Invalid typed array length: 4096000000'); } });
    await handle({ type: 'run', requestId: 9, toolId: 'images-to-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 9, kind: 'memory' }, transfer: undefined }]);

    const { ToolClient } = await import('../../src/workers/client');
    let ended = 0;
    const made: { onmessage: ((event: { data: unknown }) => void) | null; sent: { requestId: number }[] }[] = [];
    const client = new ToolClient('images-to-pdf', () => {
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        onerror: null,
        sent: [] as { requestId: number }[],
        postMessage(message: { requestId: number }) {
          worker.sent.push(message);
        },
        terminate() {
          ended++;
        },
      };
      made.push(worker);
      return worker;
    });
    const failing = client.run([blob('a')], [undefined], {}, () => {});
    made[0]!.onmessage!({ data: { type: 'failed', requestId: made[0]!.sent[0]!.requestId, kind: 'memory' } });
    await expect(failing).rejects.toMatchObject({ kind: 'memory' });
    expect(ended).toBeGreaterThanOrEqual(1);
    expect(client.running).toBe(false);
    const before = ended;
    const cancelled = client.run([blob('a')], [undefined], {}, () => {});
    client.end();
    await expect(cancelled).rejects.toMatchObject({ kind: 'cancelled' });
    expect(ended).toBe(before + 1);
    expect(client.running).toBe(false);
  });
});

describe('a picture chosen for an option, in the worker', () => {
  const picture = new Blob(['PIC']);

  it("reads it with the engine's picture reader, by its key, and answers with its outcome", async () => {
    const seen: [string, string][] = [];
    const { handle, posted } = setup({
      ...joiner,
      inspectPicture: async (key, bytes) => {
        seen.push([key, new TextDecoder().decode(bytes)]);
        return { kind: 'ready', pixels: 42 };
      },
    });
    await handle({ type: 'inspect-picture', requestId: 3, toolId: 'test-picture', key: 'picture', file: picture });
    expect(seen).toEqual([['picture', 'PIC']]);
    expect(replies(posted).map(({ message }) => message)).toEqual([{ type: 'picture-inspected', requestId: 3, outcome: { kind: 'ready', pixels: 42 } }]);
    expect(isFromWorker(replies(posted)[0]?.message)).toBe(true);
  });

  it('calls a picture damaged for an engine with no picture reader, so nothing unread is ever ready', async () => {
    const { handle, posted } = setup(joiner);
    await handle({ type: 'inspect-picture', requestId: 4, toolId: 'merge-pdf', key: 'picture', file: picture });
    expect(replies(posted).map(({ message }) => message)).toEqual([{ type: 'picture-inspected', requestId: 4, outcome: { kind: 'damaged' } }]);
  });

  it("says the engine could not be loaded when reading a picture, as for a file", async () => {
    const { handle, posted } = setup(undefined);
    await handle({ type: 'inspect-picture', requestId: 5, toolId: 'test-picture', key: 'picture', file: picture });
    expect(replies(posted).map(({ message }) => message)).toEqual([{ type: 'failed', requestId: 5, kind: 'engine-load' }]);
  });

  it("hands each picture's bytes to the engine under its key, beside the page's options, with the passwords last", async () => {
    let given: Record<string, unknown> = {};
    const { handle, posted } = setup({
      run: async (_files, options) => {
        given = options;
        return [new Uint8Array([1])];
      },
    });
    await handle({
      type: 'run',
      requestId: 6,
      toolId: 'test-picture',
      files: [blob('a')],
      passwords: ['pw'],
      options: { way: 'picture', passwords: 'not this' },
      pictures: { picture },
    });
    expect(posted.at(-1)?.message.type).toBe('done');
    expect(Object.keys(given).sort()).toEqual(['passwords', 'picture', 'way']);
    expect(given.way).toBe('picture');
    expect(given.picture).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(given.picture as Uint8Array)).toBe('PIC');
    expect(given.passwords).toEqual(['pw']);
  });

  it('hands no picture key to the engine for a run without pictures', async () => {
    let given: Record<string, unknown> = {};
    const { handle } = setup({
      run: async (_files, options) => {
        given = options;
        return [new Uint8Array([1])];
      },
    });
    await handle({ type: 'run', requestId: 7, toolId: 'merge-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(Object.keys(given)).toEqual(['passwords']);
  });

  it('maps a refused picture and a picture too large by their names, carrying nothing of the picture', async () => {
    const { PictureRefused, PictureTooLarge } = await import('../../src/widget/option-values');
    expect(failureKind(new PictureRefused())).toBe('picture-refused');
    expect(failureKind(Object.assign(new Error('x'), { name: 'PictureRefused' }))).toBe('picture-refused');
    expect(failureKind(new Error(new PictureRefused().message))).toBe('engine');
    expect(failureKind(new PictureTooLarge())).toBe('picture-too-large');
    expect(failureKind(Object.assign(new Error('x'), { name: 'PictureTooLarge' }))).toBe('picture-too-large');
    expect(failureKind(new Error(new PictureTooLarge().message))).toBe('engine');
    const { handle, posted } = setup({
      run: async () => {
        throw new PictureTooLarge();
      },
    });
    await handle({ type: 'run', requestId: 8, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, pictures: { picture: new File(['x'], 'secret-photo.jpg') } });
    expect(posted.map(({ message }) => message)).toEqual([{ type: 'failed', requestId: 8, kind: 'picture-too-large' }]);
    expect(JSON.stringify(posted)).not.toContain('secret-photo');
  });

  it('ignores a run whose pictures are of the wrong shape', async () => {
    const { handle, posted } = setup(joiner);
    await handle({ type: 'run', requestId: 9, toolId: 'merge-pdf', files: [blob('a')], passwords: [undefined], options: {}, pictures: { picture: 'bytes' } });
    expect(posted).toEqual([]);
  });
});

describe('loading one fixed set before any file is read', () => {
  /** A file that writes to the log when the worker copies it. */
  const loggedFile = (log: string[], text = 'abc') =>
    new (class extends Blob {
      override arrayBuffer() {
        log.push('file read');
        return super.arrayBuffer();
      }
    })([text]);

  /** Libraries that write to the log when started and when loaded, each held until `release` is called for it. */
  function heldLibraries(log: string[], fail: string[] = []) {
    const releases = new Map<string, () => void>();
    const make = (name: string) => () => {
      log.push(`start ${name}`);
      return new Promise<unknown>((resolve, reject) => {
        releases.set(name, () => {
          log.push(`loaded ${name}`);
          if (fail.includes(name)) reject(new Error('network'));
          else resolve({ name, zipSync: (entries: Record<string, Uint8Array>) => new Uint8Array(Object.keys(entries).length) });
        });
      });
    };
    const libraries = { qpdf: make('qpdf'), fflate: make('fflate'), pdflib: make('pdflib'), pdfjs: make('pdfjs'), pictureThumbnail: make('pictureThumbnail'), certificates: make('certificates') };
    const release = async (...names: string[]) => {
      for (const name of names) {
        releases.get(name)?.();
        await new Promise((done) => setTimeout(done, 0));
      }
    };
    return { libraries, release };
  }

  function harness(engine: EngineModule, options: { fail?: string[]; open?: () => Promise<{ render(): Promise<Uint8Array>; close(): Promise<void> }> } = {}) {
    const log: string[] = [];
    const posted: FromWorker[] = [];
    const { libraries, release } = heldLibraries(log, options.fail);
    const handle = createHandler({
      loadEngine: async () => {
        log.push('engine');
        return engine;
      },
      libraries,
      tools: {
        qpdf: async () => 'qpdf instance',
        fflate: async () => 'fflate module',
        pdflib: async () => 'pdf-lib',
        canvas: async () => 'canvas',
        inflateStream: async () => 'inflate',
      },
      post: (message) => {
        if (message.type === 'prepared') log.push('prepared');
        posted.push(message);
      },
      openDocument: async () => {
        log.push('open');
        return options.open ? options.open() : { render: async () => new Uint8Array([1]), close: async () => {} };
      },
      settleHoldMs: 200,
    });
    return { log, posted, handle, release };
  }

  const tick = () => new Promise((done) => setTimeout(done, 0));

  for (const outcome of [{ kind: 'ready', pages: 2 }, { kind: 'damaged' }, { kind: 'needs-password' }] as const) {
    it(`loads the engine, then its reading set in order, starts the thumbnail code, and only then reads the file (${outcome.kind})`, async () => {
      const engine: EngineModule = {
        loads: { read: ['fflate', 'qpdf'], job: ['qpdf'] },
        run: async () => [],
        inspect: async () => outcome,
      };
      const { log, posted, handle, release } = harness(engine);
      const reading = handle({ type: 'inspect', requestId: 1, toolId: 'sign-pdf', file: loggedFile(log) });
      await tick();
      // Both reading libraries are started together, in the one order, before either has loaded.
      expect(log).toEqual(['engine', 'start qpdf', 'start fflate']);
      await release('qpdf', 'fflate');
      await reading;
      expect(log).toEqual(['engine', 'start qpdf', 'start fflate', 'loaded qpdf', 'loaded fflate', 'start pdfjs', 'file read']);
      expect(replies(posted)).toEqual([{ type: 'inspected', requestId: 1, outcome }]);
      // `prepared` waits for the thumbnail code, posted once.
      await release('pdfjs');
      await handle({ type: 'inspect', requestId: 2, toolId: 'sign-pdf', file: loggedFile(log) });
      expect(posted.filter((message) => message.type === 'prepared')).toEqual([{ type: 'prepared', requestId: 0 }]);
      expect(log.filter((line) => line.startsWith('start'))).toEqual(['start qpdf', 'start fflate', 'start pdfjs']);
    });
  }

  it('starts the picture thumbnail step for a tool whose thumbnails are pictures, and never PDF.js', async () => {
    const engine: EngineModule = { loads: { read: ['fflate'], job: ['fflate', 'pdflib'] }, thumbnails: 'picture', run: async () => [], inspect: async () => ({ kind: 'damaged' }) };
    const { log, handle, release } = harness(engine);
    const reading = handle({ type: 'inspect', requestId: 1, toolId: 'images-to-pdf', file: loggedFile(log) });
    await tick();
    await release('fflate');
    await reading;
    expect(log).toEqual(['engine', 'start fflate', 'loaded fflate', 'start pictureThumbnail', 'file read']);
  });

  it('loads the same set for a prepare message, which carries no file', async () => {
    const engine: EngineModule = { loads: { read: ['qpdf'], job: ['qpdf'] }, run: async () => [], inspect: async () => ({ kind: 'ready', pages: 1 }) };
    const { log, posted, handle, release } = harness(engine);
    const preparing = handle({ type: 'prepare', requestId: 1, toolId: 'merge-pdf' });
    await tick();
    await release('qpdf');
    await preparing;
    await release('pdfjs');
    expect(log).toEqual(['engine', 'start qpdf', 'loaded qpdf', 'start pdfjs', 'loaded pdfjs', 'prepared']);
    expect(posted).toEqual([{ type: 'prepared', requestId: 0 }]);
  });

  it('does not fail a read when the thumbnail code fails, and still settles', async () => {
    const engine: EngineModule = { loads: { read: ['qpdf'], job: ['qpdf'] }, run: async () => [], inspect: async () => ({ kind: 'ready', pages: 3 }) };
    const { log, posted, handle, release } = harness(engine, { fail: ['pdfjs'] });
    const reading = handle({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file: loggedFile(log) });
    await tick();
    await release('qpdf');
    await reading;
    await release('pdfjs');
    expect(posted).toEqual([
      { type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } },
      { type: 'prepared', requestId: 0 },
    ]);
  });

  it('posts a reading failure only once the set has settled', async () => {
    const engine: EngineModule = {
      loads: { read: ['qpdf'], job: ['qpdf'] },
      run: async () => [],
      inspect: async () => {
        throw new RangeError('Array buffer allocation failed');
      },
    };
    const { posted, handle, release, log } = harness(engine);
    const reading = handle({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file: loggedFile(log) });
    await tick();
    await release('qpdf');
    await tick();
    await tick();
    // The read has failed, but the thumbnail code is still arriving: nothing is posted yet.
    expect(posted).toEqual([]);
    await release('pdfjs');
    await reading;
    expect(posted).toEqual([
      { type: 'prepared', requestId: 0 },
      { type: 'failed', requestId: 1, kind: 'memory' },
    ]);
  });

  it('holds a reading failure for the set at most the hold, so a stalled network cannot keep it back', async () => {
    const engine: EngineModule = {
      loads: { read: [], job: [] },
      run: async () => [],
      inspect: async () => {
        throw new RangeError('Array buffer allocation failed');
      },
    };
    const { posted, handle } = harness(engine);
    const started = Date.now();
    // PDF.js never arrives.
    await handle({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file: blob('a') });
    expect(Date.now() - started).toBeGreaterThanOrEqual(150);
    expect(posted).toEqual([{ type: 'failed', requestId: 1, kind: 'memory' }]);
  });

  it('settles at once when the reading set fails, and says the tool could not be loaded', async () => {
    const engine: EngineModule = { loads: { read: ['qpdf'], job: ['qpdf'] }, run: async () => [], inspect: async () => ({ kind: 'ready', pages: 1 }) };
    const { log, posted, handle, release } = harness(engine, { fail: ['qpdf'] });
    const reading = handle({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file: loggedFile(log) });
    await tick();
    await release('qpdf');
    await reading;
    expect(log).not.toContain('file read');
    expect(log).not.toContain('start pdfjs');
    expect(posted).toEqual([
      { type: 'prepared', requestId: 0 },
      { type: 'failed', requestId: 1, kind: 'engine-load' },
    ]);
  });

  for (const ending of ['gives a file', 'gives no file', 'throws at once'] as const) {
    it(`loads every job library, the zip step included, before the engine runs, when the job ${ending}`, async () => {
      const engine: EngineModule = {
        loads: { read: ['qpdf'], job: ['pdflib', 'qpdf', 'fflate'] },
        run: async (files) => {
          log.push('run');
          if (ending === 'throws at once') throw new Error('damaged');
          return ending === 'gives a file' ? [new Uint8Array(files.length)] : [];
        },
      };
      const { log, posted, handle, release } = harness(engine);
      const running = handle({ type: 'run', requestId: 3, toolId: 'sign-pdf', files: [loggedFile(log)], passwords: [undefined], options: {}, zip: { stem: 'report', partSuffix: 'part' } });
      await tick();
      expect(log).toEqual(['engine', 'start qpdf', 'start fflate', 'start pdflib']);
      await release('qpdf', 'fflate', 'pdflib');
      await running;
      expect(log).toEqual(['engine', 'start qpdf', 'start fflate', 'start pdflib', 'loaded qpdf', 'loaded fflate', 'loaded pdflib', 'file read', 'run']);
      // A job starts no thumbnail code and posts no `prepared`.
      expect(posted.some((message) => message.type === 'prepared')).toBe(false);
      expect(posted.at(-1)?.type).toBe(ending === 'throws at once' ? 'failed' : 'done');
    });
  }

  it('refuses a library the engine did not declare for the step, fetching nothing, and fails as engine-load', async () => {
    const asked: string[] = [];
    const engine: EngineModule = {
      loads: { read: ['qpdf'], job: ['qpdf'] },
      // Asks for pdf-lib, then swallows the refusal; the step still fails.
      run: async (_files, _options, _progress, tools) => {
        await tools.pdflib!().catch(() => asked.push('pdflib refused'));
        return [new Uint8Array([1])];
      },
      inspect: async (_file, _password, tools) => {
        await tools.fflate!();
        return { kind: 'ready', pages: 1 };
      },
    };
    const { log, posted, handle, release } = harness(engine);
    const running = handle({ type: 'run', requestId: 1, toolId: 'merge-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    await tick();
    await release('qpdf');
    await running;
    expect(asked).toEqual(['pdflib refused']);
    expect(posted).toEqual([{ type: 'failed', requestId: 1, kind: 'engine-load' }]);
    const reading = handle({ type: 'inspect', requestId: 2, toolId: 'merge-pdf', file: blob('a') });
    await tick();
    await release('qpdf', 'pdfjs');
    await reading;
    expect(replies(posted).at(-1)).toEqual({ type: 'failed', requestId: 2, kind: 'engine-load' });
    expect(log.filter((line) => line.startsWith('start'))).not.toContain('start pdflib');
    expect(log.filter((line) => line.startsWith('start'))).not.toContain('start fflate');
  });

  it('gives an engine the keys that fetch nothing in every step', async () => {
    let canvas: unknown;
    const engine: EngineModule = {
      loads: { read: [], job: [] },
      run: async (_files, _options, _progress, tools) => {
        canvas = await tools.canvas!();
        return [new Uint8Array([1])];
      },
    };
    const { posted, handle } = harness(engine);
    await handle({ type: 'run', requestId: 1, toolId: 'merge-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(canvas).toBe('canvas');
    expect(posted.at(-1)?.type).toBe('done');
  });

  it("gives the browser's decompressor (inflateStream, fetching nothing) to every PDF engine's reading and to the PDF to JPG and PNG, PDF to text and Repair PDF jobs", async () => {
    expect(toolLibrary.inflateStream).toBe('always');
    const ids = readdirSync(join(__dirname, '../../src/engines/tools')).filter((name) => name.endsWith('.ts')).map((name) => name.replace(/\.ts$/, ''));
    let readers = 0;
    for (const id of ids) {
      const real = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
      // A PDF engine reads with qpdf (the shared reading, inspect.ts).
      if (!real.loads.read.includes('qpdf')) continue;
      const seen: string[] = [];
      const engine: EngineModule = {
        loads: real.loads,
        inspect: async (_file, _password, tools) => {
          seen.push(`read ${String(await tools.inflateStream?.())}`);
          return { kind: 'ready', pages: 1 };
        },
        run: async (_files, _options, _progress, tools) => {
          seen.push(`job ${String(await tools.inflateStream?.())}`);
          return [new Uint8Array([1])];
        },
      };
      const { handle, release } = harness(engine);
      const reading = handle({ type: 'inspect', requestId: 1, toolId: id, file: blob('a') });
      await tick();
      await release(...real.loads.read, 'pdfjs');
      await reading;
      expect(seen, id).toContain('read inflate');
      readers++;
      if (['pdf-to-images', 'pdf-to-text', 'repair-pdf'].includes(id)) {
        const job = harness(engine);
        const running = job.handle({ type: 'run', requestId: 2, toolId: id, files: [blob('a')], passwords: [undefined], options: {} });
        await tick();
        await job.release(...real.loads.job);
        await running;
        expect(seen, id).toContain('job inflate');
      }
    }
    expect(readers).toBeGreaterThan(15);
  });
});

describe('a thumbnail asked for before the set settles', () => {
  function harness() {
    const opened: string[] = [];
    const posted: FromWorker[] = [];
    let releasePdfjs: () => void = () => {};
    const handle = createHandler({
      loadEngine: async () => withLoads({ run: async () => [] }),
      libraries: {
        pdfjs: () =>
          new Promise((resolve) => {
            releasePdfjs = () => resolve('pdfjs');
          }),
      },
      tools: {},
      post: (message) => posted.push(message),
      openDocument: async () => {
        opened.push('open');
        return { render: async () => new Uint8Array([1]), close: async () => {} };
      },
    });
    return { opened, posted, handle, release: () => releasePdfjs() };
  }
  const box = { width: 104, height: 136 };
  const thumb = (requestId: number) => ({ type: 'thumbnail', requestId, toolId: 'merge-pdf', file: blob('x'), page: 1, box, documentKey: 'f1' });
  const tick = () => new Promise((done) => setTimeout(done, 0));

  it('waits for the thumbnail code, then draws', async () => {
    const { opened, posted, handle, release } = harness();
    const drawing = handle(thumb(5));
    await tick();
    expect(opened).toEqual([]);
    release();
    await drawing;
    expect(opened).toEqual(['open']);
    expect(posted.map((message) => message.type)).toEqual(['prepared', 'thumbnail']);
  });

  it('is answered with no picture when dropped, and never opens its document afterwards', async () => {
    const { opened, posted, handle, release } = harness();
    const drawing = handle(thumb(5));
    await tick();
    // Dropped while its library is still loading.
    await handle({ type: 'drop-thumbnail', requestId: 5, toolId: 'merge-pdf' });
    expect(posted).toEqual([{ type: 'thumbnail', requestId: 5, image: null }]);
    release();
    await drawing;
    expect(opened).toEqual([]);
    // Answered once, before `prepared`, so the page knows the drop was in time.
    expect(posted).toEqual([
      { type: 'thumbnail', requestId: 5, image: null },
      { type: 'prepared', requestId: 0 },
    ]);
  });

  it('is not dropped once the set has settled: `prepared` comes first, so the page knows it was too late', async () => {
    const { opened, posted, handle, release } = harness();
    const drawing = handle(thumb(6));
    await tick();
    release();
    await drawing;
    await handle({ type: 'drop-thumbnail', requestId: 6, toolId: 'merge-pdf' });
    expect(opened).toEqual(['open']);
    expect(posted.map((message) => message.type)).toEqual(['prepared', 'thumbnail']);
  });
});

describe("Sign PDF's picture over its work budget, through the worker (fix-sign-picture-budget, task 3.1)", () => {
  it('posts over-budget with the work counted from the header for bomb.png, which the page accepts as a message', async () => {
    const engine = (await import('../../src/engines/tools/sign-pdf')) as unknown as EngineModule;
    const { Inflate } = await import('fflate');
    const posted: FromWorker[] = [];
    // The reading set (qpdf and fflate) stands loaded; only fflate is reached by a picture read.
    const libraries = { qpdf: async () => ({}), fflate: async () => ({ Inflate }), pdfjs: async () => ({}) };
    const handle = createHandler({ loadEngine: async () => engine, libraries, tools: { fflate: async () => ({ Inflate }) }, post: (message) => posted.push(message), settleHoldMs: 10 });
    const bomb = new Blob([readFileSync(new URL('../fixtures/item-pictures/bomb.png', import.meta.url))]);
    const started = performance.now();
    await handle({ type: 'inspect-picture', requestId: 7, toolId: 'sign-pdf', key: 'picture', file: bomb });
    expect(performance.now() - started).toBeLessThan(1000);
    const answer = replies(posted)[0];
    expect(answer).toEqual({ type: 'picture-inspected', requestId: 7, outcome: { kind: 'over-budget', work: 68_717_446_159 } });
    expect(isFromWorker(answer)).toBe(true);
  });
});

describe('libraries refused in a read', () => {
  it('fail a read and a picture read as engine-load even when the engine catches the refusal', async () => {
    const posted: FromWorker[] = [];
    const engine: EngineModule = {
      loads: { read: [], job: [] },
      run: async () => [],
      inspect: async (_file, _password, tools) => {
        try {
          await tools.pdflib!();
        } catch {
          throw new Error('damaged, says the engine');
        }
        return { kind: 'ready', pages: 1 };
      },
      inspectPicture: async (_key, _bytes, tools) => {
        await tools.fflate!().catch(() => {});
        return { kind: 'ready', pixels: 1 };
      },
    };
    const handle = createHandler({ loadEngine: async () => engine, libraries: {}, tools: { pdflib: async () => 'x', fflate: async () => 'y' }, post: (message) => posted.push(message), settleHoldMs: 10 });
    await handle({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file: blob('a') });
    await handle({ type: 'inspect-picture', requestId: 2, toolId: 'sign-pdf', key: 'picture', file: blob('b') });
    expect(replies(posted)).toEqual([
      { type: 'failed', requestId: 1, kind: 'engine-load' },
      { type: 'failed', requestId: 2, kind: 'engine-load' },
    ]);
  });

  it('are handed in a `tools` that is not thenable, so awaiting it asks for nothing', async () => {
    let seen: unknown = 'unset';
    const engine: EngineModule = {
      loads: { read: [], job: [] },
      run: async (_files, _options, _progress, tools) => {
        seen = (tools as unknown as { then?: unknown }).then;
        await (tools as unknown as Promise<unknown>);
        return [new Uint8Array([1])];
      },
    };
    const posted: FromWorker[] = [];
    const handle = createHandler({ loadEngine: async () => engine, libraries: {}, tools: {}, post: (message) => posted.push(message) });
    await handle({ type: 'run', requestId: 1, toolId: 'merge-pdf', files: [blob('a')], passwords: [undefined], options: {} });
    expect(seen).toBeUndefined();
    expect(posted.at(-1)?.type).toBe('done');
  });
});

describe('declared outcomes and engine-drawn thumbnails (add-heic-webp-tiff-to-pdf)', () => {
  const tooLarge = { kind: 'too-large' as const, reason: 'work' as const };
  const browser = { kind: 'unsupported' as const, reason: 'browser' as const };

  it('passes on an outcome the engine declared', async () => {
    const { handle, replies } = setup({ run: async () => [], outcomes: ['too-large', 'unsupported-browser'], inspect: async (file) => (file.length === 1 ? tooLarge : browser) });
    await handle({ type: 'inspect', requestId: 1, toolId: 'webp-tiff-to-pdf', file: blob('a') });
    await handle({ type: 'inspect', requestId: 2, toolId: 'webp-tiff-to-pdf', file: blob('ab') });
    expect(replies().map(({ message }) => message)).toEqual([
      { type: 'inspected', requestId: 1, outcome: tooLarge },
      { type: 'inspected', requestId: 2, outcome: browser },
    ]);
  });

  it('passes a ready outcome with a cost only from an engine that declares the shared budget (stage 2)', async () => {
    const costed = { kind: 'ready' as const, pages: 1, cost: { work: 1, decodes: 0 } };
    const declaredEngine = setup({ run: async () => [], outcomes: ['shared-budget'], inspect: async () => costed });
    await declaredEngine.handle({ type: 'inspect', requestId: 1, toolId: 'webp-tiff-to-pdf', file: blob('a') });
    expect(declaredEngine.replies().map(({ message }) => message)).toEqual([{ type: 'inspected', requestId: 1, outcome: costed }]);
    const other = setup({ run: async () => [], inspect: async () => costed });
    await other.handle({ type: 'inspect', requestId: 2, toolId: 'merge-pdf', file: blob('a') });
    expect(other.replies().map(({ message }) => message)).toEqual([{ type: 'failed', requestId: 2, kind: 'engine' }]);
  });

  it('refuses an outcome the engine did not declare, as the engine failure', async () => {
    for (const [outcome, outcomes] of [
      [tooLarge, undefined],
      [tooLarge, ['unsupported-browser']],
      [browser, ['too-large']],
    ] as const) {
      const { handle, replies } = setup({ run: async () => [], ...(outcomes ? { outcomes } : {}), inspect: async () => outcome });
      await handle({ type: 'inspect', requestId: 3, toolId: 'merge-pdf', file: blob('a') });
      expect(replies().map(({ message }) => message), JSON.stringify(outcome)).toEqual([{ type: 'failed', requestId: 3, kind: 'engine' }]);
    }
  });

  it('asks an engine that draws its own thumbnails first, and the shared drawer only when it hands the file on', async () => {
    const opened: string[] = [];
    const posted: FromWorker[] = [];
    const engine: EngineModule = {
      loads: none,
      run: async () => [],
      thumbnails: 'picture',
      drawThumbnail: async (file) => (new TextDecoder().decode(file) === 'own' ? new Uint8Array([7]) : 'shared'),
    };
    const handle = createHandler({
      loadEngine: async () => engine,
      libraries: { pictureThumbnail: async () => ({}) },
      tools: {},
      post: (message) => posted.push(message),
      openDocument: async (file) => {
        opened.push(new TextDecoder().decode(file));
        return { render: async () => new Uint8Array([9]), close: async () => {} };
      },
    });
    const box = { width: 104, height: 136 };
    await handle({ type: 'thumbnail', requestId: 5, toolId: 'webp-tiff-to-pdf', file: blob('own'), page: 1, box, documentKey: 'f1' });
    await handle({ type: 'thumbnail', requestId: 6, toolId: 'webp-tiff-to-pdf', file: blob('jpg'), page: 1, box, documentKey: 'f2' });
    const images = posted.filter((message) => message.type === 'thumbnail').map((message) => (message.type === 'thumbnail' ? [...(message.image ?? [])] : null));
    expect(images).toEqual([[7], [9]]);
    expect(opened).toEqual(['jpg']);
  });

  it('gives no thumbnail, and never asks the shared drawer, when the engine’s own drawing is refused or fails', async () => {
    const opened: string[] = [];
    const posted: FromWorker[] = [];
    const engine: EngineModule = {
      loads: none,
      run: async () => [],
      thumbnails: 'picture',
      // It asks for a library it did not declare, so its drawing is refused; and for 'fails' it throws.
      drawThumbnail: async (file, _box, tools) => {
        if (new TextDecoder().decode(file) === 'fails') throw new Error('No thumbnail.');
        // A refusal it swallows: the worker still knows the drawing asked for what it did not declare.
        await tools.fflate?.().catch(() => undefined);
        return new Uint8Array([7]);
      },
    };
    const handle = createHandler({
      loadEngine: async () => engine,
      libraries: { pictureThumbnail: async () => ({}) },
      tools: { fflate: async () => ({}) },
      post: (message) => posted.push(message),
      openDocument: async (file) => {
        opened.push(new TextDecoder().decode(file));
        return { render: async () => new Uint8Array([9]), close: async () => {} };
      },
    });
    const box = { width: 104, height: 136 };
    await handle({ type: 'thumbnail', requestId: 5, toolId: 'webp-tiff-to-pdf', file: blob('asks'), page: 1, box, documentKey: 'f1' });
    await handle({ type: 'thumbnail', requestId: 6, toolId: 'webp-tiff-to-pdf', file: blob('fails'), page: 1, box, documentKey: 'f2' });
    const images = posted.filter((message) => message.type === 'thumbnail').map((message) => (message.type === 'thumbnail' ? message.image : 'x'));
    expect(images).toEqual([null, null]);
    expect(opened).toEqual([]);
  });
});

describe('a form engine and the worker\'s outcome check (add-form-fields)', () => {
  const formKey = '0123456789abcdef';
  const fields = [
    { kind: 'text' as const, label: 'Name', page: 1, value: 'Ann', maxLength: 9, characters: 'standard-font' as const },
    { kind: 'check' as const, label: 'Agree', page: 1, checked: false },
    { kind: 'radio' as const, label: 'Size', page: 1, choices: ['Small', 'Large'], chosen: 0 },
    { kind: 'choice' as const, label: 'State', page: 2, choices: ['A', 'B'], chosen: null },
    { kind: 'left' as const, label: 'Sign here', page: 2, why: 'signature' as const },
  ];
  const form = { kind: 'ready' as const, pages: 2, fields, formKey };
  const formEngine = (outcome: unknown): TestEngine => ({ run: async () => [], outcomes: ['form-fields'], inspect: async () => outcome as never });
  const read = async (engine: TestEngine) => {
    const { handle, replies } = setup(engine);
    await handle({ type: 'inspect', requestId: 1, toolId: 'test-form', file: blob('a') });
    return replies().map(({ message }) => message);
  };

  it('posts a well-formed form outcome, its fields in parts, and a turned-away reason', async () => {
    // A form's fields go first in messages of at most 10, then the outcome with an empty list and the count (Fill a form, task 6.3).
    expect(await read(formEngine(form))).toEqual([
      { type: 'form-fields', requestId: 1, fields: form.fields },
      { type: 'inspected', requestId: 1, outcome: { ...form, fields: [] }, parts: 1 },
    ]);
    const many = Array.from({ length: 25 }, (_, at) => ({ kind: 'check' as const, label: `F${at}`, page: 1, checked: false }));
    const posted = await read(formEngine({ ...form, fields: many }));
    expect(posted.map((message) => (message as { type: string }).type)).toEqual(['form-fields', 'form-fields', 'form-fields', 'inspected']);
    expect(posted.slice(0, 3).map((message) => (message as { fields: unknown[] }).fields.length)).toEqual([10, 10, 5]);
    expect(posted.slice(0, 3).flatMap((message) => (message as { fields: unknown[] }).fields)).toEqual(many);
    expect(posted[3]).toMatchObject({ parts: 3 });
    expect(await read(formEngine({ ...form, fields: [] }))).toEqual([{ type: 'inspected', requestId: 1, outcome: { ...form, fields: [] } }]);
    for (const reason of ['xfa-only', 'too-many-fields', 'too-large-to-check']) {
      expect(await read(formEngine({ kind: 'unsupported', reason }))).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'unsupported', reason } }]);
    }
    // The shared outcomes still pass for a form engine.
    expect(await read(formEngine({ kind: 'needs-password' }))).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'needs-password' } }]);
  });

  it('fails as the engine when the outcome is malformed, ready without fields, or there is no reader', async () => {
    const failed = [{ type: 'failed', requestId: 1, kind: 'engine' }];
    expect(await read(formEngine({ ...form, fields: [{ ...fields[1], exportWord: 'Yes' }] }))).toEqual(failed);
    expect(await read(formEngine({ ...form, fields: [{ ...fields[0], label: 'A‮b' }] }))).toEqual(failed);
    expect(await read(formEngine({ ...form, formKey: 'nope' }))).toEqual(failed);
    expect(await read(formEngine({ kind: 'ready', pages: 2 }))).toEqual(failed);
    expect(await read({ run: async () => [], outcomes: ['form-fields'] })).toEqual(failed);
    // A badly shaped outcome from any engine is now its failure, not a message the page drops.
    expect(await read({ run: async () => [], inspect: async () => ({ kind: 'ready', pages: 1.5 }) })).toEqual(failed);
    expect(await read({ run: async () => [], inspect: async () => ({ kind: 'ready', pages: 1, name: 'secret.pdf' }) as never })).toEqual(failed);
  });

  it('refuses fields or a turned-away reason from an engine that does not declare form fields', async () => {
    const failed = [{ type: 'failed', requestId: 1, kind: 'engine' }];
    expect(await read({ run: async () => [], inspect: async () => form })).toEqual(failed);
    expect(await read({ run: async () => [], outcomes: ['too-large'], inspect: async () => form })).toEqual(failed);
    expect(await read({ run: async () => [], inspect: async () => ({ kind: 'unsupported', reason: 'xfa-only' }) })).toEqual(failed);
    // A tool with no reader is still ready with 0 pages.
    expect(await read({ run: async () => [] })).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 0 } }]);
  });

  it('maps AnswerRefused to answer-refused with nothing else on the message', async () => {
    const { AnswerRefused } = await import('../../src/widget/form-answers');
    expect(failureKind(new AnswerRefused())).toBe('answer-refused');
    const { handle, posted } = setup({
      run: async () => {
        const error = new AnswerRefused();
        Object.assign(error, { page: 3, file: 1, limit: 9, answer: 'Ann Lee' });
        throw error;
      },
    });
    await handle({ type: 'run', requestId: 5, toolId: 'test-form', files: [blob('a')], passwords: [undefined], options: { answers: [[0, 'Ann Lee']], fieldCount: 5, formKey } });
    expect(posted).toEqual([{ message: { type: 'failed', requestId: 5, kind: 'answer-refused' }, transfer: undefined }]);
    expect(isFromWorker(posted[0]!.message)).toBe(true);
    expect(JSON.stringify(posted)).not.toContain('Ann');
  });
});

describe('pictures for placed items, in the worker (add-placement-pictures)', () => {
  /** A Blob of a given size whose bytes are read only when asked, counting reads; or one whose read fails. */
  const fake = (size: number, log: { reads: number }, fail?: () => Error) =>
    new (class extends Blob {
      override get size() {
        return size;
      }
      override async arrayBuffer(): Promise<ArrayBuffer> {
        log.reads += 1;
        if (fail) throw fail();
        return new Uint8Array([1, 2, 3]).buffer;
      }
    })();

  it("passes the item's kind to the engine's picture reader, and none for a picture option", async () => {
    const seen: (string | undefined)[] = [];
    const { handle } = setup({
      ...joiner,
      inspectPicture: async (_key, _bytes, _tools, kind) => {
        seen.push(kind);
        return { kind: 'ready', pixels: 6, width: 2, height: 3, work: 10 };
      },
    });
    await handle({ type: 'inspect-picture', requestId: 3, toolId: 'test-picture', key: 'places', file: blob('P'), kind: 'photo' });
    await handle({ type: 'inspect-picture', requestId: 4, toolId: 'test-picture', key: 'picture', file: blob('P') });
    expect(seen).toEqual(['photo', undefined]);
  });

  it('hands the engine the item pictures under their key, item i at i, null kept, beside the contents, with the passwords last, each distinct Blob read once', async () => {
    let given: Record<string, unknown> = {};
    const log = { reads: 0 };
    const shared = fake(3, log);
    const own = fake(3, log);
    const { handle, posted } = setup({
      run: async (_files, options) => {
        given = options;
        return [new Uint8Array([1])];
      },
    });
    await handle({ type: 'run', requestId: 5, toolId: 'test-picture', files: [blob('a')], passwords: ['pw'], options: { places: [], items: [], pictures: 'not this', passwords: 'not this' }, itemPictures: { key: 'pictures', files: [null, shared, own, shared] } });
    expect(posted.at(-1)?.message.type).toBe('done');
    expect(Object.keys(given)).toEqual(['places', 'items', 'pictures', 'passwords']);
    const list = given.pictures as (Uint8Array | null)[];
    expect(list).toHaveLength(4);
    expect(list[0]).toBeNull();
    expect(list[1]).toBeInstanceOf(Uint8Array);
    expect(list[1]).toBe(list[3]);
    expect(list[2]).not.toBe(list[1]);
    expect(log.reads).toBe(2);
    expect(given.passwords).toEqual(['pw']);
  });

  it('stops with the out-of-memory failure, reading none, when the distinct pictures pass 4 GiB', async () => {
    const log = { reads: 0 };
    const big = fake(2 * 1024 ** 3 + 1, log);
    const other = fake(2 * 1024 ** 3, log);
    let ran = false;
    const { handle, posted } = setup({ run: async () => ((ran = true), [new Uint8Array([1])]) });
    await handle({ type: 'run', requestId: 6, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, itemPictures: { key: 'pictures', files: [big, other] } });
    expect(posted.map(({ message }) => message)).toEqual([{ type: 'failed', requestId: 6, kind: 'memory' }]);
    expect(log.reads).toBe(0);
    expect(ran).toBe(false);
    // The same Blob at two places counts once: 2 × 2 GiB of one Blob is within the limit.
    const once = fake(2 * 1024 ** 3, { reads: 0 });
    const second = setup({ run: async () => [new Uint8Array([1])] });
    await second.handle({ type: 'run', requestId: 7, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, itemPictures: { key: 'pictures', files: [once, once] } });
    expect(second.posted.at(-1)?.message.type).toBe('done');
  });

  it('gives the out-of-memory failure when reading a picture fails for lack of memory, a RangeError included', async () => {
    for (const failure of [() => new RangeError('Array buffer allocation failed'), () => new Error('Out of memory')]) {
      const { handle, posted } = setup({ run: async () => [new Uint8Array([1])] });
      await handle({ type: 'run', requestId: 8, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, itemPictures: { key: 'pictures', files: [fake(10, { reads: 0 }, failure)] } });
      expect(posted.map(({ message }) => message)).toEqual([{ type: 'failed', requestId: 8, kind: 'memory' }]);
    }
    // 100 entries of 20 MB, 2 GB in all, under the hold limit, whose reads fail for lack of memory.
    const log = { reads: 0 };
    const files = Array.from({ length: 100 }, () => fake(20 * 1024 * 1024, log, () => new RangeError('Array buffer allocation failed')));
    const { handle, posted } = setup({ run: async () => [new Uint8Array([1])] });
    await handle({ type: 'run', requestId: 9, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, itemPictures: { key: 'pictures', files } });
    expect(posted.map(({ message }) => message)).toEqual([{ type: 'failed', requestId: 9, kind: 'memory' }]);
    expect(log.reads).toBe(1);
  });

  it('ignores a run with 1,001 item pictures, or one whose entry is not a Blob, and names no picture in a failure', async () => {
    const { handle, posted } = setup(joiner);
    await handle({ type: 'run', requestId: 10, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, itemPictures: { key: 'pictures', files: Array.from({ length: 1001 }, () => null) } });
    await handle({ type: 'run', requestId: 11, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, itemPictures: { key: 'pictures', files: ['bytes'] } });
    expect(posted).toEqual([]);
    const { PictureRefused } = await import('../../src/widget/option-values');
    const refused = setup({
      run: async () => {
        throw new PictureRefused();
      },
    });
    await refused.handle({ type: 'run', requestId: 12, toolId: 'test-picture', files: [blob('a')], passwords: [undefined], options: {}, itemPictures: { key: 'pictures', files: [new File(['x'], 'secret-item-photo.jpg')] } });
    expect(refused.posted.map(({ message }) => message)).toEqual([{ type: 'failed', requestId: 12, kind: 'picture-refused' }]);
    expect(JSON.stringify(refused.posted)).not.toContain('secret-item-photo');
  });
});
