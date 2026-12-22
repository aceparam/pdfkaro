// bound-object-streams, task 3.4 (design decision 9), readings turned away: each crafted shape is turned away at reading
// within 1.5 × a same-run reference + 0.2 s, under 3 s. The reference is the count alone on the same bytes plus qpdf's
// `--show-npages` on text.pdf. Failing first: on `main` A5 read in about 11.2 s, E3 in 7.9 s, DICT4's plain copy took
// 6.0 s, ARR8 read in 1.4 s, KEA's plain copy 1.8 s and WT0's `--show-npages` alone 3.7 s, each ready or damaged; X2
// read in 21.2 s, W40 in 6.4 s, F30 in 6.6 s and T1p256 in 21.8 s (31.4 s for `--show-npages`).

import { describe, expect, it } from 'vitest';
import { a5, a6, appendSections, arrayShape, dictShape, keaShape, oneObject, objstm, buildPdf, basePlain, MiB, padding, rc4V4A5 } from './opening-helpers';
import { makeQpdf } from './stamp-helpers';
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
  // Stage 2 (PM): the rest of design decision 9's list.
  ['X2', () => appendSections(buildPdf({}), 40, { pad: 128 * MiB })],
  ['W40', () => appendSections(buildPdf({ plain: [...basePlain, padding(MiB)] }), 40, { first: 100, count: 1_000_000 })],
  ['F30', () => buildPdf({ streams: [objstm(10, [[11, 'null']], 0, 32, { filter: `/Filter [${'/FlateDecode '.repeat(30)}]` })] })],
  ['T1p256', () => buildPdf({ streams: [objstm(10, [[11, '<< /Filter /Standard /V 2 /R 3 /O <00> /U <00> /P -4 >>']], 256 * MiB, 0)], trailerExtra: '/Encrypt 11 0 R' })],
  ['RC4 V 4 A5 with /Crypt /Identity', () => rc4V4A5(40, 128 * MiB, 'Identity')],
];

/** The catalog names an array of a million numbers in an object stream (over), packed and protected by qpdf. */
async function encryptedOver(bits: 128 | 256): Promise<{ plain: Uint8Array; locked: Uint8Array }> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', buildPdf({ plain: [[1, '<< /Type /Catalog /Pages 2 0 R /X 11 0 R >>'], ...basePlain.slice(1)], streams: [objstm(10, [[11, `[${'0 '.repeat(MiB)}]`]])] }));
  expect(qpdf.call(['--object-streams=preserve', '/in.pdf', '/plain.pdf']).code).toBe(0);
  const encrypt = bits === 256 ? ['--encrypt', '--user-password=u', '--owner-password=o', '--bits=256'] : ['--allow-weak-crypto', '--encrypt', '--user-password=u', '--owner-password=o', '--bits=128', '--use-aes=n'];
  expect(qpdf.call(['--object-streams=preserve', ...encrypt, '--', '/plain.pdf', '/out.pdf']).code).toBe(0);
  return { plain: qpdf.read('/plain.pdf'), locked: qpdf.read('/out.pdf') };
}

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

  // The encrypted over-count shape (qpdf drops A5's padding when it encrypts, Build decision 24), with its password:
  // the reference is the reading of its unencrypted twin, timed in the same run, plus the page count on text.pdf.
  it.each([256, 128] as const)('the encrypted over-count shape (%i bits) with its password: too many parts, within the same-run bound', async (bits) => {
    const { plain, locked } = await encryptedOver(bits);
    const twin = await reading(plain);
    expect(twin.result.outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    const reference = twin.ms + (await npagesOnText());
    const { ms, result } = await reading(locked, 'u');
    record(`turned away encrypted ${bits}`, { bytes: locked.length, read: ms, reference });
    expect(result.outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    expect(ms).toBeLessThan(1.5 * reference + 200);
    expect(ms).toBeLessThan(3000);
    // Without its password it asks for one, as before this change, in under 1 s.
    const asked = await reading(locked);
    expect(asked.result.outcome).toEqual({ kind: 'needs-password' });
    expect(asked.ms).toBeLessThan(1000);
  });
});
