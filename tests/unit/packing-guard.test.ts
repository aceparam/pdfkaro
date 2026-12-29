// bound-qpdf-packing, design decision 6: the packing guard. Every qpdf call starts with `quickPack` (level 1), or with
// `grantedPack` (level 6) when it holds a grant from its job's packing allowance, which only pack.ts makes. A static
// scan refuses any other packing level, `compressionLevel`, and a grant made or cast outside pack.ts; an argument
// capture below the wrapper runs every engine that uses qpdf and checks what reaches qpdf itself; a same-instance test
// shows why the level is always passed.

import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { PackAllowance } from '../../src/engines/pack';
import { plainCopy } from '../../src/engines/plain';
import { grantedPack, quickPack } from '../../src/engines/qpdf';
import { readDictionaries } from '../../src/engines/qpdf-json';
import type { EngineModule, EngineTools, InspectOutcome } from '../../src/engines/types';
import { engineCode } from './engine-code';
import { allTools, engineIds, options, pdfFixtures } from './engine-loads-helpers';
import { capturingQpdf, isWrite, type Captured } from './packing-helpers';
import { fixture, makeQpdf, password } from './stamp-helpers';

// ---------------------------------------------------------------------------
// The static guard.

/** What one file's code does wrong, by the packing rules. `name` is its path from the repository's root. */
export function packingProblems(name: string, code: string): string[] {
  const problems: string[] = [];
  const inQpdf = name === 'src/engines/qpdf.ts';
  const inPack = name === 'src/engines/pack.ts';
  for (const line of code.split('\n')) {
    if (!/['"`]--compression-level/.test(line)) continue;
    const allowed = inQpdf && /^export const (quickPack = \['--compression-level=1'\]|grantedPack = \['--compression-level=6'\]) as const;$/.test(line.trim());
    if (!allowed) problems.push(`${name}: a packing level outside quickPack and grantedPack`);
  }
  if (/compressionLevel/.test(code)) problems.push(`${name}: compressionLevel`);
  if (!inPack) {
    if (/\bgrantBrand\b/.test(code)) problems.push(`${name}: grantBrand`);
    if (/\bas\s+(unknown\s+as\s+)?PackGrant\b|<PackGrant>|\bsatisfies\s+PackGrant\b/.test(code)) problems.push(`${name}: a grant cast`);
    // Grants are instances since bound-fflate-packing: made only by pack.ts's allowance.
    if (/\bnew\s+PackGrant\b/.test(code)) problems.push(`${name}: a grant made`);
  }
  return problems;
}

describe('the packing guard', () => {
  it('finds no packing level, compressionLevel or made grant outside their places', () => {
    const files = engineCode();
    expect(files.size).toBeGreaterThan(50);
    expect([...files].flatMap(([name, code]) => packingProblems(name, code))).toEqual([]);
  });

  it('finds its positive controls in the real code', () => {
    const files = engineCode();
    const qpdf = files.get('src/engines/qpdf.ts')!;
    const pack = files.get('src/engines/pack.ts')!;
    // quickPack and grantedPack are there, and would be refused anywhere else.
    expect(qpdf).toContain("export const quickPack = ['--compression-level=1'] as const;");
    expect(qpdf).toContain("export const grantedPack = ['--compression-level=6'] as const;");
    expect(packingProblems('src/engines/plain.ts', qpdf)).toEqual(['src/engines/plain.ts: a packing level outside quickPack and grantedPack', 'src/engines/plain.ts: a packing level outside quickPack and grantedPack']);
    // pack.ts makes its grants with its token (grantBrand), which would be refused anywhere else (bound-fflate-packing:
    // grants are instances made with `new PackGrant(grantBrand, …)`, not a cast).
    expect(pack).toMatch(/\bgrantBrand\b/);
    expect(pack).toMatch(/new PackGrant\(grantBrand,/);
    expect(packingProblems('src/engines/plain.ts', pack)).toEqual(['src/engines/plain.ts: grantBrand', 'src/engines/plain.ts: a grant made']);
  });

  it('refuses each form', () => {
    const refused: [string, string][] = [
      ["const options = ['--compression-level=9'];", 'a packing level outside quickPack and grantedPack'],
      ['const options = ["--compression-level=6"];', 'a packing level outside quickPack and grantedPack'],
      ['const options = [`--compression-level=${level}`];', 'a packing level outside quickPack and grantedPack'],
      ['const { compressionLevel } = settings;', 'compressionLevel'],
      ['declare const grantBrand: unique symbol;', 'grantBrand'],
      ['const pack = { bytes: 1 } as PackGrant;', 'a grant cast'],
      ['const pack = { bytes: 1 } as unknown as PackGrant;', 'a grant cast'],
      ['const pack = <PackGrant>{ bytes: 1 };', 'a grant cast'],
      ['const pack = { bytes: 1 } satisfies PackGrant;', 'a grant cast'],
      ["const pack = new PackGrant(token, 'deflate', 1, 1);", 'a grant made'],
    ];
    for (const [code, problem] of refused) expect(packingProblems('src/engines/tools/x.ts', code)).toEqual([`src/engines/tools/x.ts: ${problem}`]);
    // A level outside the two constant lines is refused in qpdf.ts too; comments are left out before the scan.
    expect(packingProblems('src/engines/qpdf.ts', "call(['--compression-level=9', ...args]);")).toHaveLength(1);
    expect(packingProblems('src/engines/tools/x.ts', 'const pack: PackGrant | undefined = allowance.grant(1);')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// What reaches qpdf.

/** The kind of a write, by its arguments: the three that never hold a grant, or any other. */
function writeKind(args: readonly string[]): 'plainCopy' | 'merge' | 'rewrite' | 'other' {
  if (args.includes('--decrypt') && args[args.length - 1] === '/plain.pdf') return 'plainCopy';
  if (args.includes('/in/0.pdf')) return 'merge';
  if (args[1] === '--progress' && args.includes('/in.pdf') && args.at(-2) === '--' && !args.includes('--pages') && !args.some((arg) => arg.startsWith('--update-from-json'))) return 'rewrite';
  return 'other';
}

const withPassword = new Set(['password.pdf', 'compress-password.pdf']);

/** Every captured call of one engine's reading and job on one fixture. */
async function captured(id: string, name: string): Promise<Captured[]> {
  const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
  const calls: Captured[] = [];
  const tools: EngineTools = { ...allTools, qpdf: () => capturingQpdf(calls) };
  const bytes = fixture(name);
  const given = withPassword.has(name) ? password : undefined;
  let outcome: InspectOutcome | undefined;
  let pages = 1;
  if (engine.inspect) {
    outcome = await engine.inspect(bytes.slice(), given, tools);
    if (outcome.kind === 'ready') pages = Math.max(1, outcome.pages);
  }
  const files = id === 'merge-pdf' ? [bytes.slice(), fixture('text.pdf')] : [bytes.slice()];
  // View PDF has no job (add-picture-tools, design decision 5): its reading is still checked.
  if (id !== 'pdf-viewer') await engine.run(files, { ...options[id]!(pages, outcome), passwords: id === 'merge-pdf' ? [given, undefined] : [given] } as never, () => {}, tools);
  return calls;
}

/** Each engine whose reading or job loads qpdf. */
const qpdfEngines = await Promise.all(engineIds.map(async (id) => [id, (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule] as const)).then((all) =>
  all.filter(([, engine]) => [...engine.loads.read, ...engine.loads.job].includes('qpdf')).map(([id]) => id),
);

/** The ordinary files each engine is run on: two by default, and files that give a write where those give none. */
const fixturesFor: Record<string, string[]> = {
  'fill-pdf-form': ['form.pdf', 'fill-kinds.pdf'],
  'flatten-pdf': ['form.pdf', 'rich.pdf'],
  'unlock-pdf': ['password.pdf', 'restricted.pdf'],
};

/** The writes each engine makes without a grant on an ordinary file: the ones a new first write would add to. */
const ungranted: Record<string, string[]> = {
  'merge-pdf': ['merge'],
  'protect-pdf': ['rewrite'],
  'unlock-pdf': ['rewrite'],
  'repair-pdf': ['rewrite'],
};

describe('what reaches qpdf', { timeout: 300_000 }, () => {
  it('covers every engine that uses qpdf, readers included', () => {
    expect(qpdfEngines).toEqual(expect.arrayContaining(['extract-images', 'pdf-to-images', 'pdf-to-text', 'merge-pdf', 'compress-pdf', 'repair-pdf']));
    expect(qpdfEngines).not.toContain('images-to-pdf');
  });

  for (const id of qpdfEngines) {
    it(`${id}: every call starts with exactly one level, level 6 only with a grant, and its ungranted writes are the expected ones`, async () => {
      vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
      onTestFinished(() => {
        vi.restoreAllMocks();
      });
      const without = new Set<string>();
      for (const name of fixturesFor[id] ?? ['rich.pdf', 'text.pdf']) {
        const calls = await captured(id, name);
        expect(calls.length).toBeGreaterThan(0);
        for (const { args, given } of calls) {
          expect([quickPack[0], grantedPack[0]]).toContain(args[0]);
          expect(args.slice(1).some((arg) => arg.startsWith('--compression-level'))).toBe(false);
          if (args[0] === grantedPack[0]) expect(given).toBe(true);
        }
        const writes = calls.filter(({ args }) => isWrite(args));
        // plainCopy and Merge's write never hold a grant; a rewrite holds one only as Repair's final write.
        for (const { args, given } of writes) {
          const kind = writeKind(args);
          if (kind === 'plainCopy' || kind === 'merge') expect(given).toBe(false);
          if (kind === 'rewrite' && given) expect(args.slice(2, -2)).toEqual(['/in.pdf', '--object-streams=generate']);
        }
        for (const { args, given } of writes) if (!given && writeKind(args) !== 'plainCopy') without.add(writeKind(args));
        // Every write given a grant packed at level 6.
        for (const { args, given } of writes) if (given) expect(args[0]).toBe(grantedPack[0]);
      }
      expect([...without].sort(), id).toEqual(ungranted[id] ?? []);
    });
  }
});

// ---------------------------------------------------------------------------
// Why the level is always passed, and what a plain copy holds.

describe('the level on one qpdf', () => {
  it('a granted write after a quick one on the same qpdf gives what a fresh qpdf gives', async () => {
    const bytes = fixture('compress-text.pdf');
    const write = ['/in.pdf', '--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--static-id', '/o.pdf'];
    const fresh = await makeQpdf();
    fresh.write('/in.pdf', bytes);
    fresh.call(write, { pack: new PackAllowance(0).grant(1) });
    const used = await makeQpdf();
    used.write('/in.pdf', bytes);
    used.call(write);
    const quick = used.read('/o.pdf');
    used.call(write, { pack: new PackAllowance(0).grant(1) });
    expect(Buffer.from(used.read('/o.pdf')).equals(Buffer.from(fresh.read('/o.pdf')))).toBe(true);
    // The quick write did pack at another level, so the test can tell them apart.
    expect(quick.length).not.toBe(fresh.read('/o.pdf').length);
  });

  it('a plain copy of every fixture holds no stream without a filter, the catalog metadata aside', { timeout: 120_000 }, async () => {
    let checked = 0;
    for (const name of pdfFixtures) {
      let plain: Uint8Array;
      try {
        plain = (await plainCopy(allTools, fixture(name), withPassword.has(name) ? password : undefined)).plain;
      } catch {
        continue;
      }
      const qpdf = await makeQpdf();
      qpdf.write('/in.pdf', plain);
      const dicts = readDictionaries(qpdf, []);
      if (!dicts) continue;
      checked++;
      const root = dicts.trailer?.['/Root'];
      const catalog = typeof root === 'string' ? dicts.objects.get(root) : undefined;
      const metadata = catalog && 'value' in catalog ? (catalog.value as Record<string, unknown>)['/Metadata'] : undefined;
      const bare = [...dicts.objects].filter(([id, entry]) => 'stream' in entry && entry.stream.dict['/Filter'] === undefined && id !== metadata).map(([id]) => `${name} ${id}`);
      expect(bare).toEqual([]);
    }
    expect(checked).toBeGreaterThan(25);
  });
});
