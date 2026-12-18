// Shared by the packing tests (bound-qpdf-packing): a qpdf from the real wrapper that records what reaches qpdf beneath
// it, the crafted shapes of design decision 7 with their same-size references, and the same-run timing rule.

import { createRequire } from 'node:module';
import { appendFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { expect, vi } from 'vitest';
import { PackAllowance } from '../../src/engines/pack';
import { createQpdf, grantedPack, type Qpdf } from '../../src/engines/qpdf';
import type { EngineTools } from '../../src/engines/types';
import { allTools } from './engine-loads-helpers';
import { makeQpdf } from './stamp-helpers';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
export const mib = 1024 * 1024;

/** One call as qpdf itself received it: its arguments, an argument file read out, and whether the wrapper was given a grant. */
export type Captured = { args: string[]; given: boolean };

/** A qpdf from the real wrapper over a factory whose `callMain` records what it is given. */
export async function capturingQpdf(calls: Captured[]): Promise<Qpdf> {
  const factory = require('@neslinesli93/qpdf-wasm') as (options: Record<string, unknown>) => Promise<{ callMain(args: string[]): number; FS: { readFile(path: string): Uint8Array } }>;
  let given = false;
  const wrapped = async (settings: Record<string, unknown>) => {
    const module = await factory(settings);
    const callMain = module.callMain.bind(module);
    module.callMain = (args: string[]) => {
      const read = args.flatMap((arg) => (arg.startsWith('@') ? new TextDecoder().decode(module.FS.readFile(arg.slice(1))).split('\n').filter(Boolean) : [arg]));
      calls.push({ args: read, given });
      return callMain(args);
    };
    return module;
  };
  const qpdf = await createQpdf(async () => wrapped, wasm);
  const call = qpdf.call.bind(qpdf);
  qpdf.call = (args, callOptions) => {
    given = callOptions?.pack !== undefined;
    try {
      return callOptions === undefined ? call(args) : call(args, callOptions);
    } finally {
      given = false;
    }
  };
  return qpdf;
}

/** The writes a call makes: a PDF to /out.pdf or /plain.pdf (not the structural check's /dev/null, nor JSON). */
export const isWrite = (args: readonly string[]) => /^\/(out|plain)\.pdf$/.test(args[args.length - 1] ?? '') && !args.some((arg) => arg.startsWith('--json'));

/** Tools whose qpdf records every call, and the writes among them that packed at level 6. */
export function packingTools(): { tools: EngineTools; calls: Captured[]; grantedWrites: () => number; writes: () => number } {
  const calls: Captured[] = [];
  return {
    tools: { ...allTools, qpdf: () => capturingQpdf(calls) },
    calls,
    grantedWrites: () => calls.filter(({ args }) => isWrite(args) && args[0] === grantedPack[0]).length,
    writes: () => calls.filter(({ args }) => isWrite(args)).length,
  };
}

// ---------------------------------------------------------------------------
// The data.

/** A small fixed random source, so every run makes the same files. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

/** `bytes` of two letters, `a` and `b`, at random, repeating every `period` bytes (the whole length: not repeating). */
export function twoLetters(bytes: number, period = bytes): Buffer {
  const next = random(5);
  const data = Buffer.alloc(bytes);
  for (let at = 0; at < bytes; at++) data[at] = at < period ? (next() < 0.5 ? 97 : 98) : data[at - period]!;
  return data;
}

/** The 2,000-byte repeat of two letters that packs slowest at level 6 for what it holds. */
export const slowData = (bytes: number) => twoLetters(bytes, 2000);

/** The reference's data: zeros of the same size, which pack quickly at every level. */
export const quickData = (bytes: number) => Buffer.alloc(bytes, 0);

/** Zlib data of `data`, packed tightly here so a small file holds it. */
export const zlibOf = (data: Uint8Array) => deflateSync(data, { level: 9, memLevel: 9 });

/** A one-page PDF whose page names each stream as a form, with a classic cross-reference table. */
export function pdfWith(streams: { data: Uint8Array; dict: string }[]): Uint8Array {
  const text = (value: string) => Buffer.from(value, 'latin1');
  const parts: Buffer[] = [text('%PDF-1.7\n')];
  let length = 9;
  const offsets: number[] = [];
  const add = (part: Buffer) => {
    parts.push(part);
    length += part.length;
  };
  const objects: Buffer[] = [
    text('<< /Type /Catalog /Pages 2 0 R >>'),
    text('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + streams.length} 0 R /Resources << /XObject << ${streams.map((_, at) => `/X${at} ${4 + at} 0 R`).join(' ')} >> >> >>`),
    ...streams.map(({ data, dict }) => Buffer.concat([text(`<< /Length ${data.length}${dict} >>\nstream\n`), Buffer.from(data), text('\nendstream')])),
    text('<< /Length 0 >>\nstream\n\nendstream'),
  ];
  objects.forEach((object, at) => {
    offsets.push(length);
    add(text(`${at + 1} 0 obj\n`));
    add(object);
    add(text('\nendobj\n'));
  });
  const table = length;
  add(text(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`));
  return new Uint8Array(Buffer.concat(parts));
}

const form = ' /Type /XObject /Subtype /Form /BBox [0 0 1 1]';

/** A form stream of `data` packed behind `/FlateDecode`, or behind `[/FlateDecode]`. */
export const flateForm = (data: Uint8Array, array = false) => pdfWith([{ data: zlibOf(data), dict: `${form} /Filter ${array ? '[/FlateDecode]' : '/FlateDecode'}` }]);

/** A form stream of `data` stored with no filter. */
export const storedForm = (data: Uint8Array) => pdfWith([{ data, dict: form }]);

/**
 * A file whose catalog names a string of `data` (letters only), kept by qpdf inside an object stream packed tightly, so
 * the file is small and its object text large.
 */
export async function stringInObjectStream(data: Uint8Array): Promise<Uint8Array> {
  const text = (value: string) => Buffer.from(value, 'latin1');
  const objects = [text('<< /Type /Catalog /Pages 2 0 R /Foo 4 0 R >>'), text('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'), text('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'), Buffer.concat([text('('), Buffer.from(data), text(')')])];
  const parts: Buffer[] = [text('%PDF-1.7\n')];
  let length = 9;
  const offsets: number[] = [];
  for (const [at, object] of objects.entries()) {
    offsets.push(length);
    const part = Buffer.concat([text(`${at + 1} 0 obj\n`), object, text('\nendobj\n')]);
    parts.push(part);
    length += part.length;
  }
  parts.push(text(`xref\n0 5\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  const qpdf = await makeQpdf();
  qpdf.write('/a.pdf', new Uint8Array(Buffer.concat(parts)));
  // Test-only, outside src/: the tightest packing, given after the wrapper's own level, so it is the one qpdf keeps.
  const made = qpdf.call(['/a.pdf', '--object-streams=generate', '--compression-level=9', '--static-id', '/b.pdf']);
  if (made.code !== 0) throw new Error('The object-stream file could not be made.');
  return qpdf.read('/b.pdf');
}

// ---------------------------------------------------------------------------
// Timing.

/** The bytes each grant made in a call took, recorded while `call` runs. */
export async function withGrants<T>(call: () => Promise<T>): Promise<{ value: T; granted: number[] }> {
  const granted: number[] = [];
  const grant = PackAllowance.prototype.grant;
  const spy = vi.spyOn(PackAllowance.prototype, 'grant').mockImplementation(function (this: PackAllowance, bytes: number) {
    const made = grant.call(this, bytes);
    if (made) granted.push(made.bytes);
    return made;
  });
  try {
    return { value: await call(), granted };
  } finally {
    spy.mockRestore();
  }
}

/** How long qpdf takes to pack `bytes` of the slowest data at level 6 under a grant, in this run: what grants of that many bytes may cost. */
export async function levelSixMs(bytes: number): Promise<number> {
  if (bytes <= 0) return 0;
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', storedForm(slowData(bytes)));
  const start = performance.now();
  const written = qpdf.call(['/in.pdf', '--compress-streams=y', '/out.pdf'], { pack: new PackAllowance(bytes).grant(bytes) });
  const ms = performance.now() - start;
  if (written.code !== 0) throw new Error('qpdf could not pack the timing data.');
  return ms;
}

/**
 * How long qpdf takes to pack `data` at level 1 with no grant, in this run: what the design lets an ungranted write
 * spend on the same MiB of the same shape (build decision 2).
 */
export async function levelOneMs(data: Uint8Array | undefined): Promise<number> {
  if (!data || data.length === 0) return 0;
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', storedForm(data));
  const start = performance.now();
  const written = qpdf.call(['/in.pdf', '--compress-streams=y', '/out.pdf']);
  const ms = performance.now() - start;
  if (written.code !== 0) throw new Error('qpdf could not pack the timing data.');
  return ms;
}

/** One timed round: the job on the crafted file, the same job on its reference, and the level-6 and level-1 times it is allowed. */
export type Round = { job: number; reference: number; granted: number; levelOne: number; grants: number[] };

/**
 * Times one job on `crafted` and on `reference`, recording the crafted job's grants and their level-6 time, and the
 * level-1 time of `ungranted`, the data its ungranted writes pack.
 */
export async function round(job: (file: Uint8Array) => Promise<unknown>, crafted: Uint8Array, reference: Uint8Array, ungranted?: Uint8Array): Promise<Round> {
  let start = performance.now();
  const { granted: grants } = await withGrants(() => job(crafted.slice()));
  const jobMs = performance.now() - start;
  start = performance.now();
  await job(reference.slice());
  const referenceMs = performance.now() - start;
  const granted = await levelSixMs(grants.reduce((sum, bytes) => sum + bytes, 0));
  const levelOne = await levelOneMs(ungranted);
  return { job: jobMs, reference: referenceMs, granted, levelOne, grants };
}

/** The ceiling every crafted job stays under, in Node. */
export const ceilingMs = 30_000;

/**
 * The same-run bound (design decision 7, with build decision 2's level-1 term): the shortest job of two rounds within
 * 1.5 × the shortest reference, plus the shortest level-6 time of its grants, plus the shortest level-1 time of what its
 * ungranted writes pack, plus 2 s; every job under the ceiling.
 */
export function bound(rounds: readonly Round[]): { job: number; reference: number; granted: number; levelOne: number; limit: number; slowest: number } {
  const job = Math.min(...rounds.map((each) => each.job));
  const reference = Math.min(...rounds.map((each) => each.reference));
  const granted = Math.min(...rounds.map((each) => each.granted));
  const levelOne = Math.min(...rounds.map((each) => each.levelOne));
  return { job, reference, granted, levelOne, limit: 1.5 * reference + granted + levelOne + 2000, slowest: Math.max(...rounds.map((each) => each.job)) };
}

/** No options: the jobs these shapes run take none. */
export const noOptions = { passwords: [] } as never;

/** Runs two rounds, checks the bound and the ceiling, and gives what was measured, for the record. */
export async function judged(name: string, job: (file: Uint8Array) => Promise<unknown>, crafted: Uint8Array, reference: Uint8Array, ungranted?: Uint8Array): Promise<Round[]> {
  const rounds: Round[] = [];
  for (let at = 0; at < 2; at++) rounds.push(await round(job, crafted, reference, ungranted));
  const found = bound(rounds);
  // For the change's record: the file's size, each round's times and grants, and the bound.
  const line = `[packing] ${name}: file ${crafted.length} B; job ${Math.round(found.job)} ms (slowest ${Math.round(found.slowest)}); reference ${Math.round(found.reference)} ms; granted ${rounds[0]!.grants.join('+') || 'none'} B = ${Math.round(found.granted)} ms; level 1 ${Math.round(found.levelOne)} ms; limit ${Math.round(found.limit)} ms`;
  if (process.env.PACKING_LOG) appendFileSync(process.env.PACKING_LOG, `${line}\n`);
  expect(found.slowest, `${name}: under the ceiling`).toBeLessThan(ceilingMs);
  expect(found.job, `${name}: within the same-run bound`).toBeLessThanOrEqual(found.limit);
  return rounds;
}
