// bound-qpdf-packing, task 3.1 (design decision 7, with the build decisions of 18 Dec 2026): the crafted files that made
// qpdf pack for tens of seconds, each timed against a same-run reference, the same file with its crafted data replaced
// by data of the same size that packs quickly. A job passes within 1.5 × its reference, plus the level-6 time of the
// bytes it was granted, plus the level-1 time of the data its ungranted writes pack, both timed in the same run, plus
// 2 s, shortest of two rounds, and under 30 s in Node. Each also checks which writes were granted.
// Failing first: the 240 MiB shapes against an unbounded level-6 write (the stage 1 plan), the 8 MiB and 200 MiB shapes
// against `main`'s packing. The 30 MiB string and Repair's sweep are charged within the allowance, pack at level 6 as
// `main` does, and pass there too: they are bounds, not changes (record.md).
import { describe, expect, it } from 'vitest';
import { PackAllowance } from '../../src/engines/pack';
import { OutputLimit } from '../../src/engines/qpdf';
import { run as addPageNumbers } from '../../src/engines/tools/add-page-numbers';
import { run as compress } from '../../src/engines/tools/compress-pdf';
import { shrinkToBytes } from '../../src/engines/tools/compress-to-target';
import { run as repair } from '../../src/engines/tools/repair-pdf';
import { run as rotate } from '../../src/engines/tools/rotate-pdf';
import { compressPackCharge, recompressProblem } from '../../src/engines/shrink';
import { readDictionaries } from '../../src/engines/qpdf-dicts';
import { deflateSync } from 'node:zlib';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshQpdf } from '../../src/engines/plain';
import {
  bound,
  ceilingMs,
  flateForm,
  mib,
  packingTools,
  quickData,
  round,
  slowData,
  storedForm,
  stringInObjectStream,
  twoLetters,
  type Round,
} from './packing-helpers';
import { allTools } from './engine-loads-helpers';
import { hostile, latin1 } from './repair-helpers';

