// The opening count in every engine (bound-object-streams, tasks 2.3, 2.5, 2.7, 2.8 and 3.5): a file over its count
// is turned away at reading, and its job stops before any qpdf call opens it, with the shared output-limit failure
// (Repair PDF: too damaged); encrypted object streams are counted with the key asked once; the key's answer is read
// by `readEncryptAnswer` alone and never carries a recovered password.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { readEncryptAnswer } from '../../src/engines/encrypt-json';
import { countOpening, readPdf } from '../../src/engines/inspect';
import { OpeningAllowance, openingBudget, readingOpenings } from '../../src/engines/opening';
import { OutputLimit, type Qpdf } from '../../src/engines/qpdf';
import type { EngineModule, EngineTools } from '../../src/engines/types';
import { allTools, engineIds, options, takesTwo } from './engine-loads-helpers';
import { a6, basePlain, buildPdf, dictShape, MiB, objstm, rc4V4A5, unitsOf } from './opening-helpers';
import { inspect as repairInspect } from '../../src/engines/tools/repair-pdf';
import { damagedCopy } from './repair-helpers';
import { makeQpdf } from './stamp-helpers';

const fixtureDir = join(__dirname, '../fixtures');
const fixture = (name: string) => new Uint8Array(readFileSync(join(fixtureDir, name)));
const pdfIds = engineIds.filter((id) => id !== 'images-to-pdf' && id !== 'webp-tiff-to-pdf' && id !== 'scan-to-pdf' && id !== 'text-to-pdf');

/**
 * Every qpdf call's arguments, across every instance the tools start, and for each whether the instance had been
 * given `visitor`'s bytes (any path) before the call.
 */
function capturing(base: EngineTools = allTools, visitor?: Uint8Array): { tools: EngineTools; calls: string[][]; onVisitor: string[][]; instances: () => number } {
  const calls: string[][] = [];
  const onVisitor: string[][] = [];
  let instances = 0;
  const same = (data: Uint8Array) => visitor !== undefined && data.length === visitor.length && Buffer.from(data).equals(Buffer.from(visitor));
  const qpdf = async (): Promise<Qpdf> => {
    instances++;
    const inner = await makeQpdf();
    let holdsVisitor = false;
    return new Proxy(inner, {
      get(target, key, receiver) {
        if (key === 'write') return (path: string, data: Uint8Array) => ((holdsVisitor ||= same(data)), target.write(path, data));
        if (key === 'call')
          return (args: string[], ...rest: unknown[]) => {
            // An argument file (`@/args`, as `callWithArgumentFile` writes) is recorded by its arguments.
            const all = args.flatMap((arg) => (arg.startsWith('@') ? new TextDecoder().decode(target.read(arg.slice(1))).trim().split('\n') : [arg]));
            calls.push(all);
            if (holdsVisitor) onVisitor.push(all);
            return (target.call as (...all: unknown[]) => unknown)(args, ...rest);
          };
        const value = Reflect.get(target, key, receiver) as unknown;
        return typeof value === 'function' ? (value as (...all: unknown[]) => unknown).bind(target) : value;
      },
    });
  };
  return { tools: { ...base, qpdf }, calls, onVisitor, instances: () => instances };
}

/** qpdf run once on its own: writes `bytes`, runs `args` with /in.pdf and /out.pdf, gives /out.pdf. */
async function qpdfWrite(bytes: Uint8Array, args: string[]): Promise<Uint8Array> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { code, printed } = qpdf.call([...args, '/in.pdf', '/out.pdf']);
  expect(code, printed).toBe(0);
  return qpdf.read('/out.pdf');
}

const encryptions = {
  rc4_40: ['--allow-weak-crypto', '--encrypt', '--user-password=u', '--owner-password=o', '--bits=40', '--'],
  rc4_128: ['--allow-weak-crypto', '--encrypt', '--user-password=u', '--owner-password=o', '--bits=128', '--use-aes=n', '--'],
  aes_128: ['--encrypt', '--user-password=u', '--owner-password=o', '--bits=128', '--use-aes=y', '--'],
  aes_256: ['--encrypt', '--user-password=u', '--owner-password=o', '--bits=256', '--'],
} as const;

