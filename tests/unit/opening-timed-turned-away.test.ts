// bound-object-streams, task 3.4 (design decision 9), readings turned away: each crafted shape is turned away at reading
// within 1.5 × a same-run reference + 0.2 s, under 3 s. The reference is the count alone on the same bytes plus qpdf's
// `--show-npages` on text.pdf. Failing first: on `main` A5 read in about 11.2 s, E3 in 7.9 s, DICT4's plain copy took
// 6.0 s, ARR8 read in 1.4 s, KEA's plain copy 1.8 s and WT0's `--show-npages` alone 3.7 s, each ready or damaged.

import { describe, expect, it } from 'vitest';
import { a5, a6, arrayShape, dictShape, keaShape, oneObject, objstm, buildPdf, basePlain, MiB } from './opening-helpers';
import { countAlone, npagesOnText, reading, record } from './opening-timed-helpers';

// E3: a 64 MiB object stream behind a 1-bit TIFF predictor.
const e3 = () => buildPdf({ streams: [objstm(10, [[11, 'null']], 64 * MiB, 0, { dictExtra: '/DecodeParms << /Predictor 2 /BitsPerComponent 1 /Colors 1 /Columns 4096 >>' })] });
// WT0 past its entry cap: about 1 MB of plain bytes and more free cross-reference entries than the cap allows.
const wt0 = () => buildPdf({ plain: [...basePlain, [5, `<< /Length ${MiB} >>\nstream\n${' '.repeat(MiB)}\nendstream`]], freeRows: 1_700_000, packedXref: true });

const shapes: [string, () => Uint8Array][] = [
  ['A5', () => a5()],
  ['A6', () => a6()],
  ['E3', e3],
  ['DICT4', () => dictShape(838_860)],
  ['ARR8', () => arrayShape(4_200_000)],
  ['KEA', () => keaShape(4 * MiB)],
  ['KTRUE', () => oneObject(`[${'true '.repeat(1_700_000)}]`)],
  ['WT0', wt0],
];

describe('readings turned away by the opening count', { timeout: 300_000 }, () => {
  it.each(shapes)('%s: too many parts, within the same-run bound', async (name, make) => {
    const file = make();
    const reference = (await countAlone(file)) + (await npagesOnText());
    const { ms, result } = await reading(file);
    record(`turned away ${name}`, { bytes: file.length, read: ms, reference });
    expect(result.outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    expect(ms).toBeLessThan(1.5 * reference + 200);
    expect(ms).toBeLessThan(3000);
  });
});
