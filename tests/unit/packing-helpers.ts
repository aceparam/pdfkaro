// Shared by the packing tests (bound-qpdf-packing): a qpdf from the real wrapper that records what reaches qpdf beneath
// it, the crafted shapes of design decision 7 with their same-size references, and the same-run timing rule.

import { createRequire } from 'node:module';
import { appendFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { expect, vi } from 'vitest';
import { Deflate, Inflate } from 'fflate';
import { PackAllowance } from '../../src/engines/pack';
import { createQpdf, grantedPack, type Qpdf } from '../../src/engines/qpdf';
import type { EngineTools } from '../../src/engines/types';
import { zlibDeflate } from '../../src/engines/zlib';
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

/**
 * `bytes` of 0 and 255 at random, repeating every 32,000 bytes (bound-fflate-packing): inside zlib's 32 KiB window, so
 * a file holds it in little, but fflate at level 6 packs it at about the speed of data that never repeats.
 */
export function twoValuedRows(bytes: number, period = 32_000): Uint8Array {
  const next = random(7);
  const data = new Uint8Array(bytes);
  for (let at = 0; at < bytes; at++) data[at] = at < period ? (next() < 0.5 ? 0 : 255) : data[at - period]!;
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

/**
 * A grey picture of 2 × 2 blocks, each 0 or 255 at random (bound-fflate-packing): drawn on a Letter page at 300 ppi
 * (3,300 pixels a side), Compress PDF scales it by half to a picture of 0 and 255 at random, which our deflate packs
 * slowest at level 6 and level 9.
 */
export function twoValuedBlocks(side: number, seed: number): Uint8Array {
  const next = random(seed);
  const data = new Uint8Array(side * side);
  for (let y = 0; y < side; y += 2) {
    for (let x = 0; x < side; x += 2) {
      const value = next() < 0.5 ? 0 : 255;
      for (let dy = 0; dy < 2 && y + dy < side; dy++) for (let dx = 0; dx < 2 && x + dx < side; dx++) data[(y + dy) * side + x + dx] = value;
    }
  }
  return data;
}

/** An 8-bit grey picture of `data`, `side` pixels square, stored without loss behind /FlateDecode. */
export const greyPicture = (side: number, data: Uint8Array) => ({ data: zlibOf(data), dict: ` /Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode` });

/**
 * The lossless pictures shape (design decision 7): `slow` pictures of `twoValuedBlocks` 3,300 pixels square (or zeros,
 * for the reference), then `zeros` pictures of zeros 3,000 pixels square, all on one Letter page.
 */
export function losslessPictures(slow: number, zeros: number, reference = false): Uint8Array {
  const pictures = [];
  for (let at = 0; at < slow; at++) pictures.push(greyPicture(3300, reference ? new Uint8Array(3300 * 3300) : twoValuedBlocks(3300, 100 + at)));
  for (let at = 0; at < zeros; at++) pictures.push(greyPicture(3000, new Uint8Array(3000 * 3000)));
  return pdfWith(pictures);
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

/**
 * The bytes each grant made in a call took, recorded while `call` runs: single-use grants (qpdf's writes) in `granted`,
 * deflate grants (our own deflate, bound-fflate-packing) in `deflated`.
 */
export async function withGrants<T>(call: () => Promise<T>): Promise<{ value: T; granted: number[]; deflated: number[] }> {
  const granted: number[] = [];
  const deflated: number[] = [];
  const grant = PackAllowance.prototype.grant;
  const deflateGrant = PackAllowance.prototype.deflateGrant;
  const spy = vi.spyOn(PackAllowance.prototype, 'grant').mockImplementation(function (this: PackAllowance, bytes: number) {
    const made = grant.call(this, bytes);
    if (made) granted.push(made.bytes);
    return made;
  });
  const deflateSpy = vi.spyOn(PackAllowance.prototype, 'deflateGrant').mockImplementation(function (this: PackAllowance, bytes: number, uses?: number) {
    const made = deflateGrant.call(this, bytes, uses);
    if (made) deflated.push(made.bytes);
    return made;
  });
  try {
    return { value: await call(), granted, deflated };
  } finally {
    spy.mockRestore();
    deflateSpy.mockRestore();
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

/** `bytes` of 0 and 255 at random: the data our deflate packs slowest at level 6 for what it holds (task 3.4). */
export function twoValued(bytes: number): Uint8Array {
  const next = random(9);
  const data = new Uint8Array(bytes);
  for (let at = 0; at < bytes; at++) data[at] = next() < 0.5 ? 0 : 255;
  return data;
}

/** How long our deflate takes to pack `bytes` of its slowest data at level 6 under a deflate grant, in this run. */
export function deflateSixMs(bytes: number): number {
  if (bytes <= 0) return 0;
  const data = twoValued(bytes);
  const start = performance.now();
  zlibDeflate(data, { Deflate, Inflate }, new PackAllowance(bytes).deflateGrant(bytes));
  return performance.now() - start;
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

/**
 * One timed round: the job on the crafted file, the same job on its reference, the level-6 time its qpdf grants and its
 * deflate grants are allowed, the level-1 time of what its ungranted writes pack, and a work term the test measured in
 * this run (bound-fflate-packing: a tool's own budget times its measured worst cost).
 */
export type Round = { job: number; reference: number; granted: number; deflated: number; levelOne: number; work: number; grants: number[]; deflateGrants: number[] };

/** What a timed shape adds to its bound beyond its grants: the data ungranted qpdf writes pack, and a work term in ms. */
export type Extra = { ungranted?: Uint8Array; work?: () => number | Promise<number> };

/**
 * Times one job on `crafted` and on `reference`, recording the crafted job's grants and their level-6 time, the
 * level-1 time of `extra.ungranted`, the data its ungranted writes pack, and the work term.
 */
export async function round(job: (file: Uint8Array) => Promise<unknown>, crafted: Uint8Array, reference: Uint8Array, extra: Extra = {}): Promise<Round> {
  let start = performance.now();
  const { granted: grants, deflated: deflateGrants } = await withGrants(() => job(crafted.slice()));
  const jobMs = performance.now() - start;
  start = performance.now();
  await job(reference.slice());
  const referenceMs = performance.now() - start;
  const granted = await levelSixMs(grants.reduce((sum, bytes) => sum + bytes, 0));
  const deflated = deflateSixMs(deflateGrants.reduce((sum, bytes) => sum + bytes, 0));
  const levelOne = await levelOneMs(extra.ungranted);
  const work = extra.work ? await extra.work() : 0;
  return { job: jobMs, reference: referenceMs, granted, deflated, levelOne, work, grants, deflateGrants };
}

/** The ceiling every crafted job stays under, in Node. */
export const ceilingMs = 30_000;

/**
 * The same-run bound (design decision 7, with build decision 2's level-1 term): the shortest job of two rounds within
 * 1.5 × the shortest reference, plus the shortest level-6 time of its qpdf grants and of its deflate grants, plus the
 * shortest level-1 time of what its ungranted writes pack, plus the shortest work term, plus 2 s; every job under the
 * ceiling.
 */
export function bound(rounds: readonly Round[]): { job: number; reference: number; granted: number; deflated: number; levelOne: number; work: number; limit: number; slowest: number } {
  const least = (pick: (each: Round) => number) => Math.min(...rounds.map(pick));
  const job = least((each) => each.job);
  const reference = least((each) => each.reference);
  const granted = least((each) => each.granted);
  const deflated = least((each) => each.deflated);
  const levelOne = least((each) => each.levelOne);
  const work = least((each) => each.work);
  return { job, reference, granted, deflated, levelOne, work, limit: 1.5 * reference + granted + deflated + levelOne + work + 2000, slowest: Math.max(...rounds.map((each) => each.job)) };
}

/** No options: the jobs these shapes run take none. */
export const noOptions = { passwords: [] } as never;

/** Runs two rounds, checks the bound and the ceiling, and gives what was measured, for the record. */
export async function judged(name: string, job: (file: Uint8Array) => Promise<unknown>, crafted: Uint8Array, reference: Uint8Array, extra: Uint8Array | Extra = {}): Promise<Round[]> {
  const given: Extra = extra instanceof Uint8Array ? { ungranted: extra } : extra;
  const rounds: Round[] = [];
  for (let at = 0; at < 2; at++) rounds.push(await round(job, crafted, reference, given));
  const found = bound(rounds);
  // For the change's record: the file's size, each round's times and grants, and the bound.
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const line = `[packing] ${name}: file ${crafted.length} B; job ${Math.round(found.job)} ms (slowest ${Math.round(found.slowest)}); reference ${Math.round(found.reference)} ms; granted ${rounds[0]!.grants.join('+') || 'none'} B = ${Math.round(found.granted)} ms; deflate grants ${rounds[0]!.deflateGrants.length} of ${sum(rounds[0]!.deflateGrants)} B = ${Math.round(found.deflated)} ms; level 1 ${Math.round(found.levelOne)} ms; work ${Math.round(found.work)} ms; limit ${Math.round(found.limit)} ms`;
  if (process.env.PACKING_LOG) appendFileSync(process.env.PACKING_LOG, `${line}\n`);
  expect(found.slowest, `${name}: under the ceiling`).toBeLessThan(ceilingMs);
  expect(found.job, `${name}: within the same-run bound`).toBeLessThanOrEqual(found.limit);
  return rounds;
}

// ---------------------------------------------------------------------------
// Ordinary scans (bound-fflate-packing, stage 2).

/**
 * One near-white grey A4 page scanned at 300 ppi (2,480 by 3,508): white paper with `grain` of its pixels a little grey
 * (250), and lines of text in solid strokes from 40 fixed letters, 50 rows apart.
 */
export function nearWhiteScan(seed: number, grain = 0.03, width = 2480, height = 3508): Uint8Array {
  const next = random(seed);
  const data = new Uint8Array(width * height).fill(255);
  const shapes = random(7);
  const letters = Array.from({ length: 40 }, () => {
    const letter = new Uint8Array(14 * 24).fill(255);
    const bars = 2 + Math.floor(shapes() * 2);
    for (let bar = 0; bar < bars; bar++) {
      const thick = 2 + Math.floor(shapes() * 2);
      if (shapes() < 0.5) {
        const x0 = Math.floor(shapes() * (14 - thick));
        for (let row = 2; row < 22; row++) for (let t = 0; t < thick; t++) letter[row * 14 + x0 + t] = 25;
      } else {
        const y0 = 2 + Math.floor(shapes() * (20 - thick));
        for (let column = 1; column < 13; column++) for (let t = 0; t < thick; t++) letter[(y0 + t) * 14 + column] = 25;
      }
    }
    return letter;
  });
  for (let y = 300; y < height - 300; y += 50) {
    let x = 250;
    while (x < width - 250 - 14 * 12) {
      const word = 2 + Math.floor(next() * 9);
      for (let at = 0; at < word; at++, x += 15) {
        const letter = letters[Math.floor(next() * 40)]!;
        for (let row = 0; row < 24; row++) for (let column = 0; column < 14; column++) if (letter[row * 14 + column] !== 255) data[(y + row) * width + x + column] = letter[row * 14 + column]!;
      }
      x += 15;
    }
  }
  for (let at = 0; at < data.length; at++) if (data[at] === 255 && next() < grain) data[at] = 250;
  return data;
}

/** `pages` near-white grey scans, one an A4 page, each drawn over its page, stored without loss as a scanner's software would. */
export function nearWhiteScans(pages: number): Uint8Array {
  const text = (value: string) => Buffer.from(value, 'latin1');
  const kids = Array.from({ length: pages }, (_, at) => `${3 + 3 * at} 0 R`).join(' ');
  const objects: Buffer[] = [text('<< /Type /Catalog /Pages 2 0 R >>'), text(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`)];
  for (let at = 0; at < pages; at++) {
    const page = 3 + 3 * at;
    objects.push(text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${page + 1} 0 R /Resources << /XObject << /Im0 ${page + 2} 0 R >> >> >>`));
    const drawing = text('q 595 0 0 842 0 0 cm /Im0 Do Q');
    objects.push(Buffer.concat([text(`<< /Length ${drawing.length} >>\nstream\n`), drawing, text('\nendstream')]));
    const picture = deflateSync(nearWhiteScan(11 + at), { level: 6 });
    objects.push(Buffer.concat([text(`<< /Type /XObject /Subtype /Image /Width 2480 /Height 3508 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${picture.length} >>\nstream\n`), picture, text('\nendstream')]));
  }
  const parts: Buffer[] = [text('%PDF-1.7\n')];
  let length = 9;
  const offsets: number[] = [];
  objects.forEach((object, at) => {
    offsets.push(length);
    const part = Buffer.concat([text(`${at + 1} 0 obj\n`), object, text('\nendobj\n')]);
    parts.push(part);
    length += part.length;
  });
  parts.push(text(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return new Uint8Array(Buffer.concat(parts));
}

/**
 * RGB pixels each 0 or 255 at random in each component (bound-fflate-packing, stage 2): scaled by area averaging they
 * take five values a component, the RGB shape our own steps took longest on for each unit of Compress to a target
 * size's plan.
 */
export function twoValuedRgb(side: number, seed: number): Uint8Array {
  const next = random(seed);
  const data = new Uint8Array(side * side * 3);
  for (let at = 0; at < data.length; at++) data[at] = next() < 0.5 ? 0 : 255;
  return data;
}

/**
 * RGB pixels in 2 × 2 blocks, each block's channels 0 or 255 at random: as slow per unit of the plan as `twoValuedRgb`,
 * and about four times smaller packed at level 9, so a few MB of file fill the plan's size-grown budget.
 */
export function twoValuedRgbBlocks(side: number, seed: number): Uint8Array {
  const next = random(seed);
  const data = new Uint8Array(side * side * 3);
  for (let y = 0; y < side; y += 2) {
    for (let x = 0; x < side; x += 2) {
      for (let channel = 0; channel < 3; channel++) {
        const value = next() < 0.5 ? 0 : 255;
        for (let dy = 0; dy < 2 && y + dy < side; dy++) for (let dx = 0; dx < 2 && x + dx < side; dx++) data[((y + dy) * side + x + dx) * 3 + channel] = value;
      }
    }
  }
  return data;
}

/** An 8-bit RGB picture of `data`, `side` pixels square, stored without loss behind /FlateDecode, packed at `level`. */
export const rgbPicture = (side: number, data: Uint8Array, level = 1) => ({ data: deflateSync(data, { level }), dict: ` /Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode` });
