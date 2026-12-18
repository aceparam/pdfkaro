// bound-fflate-packing, design decision 9: the deflate guard. Our own deflate (`ZlibWriter` in zlib.ts) packs at level
// 1, or at level 6 under a deflate grant from the job's packing allowance (pack.ts). A static scan of every engine and
// worker file, comments left out, refuses: a level given to fflate outside zlib.ts (any level but 0, which the worker's
// stored zip uses); a numeric level given to `ZlibWriter`; `quickLevel` or `grantedLevel` defined outside zlib.ts; a
// grant spent outside qpdf.ts (`spendGrant`) and zlib.ts (`use`, `take`); and a run-time import in zlib.ts. Each rule
// has a positive control in the real code, and each form is shown refused.

import { describe, expect, it } from 'vitest';
import { engineCode } from './engine-code';

/** What one file's code does wrong, by the deflate rules. `name` is its path from the repository's root. */
export function deflateProblems(name: string, code: string): string[] {
  const problems: string[] = [];
  const inZlib = name === 'src/engines/zlib.ts';
  const inQpdf = name === 'src/engines/qpdf.ts';
  const inPack = name === 'src/engines/pack.ts';
  if (!inZlib) {
    // Any fflate level outside zlib.ts but 0 (the worker's zipSync stores).
    for (const match of code.matchAll(/\blevel\s*:\s*([^,}\s)]+)/g)) if (match[1] !== '0') problems.push(`${name}: a level other than 0`);
    // fflate's Deflate given a level, written out or as a shorthand.
    if (/\bnew\s+[\w.]*Deflate\s*\(\s*\{[^}]*\blevel\b/.test(code)) problems.push(`${name}: a level given to Deflate`);
    if (/\b(const|let|var|function)\s+(quickLevel|grantedLevel)\b/.test(code)) problems.push(`${name}: a deflate level defined`);
    if (/\.\s*use\s*\(\s*\)/.test(code) || /\b\w*[Gg]rant\w*\s*\??\.\s*take\s*\(/.test(code)) problems.push(`${name}: a deflate grant spent`);
  }
  if (/\bnew\s+ZlibWriter\s*\(\s*[^,]+,\s*[-+(]*\s*\d/.test(code)) problems.push(`${name}: a numeric level given to ZlibWriter`);
  if (!inQpdf && !inPack && /\bspendGrant\s*\(/.test(code)) problems.push(`${name}: a qpdf grant spent`);
  if (inZlib) {
    for (const line of code.split('\n').filter((text) => /^\s*(import|export)\b[^;]*\bfrom\s/.test(text) || /^\s*import\s+['"]/.test(text))) {
      if (!/^\s*(import|export)\s+type\b/.test(line)) problems.push(`${name}: a run-time import`);
    }
  }
  return [...new Set(problems)];
}

describe('the deflate guard', () => {
  it('finds no level, deflate grant spent or run-time import in zlib.ts outside their places', () => {
    const files = engineCode();
    expect(files.size).toBeGreaterThan(50);
    expect([...files].flatMap(([name, code]) => deflateProblems(name, code))).toEqual([]);
  });

  it('finds its positive controls in the real code', () => {
    const files = engineCode();
    const zlib = files.get('src/engines/zlib.ts')!;
    const qpdf = files.get('src/engines/qpdf.ts')!;
    const worker = files.get('src/workers/worker-core.ts')!;
    // The two levels, defined in zlib.ts, would be refused anywhere else, as would its grant calls.
    expect(zlib).toContain('export const quickLevel = 1;');
    expect(zlib).toContain('export const grantedLevel = 6;');
    expect(zlib).toMatch(/grant\.use\(\)/);
    expect(zlib).toMatch(/this\.chargedGrant\?\.take\(data\.length\)/);
    expect(zlib).toMatch(/new fflate\.Deflate\(\{ level \}/);
    expect(deflateProblems('src/engines/shrink.ts', zlib).sort()).toEqual(
      ['a deflate grant spent', 'a deflate level defined', 'a level given to Deflate', 'a level other than 0'].map((problem) => `src/engines/shrink.ts: ${problem}`),
    );
    // zlib.ts's one import is a type.
    expect(zlib).toContain("import type { PackGrant } from './pack';");
    // The qpdf wrapper spends qpdf's grants; nowhere else may.
    expect(qpdf).toMatch(/spendGrant\(pack\)/);
    expect(deflateProblems('src/engines/plain.ts', qpdf)).toEqual(['src/engines/plain.ts: a qpdf grant spent']);
    // The worker's stored zip is level 0, the one level allowed outside zlib.ts.
    expect(worker).toMatch(/zipSync\(entries, \{ level: 0 \}\)/);
    expect(deflateProblems('src/workers/worker-core.ts', worker)).toEqual([]);
  });

  it('refuses each form', () => {
    const refused: [string, string, string][] = [
      ['src/engines/tools/x.ts', 'new fflate.Deflate({ level: 9 }, ondata);', 'a level other than 0'],
      ['src/engines/tools/x.ts', 'const deflater = new Deflate({ level }, ondata);', 'a level given to Deflate'],
      ['src/workers/x.ts', 'zipSync(entries, { level: 6 });', 'a level other than 0'],
      ['src/engines/png.ts', 'new ZlibWriter(fflate, 9, ondata);', 'a numeric level given to ZlibWriter'],
      ['src/engines/zlib.ts', 'const writer = new ZlibWriter(fflate, 6, (piece) => parts.push(piece));', 'a numeric level given to ZlibWriter'],
      ['src/engines/tools/x.ts', 'const quickLevel = 6;', 'a deflate level defined'],
      ['src/engines/tools/x.ts', 'if (grant.use()) level = 6;', 'a deflate grant spent'],
      ['src/engines/tools/x.ts', 'pack?.use();', 'a deflate grant spent'],
      ['src/engines/tools/x.ts', 'grant?.take(bytes);', 'a deflate grant spent'],
      ['src/engines/tools/x.ts', 'if (spendGrant(pack)) level = 6;', 'a qpdf grant spent'],
      ['src/engines/zlib.ts', "import { PackAllowance } from './pack';", 'a run-time import'],
      ['src/engines/zlib.ts', "import './pack';", 'a run-time import'],
    ];
    for (const [name, code, problem] of refused) expect(deflateProblems(name, code), code).toContain(`${name}: ${problem}`);
    // What engines do: no grant, or a grant asked of the allowance.
    expect(deflateProblems('src/engines/png.ts', 'new ZlibWriter(fflate, undefined, ondata);')).toEqual([]);
    expect(deflateProblems('src/engines/tools/x.ts', 'zlibDeflate(data, fflate, allowance.deflateGrant(data.length));')).toEqual([]);
    expect(deflateProblems('src/engines/tools/x.ts', 'budget.take(key, pixels);')).toEqual([]);
  });
});