/** Runs two rounds, checks the bound and the ceiling, and gives what was measured, for the record. */
async function judged(name: string, job: (file: Uint8Array) => Promise<unknown>, crafted: Uint8Array, reference: Uint8Array, ungranted?: Uint8Array) {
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

const noOptions = { passwords: [] } as never;

describe('Compress PDF and Compress to a target size on 240 MiB of the slow repeat behind /FlateDecode', { timeout: 600_000 }, () => {
  // The data the ungranted final write packs at level 1, for the bound's level-1 term (build decision 2).
  const data = slowData(240 * mib);
  const crafted = flateForm(data);
  const reference = flateForm(quickData(240 * mib));

  it('the file is small, and the final write is refused a grant', async () => {
    expect(crafted.length).toBeLessThan(1_500_000);
    const watched = packingTools();
    await compress([crafted.slice()], noOptions, () => {}, watched.tools);
    expect(watched.writes()).toBe(1);
    expect(watched.grantedWrites()).toBe(0);
  });

  it('Compress PDF ends within its same-run bound', async () => {
    await judged('compress-pdf 240 MiB', (file) => compress([file], noOptions, () => {}, allTools), crafted, reference, data);
  });

  // Build decision 3: at level 1 the first write passes its cap (2 × input + 16 MiB), so the crafted file stops with the
  // output-limit words, within the bound; the reference runs to its end.
  it('Compress to a target size stops with output-limit within its same-run bound, with no write granted', async () => {
    const watched = packingTools();
    await expect(shrinkToBytes(crafted.slice(), 100_000, [], watched.tools, () => {})).rejects.toBeInstanceOf(OutputLimit);
    expect(watched.grantedWrites()).toBe(0);
    let stopped = 0;
    const job = async (file: Uint8Array) => {
      try {
        return await shrinkToBytes(file, 100_000, [], allTools, () => {});
      } catch (error) {
        if (!(error instanceof OutputLimit) || file.length !== crafted.length) throw error;
        stopped += 1;
        return undefined;
      }
    };
    await judged('compress-to-target 240 MiB', job, crafted, reference, data);
    expect(stopped).toBe(2);
  });
});

describe('Compress PDF on an 8 MiB stored stream of two letters', { timeout: 600_000 }, () => {
  const crafted = storedForm(twoLetters(8 * mib));
  const reference = storedForm(quickData(8 * mib));

  it('the final write holds a grant, and ends within its same-run bound', async () => {
    const watched = packingTools();
    await compress([crafted.slice()], noOptions, () => {}, watched.tools);
    expect(watched.grantedWrites()).toBe(1);
    await judged('compress-pdf 8 MiB stored', (file) => compress([file], noOptions, () => {}, allTools), crafted, reference);
  });
});

describe('the plain copy of 200 MiB of the slow repeat behind [/FlateDecode]', { timeout: 600_000 }, () => {
  const data = slowData(200 * mib);
  const crafted = flateForm(data, true);
  const reference = flateForm(quickData(200 * mib), true);
  const turn = (file: Uint8Array) => rotate([file], { turns: { all: 1, pages: [] }, passwords: [] } as never, () => {}, allTools);

  it('the copy packs at level 1, and Rotate PDF ends within its same-run bound', async () => {
    expect(crafted.length).toBeLessThan(3_500_000);
    const watched = packingTools();
    await rotate([crafted.slice()], { turns: { all: 1, pages: [] }, passwords: [] } as never, () => {}, watched.tools);
    const copy = watched.calls.find(({ args }) => args.includes('/plain.pdf'));
    expect(copy?.args[0]).toBe('--compression-level=1');
    await judged('rotate-pdf 200 MiB [/FlateDecode]', turn, crafted, reference, data);
  });
});

describe('a 30 MiB string inside an object stream', { timeout: 600_000 }, () => {
  it('Rotate PDF and Add page numbers each pack at level 6 only within the allowance, within their same-run bounds', async () => {
    const data = slowData(30 * mib);
    const crafted = await stringInObjectStream(data);
    const reference = await stringInObjectStream(Buffer.alloc(30 * mib, 97));
    expect(crafted.length).toBeLessThan(200_000);
    for (const [name, job] of [
      ['rotate-pdf', (file: Uint8Array, tools = allTools) => rotate([file], { turns: { all: 1, pages: [] }, passwords: [] } as never, () => {}, tools)],
      ['add-page-numbers', (file: Uint8Array, tools = allTools) => addPageNumbers([file], { position: 'bottom-centre', passwords: [] } as never, () => {}, tools)],
    ] as const) {
      const rounds = await judged(`${name} 30 MiB string`, (file) => job(file), crafted, reference, data);
      // Every grant fits the job's one allowance.
      for (const { grants } of rounds) expect(grants.reduce((sum, bytes) => sum + bytes, 0)).toBeLessThanOrEqual(new PackAllowance(crafted.length).left);
    }
  });
});

describe("Repair PDF's sweep write, with recovered unfiltered data at its kept budget", { timeout: 600_000 }, () => {
  // One picture unpacking to 18 MiB, cut 64 bytes short, beside 1.5 MB of padding so the kept budget (2 × the plain
  // copy + 16 MiB) holds what it recovers: the sweep keeps it unfiltered, and its write packs it.
  const make = (data: Uint8Array) => hostile.cutPictures(latin1(new Uint8Array(zlib(data))), 1, data.length, true, 1_500_000);
  const zlib = (data: Uint8Array) => deflateSync(data, { level: 9 });

  it('ends within its same-run bound', async () => {
    const crafted = make(slowData(18 * mib));
    const reference = make(quickData(18 * mib));
    const watched = packingTools();
    const [out] = await repair([crafted.slice()], noOptions, () => {}, watched.tools);
    expect(out).toBeDefined();
    // The sweep write held a grant for what it recovered.
    const sweep = watched.calls.find(({ args }) => args.includes('--update-from-json=/update.json') && args.at(-1) === '/out.pdf');
    expect(sweep?.given).toBe(true);
    await judged('repair-pdf sweep 18 MiB', (file) => repair([file], noOptions, () => {}, allTools), crafted, reference);
  });
});

describe('the compress charge', { timeout: 300_000 }, () => {
  it('a compress write on an ordinary file holds a grant: compress-text.pdf', async () => {
    const file = new Uint8Array(readFileSync(join(__dirname, '../fixtures/compress-text.pdf')));
    const watched = packingTools();
    await compress([file], noOptions, () => {}, watched.tools);
    expect(watched.writes()).toBe(1);
    expect(watched.grantedWrites()).toBe(1);
  });

  it('counts twice the listing, the bound on object text, on the worst case of `(` and `)`', async () => {
    // A 4 MiB string of random parentheses: qpdf's JSON writes each as one byte, the object text escapes each.
    // Written escaped in the source, so the string's value is 4 MiB of `(` and `)` at random.
    const letters = twoLetters(4 * mib);
    const next = Buffer.alloc(2 * letters.length);
    for (let at = 0; at < letters.length; at++) {
      next[2 * at] = 92;
      next[2 * at + 1] = letters[at] === 97 ? 40 : 41;
    }
    const file = await stringInObjectStream(next);
    const qpdf = await freshQpdf(allTools, file);
    const dicts = readDictionaries(qpdf, []);
    expect(dicts?.bytes).toBeDefined();
    const plain = await freshQpdf(allTools, file);
    plain.call(['/in.pdf', '--object-streams=disable', '--compress-streams=n', '/plain.pdf']);
    const objectText = plain.size('/plain.pdf');
    expect(objectText).toBeGreaterThan(dicts!.bytes!);
    expect(objectText).toBeLessThanOrEqual(2 * dicts!.bytes!);
    const count = await recompressProblem(qpdf, [], dicts, new Set(), file.length, allTools);
    expect(compressPackCharge(count, dicts, new Map())).toBeGreaterThanOrEqual(objectText);
  });
});
