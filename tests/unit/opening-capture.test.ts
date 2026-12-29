// The capture guard of bound-object-streams (task 3.5, design decision 8; stage 2, PM and code review): every qpdf
// call that opens the visitor's bytes, at reading or in a job, spends one opening from the allowance. An opening is a
// call naming a path that holds the visitor's own bytes (calls on plain copies and outputs are not openings of them).
// Each reading and each job is run on its own, with `OpeningAllowance.prototype.spend` watched, and the openings must
// equal the spends; a stand-in engine that opens the file once more without spending is caught (the positive control).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countJob, spendOpening } from '../../src/engines/inspect';
import { OpeningAllowance } from '../../src/engines/opening';
import type { Qpdf } from '../../src/engines/qpdf';
import type { EngineModule, EngineTools, InspectOutcome } from '../../src/engines/types';
import { allTools, engineIds, options, takesTwo } from './engine-loads-helpers';
import { makeQpdf } from './stamp-helpers';

const fixtureDir = join(__dirname, '../fixtures');
const fixture = (name: string) => new Uint8Array(readFileSync(join(fixtureDir, name)));
const pdfIds = engineIds.filter((id) => id !== 'images-to-pdf' && id !== 'webp-tiff-to-pdf' && id !== 'scan-to-pdf' && id !== 'text-to-pdf');
// One plain file, one of 500 pages, one form, one whose object streams are encrypted (the key call), one damaged.
const files: [string, string | undefined][] = [
  ['text.pdf', undefined],
  ['pages-500.pdf', undefined],
  ['fill-kinds.pdf', undefined],
  ['compress-password.pdf', 'open-sesame'],
  ['damaged-xref.pdf', undefined],
];

/** Tools whose qpdf instances count every call naming a path that holds `visitor`'s bytes. */
function watching(visitor: Uint8Array): { tools: EngineTools; openings: () => number } {
  let openings = 0;
  // The visitor's file itself, or one that begins with all of it (Sign with a certificate adds its signature after it).
  const same = (data: Uint8Array) => data.length >= visitor.length && Buffer.from(data.subarray(0, visitor.length)).equals(Buffer.from(visitor));
  const qpdf = async (): Promise<Qpdf> => {
    const inner = await makeQpdf();
    const holding = new Set<string>();
    return new Proxy(inner, {
      get(target, key, receiver) {
        if (key === 'write')
          return (path: string, data: Uint8Array) => {
            if (same(data)) holding.add(path);
            else holding.delete(path);
            return target.write(path, data);
          };
        if (key === 'call')
          return (args: string[], ...rest: unknown[]) => {
            // An argument file (`@/args`, as `callWithArgumentFile` writes) is read for its arguments too.
            const all = args.flatMap((arg) => (arg.startsWith('@') ? new TextDecoder().decode(target.read(arg.slice(1))).split('\n') : [arg]));
            // Each file the call names is one opening (Merge PDF names every file in one call).
            openings += new Set(all.filter((arg) => holding.has(arg))).size;
            return (target.call as (...all: unknown[]) => unknown)(args, ...rest);
          };
        const value = Reflect.get(target, key, receiver) as unknown;
        return typeof value === 'function' ? (value as (...all: unknown[]) => unknown).bind(target) : value;
      },
    });
  };
  return { tools: { ...allTools, qpdf }, openings: () => openings };
}

/** Runs `body` and gives the openings of `visitor`'s bytes it made and the openings it spent. */
async function measured(visitor: Uint8Array, body: (tools: EngineTools) => Promise<unknown>): Promise<{ openings: number; spends: number }> {
  const spend = vi.spyOn(OpeningAllowance.prototype, 'spend');
  const { tools, openings } = watching(visitor);
  try {
    await body(tools).catch(() => undefined);
    return { openings: openings(), spends: spend.mock.results.filter((result) => result.type === 'return' && result.value === true).length };
  } finally {
    spend.mockRestore();
  }
}

afterEach(() => vi.restoreAllMocks());

describe('every opening of the visitor\'s bytes spends from the allowance', () => {
  it.each(pdfIds)('%s: its reading and its job, on each file', async (id) => {
    const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
    for (const [name, password] of files) {
      const file = fixture(name);
      let outcome: InspectOutcome | undefined;
      const reading = await measured(file, async (tools) => {
        outcome = await engine.inspect!(file, password, tools);
      });
      expect(reading.openings, `${id} reading ${name}`).toBe(reading.spends);
      const pages = outcome?.kind === 'ready' ? outcome.pages : 1;
      const list = takesTwo(id) ? [file, file] : [file];
      const job = await measured(file, (tools) => engine.run(list, { ...options[id]!(pages, outcome), passwords: list.map(() => password) }, () => {}, tools));
      expect(job.openings, `${id} job ${name}`).toBe(job.spends);
    }
  }, 300_000);

  it('catches an opening that does not spend (the positive control)', async () => {
    const file = fixture('text.pdf');
    // A stand-in job: counts the file, spends one opening for one call, then opens the file once more unspent.
    const stand = (spendSecond: boolean) =>
      measured(file, async (tools) => {
        const qpdf = (await tools.qpdf!()) as Qpdf;
        qpdf.write('/in.pdf', file);
        const allowance = await countJob(qpdf, file, [], tools);
        spendOpening(allowance);
        qpdf.call(['--show-npages', '/in.pdf']);
        if (spendSecond) spendOpening(allowance);
        qpdf.call(['--check', '/in.pdf']);
      });
    const unspent = await stand(false);
    expect(unspent.openings).toBe(2);
    expect(unspent.openings).not.toBe(unspent.spends);
    const spent = await stand(true);
    expect(spent.openings).toBe(spent.spends);
  });
});