/**
 * A shape qpdf keeps when it writes the file again: the catalog names object 11, a string of `bytes` letters in an
 * object stream (qpdf drops unnamed objects and an object stream's padding). A string of 4 MiB is within its budget
 * and settled only by counting; an array of a million numbers is over (400 units a token).
 */
const named = (object: string) =>
  buildPdf({
    plain: [[1, '<< /Type /Catalog /Pages 2 0 R /X 11 0 R >>'], ...basePlain.slice(1)],
    streams: [objstm(10, [[11, object], [12, '<< /A 1 /B 2 >>']])],
  });
const counted = () => named(`(${'a'.repeat(4 * MiB)})`);
const over = () => named(`[${'0 '.repeat(MiB)}]`);

async function unitsWith(bytes: Uint8Array, password: string | undefined, tools: EngineTools = allTools) {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const counts = await countOpening(qpdf, bytes, password === undefined ? [] : [`--password=${password}`], tools, { budgets: readingOpenings });
  return counts.kind === 'over' ? counts : { kind: counts.kind, units: counts.allowance.cost };
}

describe('readEncryptAnswer', () => {
  const fixtures = readdirSync(fixtureDir).filter((name) => name.endsWith('.pdf')).sort();
  const opens = new Set(['password.pdf', 'restricted.pdf', 'compress-password.pdf', 'text.pdf', 'pages-500.pdf']);
  it.each(fixtures)('%s: reads the fields it keeps, with and without the key', async (name) => {
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', fixture(name));
    const passwordArgs = name === 'password.pdf' || name === 'compress-password.pdf' ? ['--password=open-sesame'] : [];
    for (const extra of [[], ['--show-encryption-key']]) {
      const { code, out } = qpdf.call([...passwordArgs, '--json=2', '--json-key=encrypt', ...extra, '/in.pdf']);
      const answer = readEncryptAnswer(out);
      if (code !== 0 && !opens.has(name)) {
        // A file qpdf cannot open gives no answer, or one with nothing to read.
        if (answer) expect(answer.key).toBeUndefined();
        continue;
      }
      expect(answer, name).toBeDefined();
      expect(Object.keys(answer!).sort()).toEqual(['R', 'V', 'bits', 'encrypted', 'key', 'method', 'streamMethod']);
      expect(answer!.key !== undefined).toBe(answer!.encrypted && extra.length === 1);
    }
  });

  it('never keeps the recovered user password of an R 3 file opened with its owner password', async () => {
    const r3 = await qpdfWrite(fixture('text.pdf'), ['--allow-weak-crypto', '--encrypt', '--user-password=SecretUser1', '--owner-password=o', '--bits=128', '--use-aes=n', '--']);
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', r3);
    const { out } = qpdf.call(['--password=o', '--json=2', '--json-key=encrypt', '--show-encryption-key', '/in.pdf']);
    // Positive control: qpdf's answer carries it.
    expect(out).toContain('SecretUser1');
    const answer = readEncryptAnswer(out)!;
    expect(answer.R).toBe(3);
    expect(JSON.stringify({ ...answer, key: answer.key && [...answer.key] })).not.toContain('SecretUser1');
  });

  it('gives undefined, with no sentence from the text, for anything that is not qpdf\'s answer', () => {
    for (const text of ['', 'not json', '{"encrypt": 3}', '[]', '{"encrypt":{"encrypted":"yes"}}']) expect(readEncryptAnswer(text)).toBeUndefined();
  });
});

describe('encrypted object streams', () => {
  it.each(Object.keys(encryptions) as (keyof typeof encryptions)[])('%s: counted with the key as the plain file is', async (kind) => {
    const plain = await qpdfWrite(counted(), ['--object-streams=preserve']);
    const locked = await qpdfWrite(plain, ['--object-streams=preserve', ...encryptions[kind]]);
    const clear = await unitsWith(plain, undefined);
    expect(clear.kind).toBe('within');
    for (const password of ['u', 'o']) {
      const { calls, tools } = capturing();
      const qpdf = (await tools.qpdf!()) as Qpdf;
      qpdf.write('/in.pdf', locked);
      const answer = await countOpening(qpdf, locked, [`--password=${password}`], tools, { budgets: readingOpenings });
      expect(answer.kind).toBe('within');
      const units = answer.kind === 'over' ? 0 : answer.allowance.cost;
      // The /Encrypt dictionary adds one entry and a few bytes; the unpacked stream is the same.
      expect(Math.abs(units - (clear as { units: number }).units)).toBeLessThan(0.001 * units + 10_000);
      // The key was asked once, on its own call.
      expect(calls.filter((args) => args.includes('--show-encryption-key'))).toHaveLength(1);
      expect(calls).toHaveLength(1);
    }
  });

  it('turns a large encrypted object stream away with no AES step (charged its bound)', async () => {
    const plain = await qpdfWrite(counted(), ['--object-streams=preserve']);
    const locked = await qpdfWrite(plain, ['--object-streams=preserve', ...encryptions.aes_256]);
    const without: EngineTools = { ...allTools };
    delete without.decryptAesCbc;
    expect(await unitsWith(locked, 'u', without)).toMatchObject({ kind: 'over' });
  });

  it('turns an encrypted file over its count away once its password is given', async () => {
    const plain = await qpdfWrite(over(), ['--object-streams=preserve']);
    expect(await unitsWith(plain, undefined)).toMatchObject({ kind: 'over' });
    const locked = await qpdfWrite(plain, ['--object-streams=preserve', ...encryptions.aes_256]);
    expect(await unitsWith(locked, 'u')).toMatchObject({ kind: 'over' });
    // Without its password the key call fails and qpdf can open none of its object streams either: what was counted
    // before the key, and the reading asks for the password.
    expect(await unitsWith(locked, undefined)).toMatchObject({ kind: 'within' });
    expect((await readPdf(locked, undefined, allTools)).outcome).toEqual({ kind: 'needs-password' });
    expect((await readPdf(locked, 'u', allTools)).outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
  }, 60_000);
});

/** The most zeros in one `/Crypt /Identity` object stream whose count stays within one opening's budget, by halving. */
async function identityJustUnder(): Promise<{ file: Uint8Array; pad: number }> {
  let low = MiB;
  let high = 16 * MiB;
  while (high - low > low >> 6) {
    const mid = (low + high) >> 1;
    const file = rc4V4A5(1, mid, 'Identity');
    const answer = await unitsWith(file, undefined);
    if (answer.kind === 'within' && answer.units <= openingBudget(file.length)) low = mid;
    else high = mid;
  }
  return { file: rc4V4A5(1, low, 'Identity'), pad: low };
}

describe('an RC4 V 4 file whose object streams carry /Crypt /Identity (stage 2, security S-1)', () => {
  it('qpdf 12.2 decrypts each object stream by its /DecodeParms /Name: /Identity not at all, /StdCF with RC4, none with the file\'s RC4', async () => {
    for (const [crypt, reads] of [['Identity', true], ['StdCF', true], ['none', false]] as const) {
      const qpdf = await makeQpdf();
      qpdf.write('/in.pdf', rc4V4A5(2, 1000, crypt, '<< /Marker 42 >>'));
      const shown = qpdf.call(['--show-object=11', '/in.pdf']);
      // `none` stores the data unencrypted, so the file's RC4 garbles it and qpdf cannot read the object.
      expect(shown.code === 0 && shown.out.trim() === '<< /Marker 42 >>', crypt).toBe(reads);
      expect(qpdf.call(['--check', '/in.pdf']).code === 0, crypt).toBe(reads);
    }
  });

  it('is over by its count with 40 streams of 128 MiB, with no key call (no stream needs the key)', async () => {
    const { calls, tools } = capturing();
    const file = rc4V4A5(40, 128 * MiB, 'Identity');
    const qpdf = (await tools.qpdf!()) as Qpdf;
    qpdf.write('/in.pdf', file);
    expect((await countOpening(qpdf, file, [], tools, { budgets: readingOpenings })).kind).toBe('over');
    expect(calls).toEqual([]);
    expect((await readPdf(file, undefined, allTools)).outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
  }, 120_000);

  it('is within when built just under its budget, counted as plain; /StdCF gives the same units', async () => {
    const { file, pad } = await identityJustUnder();
    const identity = (await unitsWith(file, undefined)) as { kind: string; units: number };
    expect(identity.kind).toBe('within');
    expect(identity.units).toBeGreaterThan(0.95 * openingBudget(file.length));
    expect((await readPdf(file, undefined, allTools)).outcome.kind).toBe('ready');
    const stdcf = (await unitsWith(rc4V4A5(1, pad, 'StdCF'), undefined)) as { kind: string; units: number };
    expect(stdcf.kind).toBe('within');
    expect(Math.abs(stdcf.units - identity.units)).toBeLessThan(10_000);
    // Failing first: a walk that applies the file's RC4 to every object stream (the `none` file is what it would read)
    // garbles the data, and the stream is charged its bound: over.
    expect((await unitsWith(rc4V4A5(1, pad, 'none'), undefined)).kind).toBe('over');
  }, 300_000);
});

describe('the reading', () => {
  it.each([['A6', a6], ['DICT', () => dictShape(200_000)]])('%s: too many parts, with no qpdf call', async (_, make) => {
    const { tools, calls } = capturing();
    const read = await readPdf(make(), undefined, tools);
    expect(read.outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    expect(read.tree).toBe('packed');
    expect(calls).toEqual([]);
  });

  it('reads every fixture as before, counting first', async () => {
    const names = ['text.pdf', 'pages-500.pdf', 'multilingual.pdf', 'password.pdf', 'compress-password.pdf', 'restricted.pdf'];
    for (const name of names) {
      const read = await readPdf(fixture(name), name.includes('password') ? 'open-sesame' : undefined, allTools);
      expect(read.outcome.kind, name).toBe('ready');
      expect(read.allowance, name).toBeDefined();
    }
  });
});

describe('/Encrypt or /ID in an object stream (T1)', () => {
  // T1b: /Encrypt in a 128 MiB object stream; T1p64 and T1id64: /Encrypt or /ID in a 64 MiB TIFF-predicted one. On
  // `main` qpdf unpacked the stream before it checked any password (T1p256: 31 s); now no qpdf call is made at all.
  const t1 = (trailer: string, pad: number, dictExtra = '') =>
    buildPdf({ streams: [objstm(10, [[11, '<< /Filter /Standard /V 2 /R 3 /O <00> /U <00> /P -4 >>']], pad, 0, { dictExtra })], trailerExtra: trailer });
  const shapes = {
    T1b: () => t1('/Encrypt 11 0 R', 128 * MiB),
    T1p64: () => t1('/Encrypt 11 0 R', 64 * MiB, '/DecodeParms << /Predictor 2 /Columns 1024 >>'),
    T1id64: () => t1('/ID [11 0 R 11 0 R]', 64 * MiB, '/DecodeParms << /Predictor 2 /Columns 1024 >>'),
  };
  it.each(Object.keys(shapes) as (keyof typeof shapes)[])('%s is too many parts, with or without a password, and no qpdf call', async (name) => {
    const file = shapes[name]();
    for (const password of [undefined, 'u']) {
      const { tools, calls } = capturing();
      const read = await readPdf(file, password, tools);
      expect(read.outcome, `${name} ${password}`).toMatchObject({ kind: 'unsupported', reason: 'too-many-parts' });
      expect(calls).toEqual([]);
    }
  }, 60_000);
});

describe('every job on a file over its count', () => {
  it.each(pdfIds)('%s stops before any qpdf call opens the file', async (id) => {
    const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
    const file = a6();
    const { tools, calls, onVisitor } = capturing(allTools, file);
    const files = takesTwo(id) ? [fixture('text.pdf'), file] : [file];
    const error = await engine.run(files, { ...options[id]!(1), passwords: [] }, () => {}, tools).then(
      () => undefined,
      (failure: Error) => failure,
    );
    expect(error, id).toBeInstanceOf(Error);
    if (id === 'repair-pdf') expect(error!.name).toBe('RepairFailed');
    // View PDF has no job at all: its run refuses at once.
    else if (id === 'pdf-viewer') expect(error!.message).toBe('This tool makes no file.');
    else expect(error).toBeInstanceOf(OutputLimit);
    // No qpdf call at all: the count makes none on a file with no encryption, and Merge PDF counts every file first.
    // Compare two PDFs counts and reads its files in turn, so the first is opened; the one over its count never is.
    expect(id === 'compare-pdf' ? onVisitor : calls, id).toEqual([]);
  }, 60_000);
});

describe('Repair PDF and a chain the count cannot read', () => {
  const unreadableChain = (file: Uint8Array) => new Uint8Array(Buffer.from(Buffer.from(file).toString('latin1').replace(/startxref\n\d+/, 'startxref\n7'), 'latin1'));

  it('takes the pdf-lib route, with no qpdf call on the visitor\'s bytes, when a large object stream is in doubt', async () => {
    const file = unreadableChain(a6());
    const engine = (await import('../../src/engines/tools/repair-pdf.ts')) as EngineModule;
    const { tools, onVisitor } = capturing(allTools, file);
    // The pdf-lib route then judges its own view (bound-stream-unpacking): too damaged, or the output-limit failure.
    await engine.run([file], { passwords: [] }, () => {}, tools).catch((error: Error) => expect(['RepairFailed', 'OutputLimit']).toContain(error.name));
    expect(onVisitor).toEqual([]);
    // Positive control: the same capture sees qpdf's calls on a file the count reads.
    const plain = buildPdf({});
    const control = capturing(allTools, plain);
    await engine.run([plain], { passwords: [] }, () => {}, control.tools);
    expect(control.onVisitor.length).toBeGreaterThan(0);
  }, 120_000);

  it('lets qpdf decide, as before, when nothing large is in doubt', async () => {
    const file = unreadableChain(buildPdf({ streams: [objstm(10, [[11, 'null']])] }));
    const engine = (await import('../../src/engines/tools/repair-pdf.ts')) as EngineModule;
    const { tools, onVisitor } = capturing(allTools, file);
    await engine.run([file], { passwords: [] }, () => {}, tools).catch(() => undefined);
    expect(onVisitor.length).toBeGreaterThan(0);
  }, 120_000);
});

describe('Compress PDF past its openings', () => {
  // 2,000 pictures read in 10 batches of 200, each batch its own qpdf opening. `pad` bytes of white space in an object
  // stream make each opening cost `share` of its budget: with 8 budgets a job, one held back for the final write, the
  // batches run out and the rest are kept as they were, with the kept note.
  const pictures = 2_000;
  const withPad = (pad: number) =>
    buildPdf({
      plain: [
        ...basePlain,
        ...Array.from({ length: pictures }, (_, i): [number, string] => [
          100 + i,
          '<< /Type /XObject /Subtype /Image /Width 64 /Height 64 /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /DCTDecode /Length 2 >>\nstream\nxx\nendstream',
        ]),
      ],
      streams: [objstm(10, [[11, 'null']], pad)],
    });
  async function nearBudget(share: number): Promise<Uint8Array> {
    let pad = 0;
    let file = withPad(pad);
    for (let round = 0; round < 3; round++) {
      const units = (await unitsOf(file)) as number;
      pad = Math.max(0, pad + Math.floor((share * openingBudget(file.length) - units) / 16));
      file = withPad(pad);
    }
    return file;
  }
  async function job(file: Uint8Array, id: 'compress-pdf' | 'compress-to-target' = 'compress-pdf') {
    const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
    const { tools, instances } = capturing();
    const stages: string[] = [];
    const started = performance.now();
    const outputs = await engine.run([file], { ...options[id]!(1), passwords: [] }, (progress) => stages.push((progress as { stage: string }).stage), tools);
    return { instances: instances(), kept: stages.includes('kept'), outputs, ms: performance.now() - started };
  }
  async function checked(output: Uint8Array): Promise<number> {
    const qpdf = await makeQpdf();
    qpdf.write('/out.pdf', output);
    return qpdf.call(['--check', '/out.pdf']).code;
  }

  it('reads every batch of a file that costs little to open (the positive control)', async () => {
    const file = await nearBudget(0);
    const done = await job(file);
    expect(done.kept).toBe(false);
    expect(done.instances).toBeGreaterThanOrEqual(1 + pictures / 200 + 1);
  }, 120_000);

  it('stops reading batches once only the final write\'s opening is left, and keeps the rest with the note', async () => {
    const file = await nearBudget(0.85);
    expect(await unitsOf(file)).toBeGreaterThan(0.8 * openingBudget(file.length));
    const done = await job(file);
    expect(done.kept).toBe(true);
    // The listing, at most 8 openings in all, and the final write.
    expect(done.instances).toBeLessThan(1 + pictures / 200 + 1);
    // The file is written, passes qpdf's check, and the job ends under 30 s (about 5 s in Node).
    for (const output of done.outputs) expect(await checked(output)).toBe(0);
    expect(done.ms).toBeLessThan(30_000);
  }, 120_000);

  it('Compress to a target size on the same file: no more than 8 budgets, a file or none as its rules say, under 30 s', async () => {
    const file = await nearBudget(0.85);
    const spend = vi.spyOn(OpeningAllowance.prototype, 'spend');
    try {
      const done = await job(file, 'compress-to-target');
      const spent = spend.mock.results.filter((result) => result.type === 'return' && result.value === true).length;
      // One opening costs about 0.85 of a budget: at most 8 budgets is at most 9 openings.
      expect(spent).toBeLessThanOrEqual(9);
      expect(done.outputs.length).toBeLessThanOrEqual(1);
      for (const output of done.outputs) expect(await checked(output)).toBe(0);
      expect(done.ms).toBeLessThan(30_000);
    } finally {
      spend.mockRestore();
    }
  }, 120_000);
});

describe('a reading near its budget that must read raw data in several calls (stage 2, PM and code review)', () => {
  // `streams` drawings of 100 bytes that do not pack, each behind `[/FlateDecode]`: their dictionary bound passes the
  // re-pack budget, so their raw data is read in calls of 2,000 ids, each an opening of the visitor's bytes; each
  // opening is made to cost `share` of one budget.
  const noise = (seed: number) => {
    const bytes = Buffer.alloc(100);
    let state = seed >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      bytes[i] = state >>> 24;
    }
    return deflateSync(bytes);
  };
  // The cost comes from a dictionary of one repeated key (about 1,700 units a byte, kept as one entry by qpdf), so
  // qpdf's memory stays small while each opening costs near its budget.
  const shape = (streams: number, keys: number) =>
    buildPdf({
      plain: [
        [1, '<< /Type /Catalog /Pages 2 0 R >>'],
        [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
        [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents [${Array.from({ length: streams }, (_, i) => `${100 + i} 0 R`).join(' ')}] >>`],
        ...Array.from({ length: streams }, (_, i): [number, string] => {
          const data = noise(i + 1);
          return [100 + i, `<< /Filter [/FlateDecode] /Length ${data.length} >>\nstream\n${data.toString('latin1')}\nendstream`];
        }),
      ],
      streams: [objstm(10, [[11, `<< ${'/a 1 '.repeat(keys)}>>`]])],
    });
  /** The shape with the most keys whose count stays within `share` of one opening's budget, by halving. */
  async function costing(streams: number, share: number): Promise<Uint8Array> {
    const fits = async (keys: number) => {
      const file = shape(streams, keys);
      const units = await unitsOf(file);
      return typeof units === 'number' && units <= share * openingBudget(file.length);
    };
    let low = 0;
    let high = 1 << 22;
    while (high - low > Math.max(1, low >> 8)) {
      const mid = (low + high) >> 1;
      if (await fits(mid)) low = mid;
      else high = mid;
    }
    return shape(streams, low);
  }
  const rawReads = (calls: string[][]) => calls.filter((args) => args.includes('--json-stream-data=file')).length;
  const packed = { kind: 'unsupported', reason: 'too-many-parts' };

  it('reads raw data within 4 budgets, and is turned away when one more call would pass them', async () => {
    // 3,000 drawings: the page count, the listing and 2 raw reads (4 openings, each 0.9 of a budget).
    const two = await costing(3_000, 0.9);
    expect(await unitsOf(two)).toBeGreaterThan(0.85 * openingBudget(two.length));
    const fits = capturing();
    expect((await readPdf(two, undefined, fits.tools)).outcome.kind).toBe('ready');
    expect(rawReads(fits.calls)).toBe(2);
    // 5,000 drawings: a third raw read would be a fifth opening, past 4 budgets: too many parts, no third call.
    const three = await costing(5_000, 0.9);
    const past = capturing();
    expect((await readPdf(three, undefined, past.tools)).outcome).toEqual(packed);
    expect(rawReads(past.calls)).toBe(2);
    // Positive control: costing little, the same 5,000 drawings are read in 3 calls and are ready.
    const cheap = capturing();
    expect((await readPdf(await costing(5_000, 0), undefined, cheap.tools)).outcome.kind).toBe('ready');
    expect(rawReads(cheap.calls)).toBe(3);
  }, 300_000);

  it.each(['flatten-pdf', 'fill-pdf-form', 'repair-pdf'])('%s: its own opening at reading spends from the same allowance', async (id) => {
    const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
    // The plain reading's 4 openings fit; the engine's own fifth does not: too many parts.
    const near = await costing(3_000, 0.9);
    expect((await readPdf(near, undefined, allTools)).outcome.kind).toBe('ready');
    expect(await engine.inspect!(near, undefined, allTools)).toEqual(packed);
    // Positive control: costing less, the engine's own opening fits.
    const control = await engine.inspect!(await costing(3_000, 0.5), undefined, allTools);
    expect(control).not.toEqual(packed);
  }, 300_000);
});

describe('tiered doubt on a damaged file (Build decision 26)', () => {
  // A one-page file whose plain dictionaries spell /N (a field's drawing) and /First (the bookmarks) before a small
  // Flate stream, so the scan of a chain it cannot read takes that stream for an object stream. Damaged by pointing
  // startxref into the first object, as Repair PDF's tests do.
  const plainShape = () =>
    buildPdf({
      plain: [
        [1, '<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R >>'],
        [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
        [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Annots [4 0 R] >>'],
        [4, '<< /Type /Annot /Subtype /Widget /Rect [10 10 90 30] /AP << /N 5 0 R >> >>'],
        [6, '<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>'],
        [7, '<< /Title (One) /Parent 6 0 R /Dest [3 0 R /Fit] >>'],
        [5, `<< /Type /XObject /Subtype /Form /BBox [0 0 80 20] /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`],
      ],
      streams: [],
    });
  const drawing = Array.from({ length: 40 }, (_, i) => `${i} ${i} m ${i + 5} ${i + 3} l S`).join('\n');

  it('a stream that is not zlib data at all is charged its bound, in Node as in Chromium', async () => {
    // 128 bytes of junk in place of Flate data, after /N and /First: no output, so nothing of it counts as accepted.
    const junk = Array.from({ length: 128 }, (_, i) => String.fromCharCode(33 + ((i * 37) % 90))).join('');
    const file = buildPdf({
      plain: [
        [1, '<< /Type /Catalog /Pages 2 0 R /Outlines << /First 3 0 R >> >>'],
        [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 /AP << /N 1 >> >>'],
        [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'],
        [5, `<< /Filter /FlateDecode /Length 128 >>\nstream\n${junk}\nendstream`],
      ],
      streams: [],
    });
    expect(await unitsOf(damagedCopy(file))).toBe('over');
  });

  for (const [kind, args] of [
    ['AES-256', encryptions.aes_256],
    ['RC4 128-bit', encryptions.rc4_128],
    ['AES-128', encryptions.aes_128],
  ] as const) {
    it(`${kind}: a damaged protected file asks for its password, and with it Repair PDF reads it`, async () => {
      const locked = damagedCopy(await qpdfWrite(await qpdfWrite(plainShape(), ['--object-streams=disable']), ['--object-streams=disable', ...args]));
      expect((await readPdf(locked, undefined, allTools)).outcome.kind).not.toBe('unsupported');
      expect(await repairInspect(locked, undefined, allTools)).toEqual({ kind: 'needs-password' });
      for (const password of ['u', 'o']) expect((await repairInspect(locked, password, allTools)).kind).toBe('ready');
    }, 60_000);
  }
});

