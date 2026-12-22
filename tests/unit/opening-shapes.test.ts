// The crafted shapes of bound-object-streams' plan that task 3.1 named and stage 2 found missing (PM and code review):
// each built in memory and given to the count, with qpdf's own answer pinned where the plan leaned on it. The shapes
// timed at reading are in opening-timed-turned-away.test.ts; A5, A6, DICT, ARR, KEA, KTRUE, WT0, WT3, DUPb, DUPs, D1,
// D3 ("a stream named 2,000 times"), E3, the predictor set, T1b, T1p64, T1id64 and the RC4 V 4 A5 are pinned elsewhere.

import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { entryCap } from '../../src/engines/opening';
import { readPdf } from '../../src/engines/inspect';
import { allTools } from './engine-loads-helpers';
import { appendSections, basePlain, buildPdf, count, MiB, objstm, oneObject, overlapping, padding, type ObjStm } from './opening-helpers';
import { makeQpdf } from './stamp-helpers';

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const fromLatin1 = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
const kindOf = async (file: Uint8Array) => (await count(file)).kind;
const reasonOf = async (file: Uint8Array) => {
  const answer = await count(file);
  return answer.kind === 'over' ? answer.reason : answer.kind;
};
async function qpdfOn(file: Uint8Array, args: string[]) {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  return qpdf.call([...args, '/in.pdf']);
}

describe('chained cross-reference streams and many entries', () => {
  it('X3: one cross-reference stream that unpacks to 128 MiB is over', async () => {
    expect(await reasonOf(appendSections(buildPdf({}), 1, { pad: 128 * MiB }))).toBe('units');
  });

  it('X2: 40 chained cross-reference streams of 128 MiB each are over', async () => {
    expect(await reasonOf(appendSections(buildPdf({}), 40, { pad: 128 * MiB }))).toBe('units');
  });

  it('W1: one section of a million free entries is within; W40, 40 such sections, is past the entry cap', async () => {
    // About 1 MB of plain bytes, as the plan's W1 and W40 were, so a million entries fit the budget.
    const padded = buildPdf({ plain: [...basePlain, padding(MiB)] });
    const w1 = appendSections(padded, 1, { first: 100, count: 1_000_000 });
    expect(await kindOf(w1)).toBe('within');
    const w40 = appendSections(padded, 40, { first: 100, count: 1_000_000 });
    expect(40 * 1_000_000).toBeGreaterThan(entryCap(w40.length));
    expect(await reasonOf(w40)).toBe('entries');
  });

  it('WT2: 40 sections of a million type-2 entries are past the entry cap', async () => {
    const rows = Buffer.alloc(1_000_000 * 9);
    for (let i = 0; i < 1_000_000; i++) {
      rows[i * 9] = 2;
      rows.writeUInt32BE(10, i * 9 + 1);
      // Every entry at index 0, so the rows pack as tightly as the plan's 1.09 MB file did.
      rows.writeUInt32BE(0, i * 9 + 5);
    }
    const base = buildPdf({ streams: [objstm(10, [[11, 'null']])] });
    expect(await reasonOf(appendSections(base, 40, { first: 100, count: 1_000_000, rows }))).toBe('entries');
  }, 60_000);

  it('W0: widths adding to 0 are unread by the walk, and qpdf refuses the file too', async () => {
    const w0 = fromLatin1(latin1(buildPdf({ streams: [objstm(10, [[11, 'null']])] })).replace('/W [1 4 4]', '/W [0 0 0]'));
    expect(await kindOf(w0)).toBe('unreadable');
    expect((await qpdfOn(w0, ['--show-npages'])).code).not.toBe(0);
  });
});

describe('filter chains', () => {
  it.each([10, 30])('F%i: an object stream behind %i Flate steps is over at once', async (steps) => {
    const file = buildPdf({ streams: [objstm(10, [[11, 'null']], 0, 32, { filter: `/Filter [${'/FlateDecode '.repeat(steps)}]` })] });
    expect(await reasonOf(file)).toBe('filters');
  });
});

describe('token-dense arrays (K shapes, 8 MiB each)', () => {
  it.each([
    ['KNAME', '/a '],
    ['KHEX', '<> '],
    ['KSTR', '() '],
    ['KREAL', '.5 '],
    ['KED', '<<>>'],
  ])('%s is over', async (_, item) => {
    expect(await reasonOf(oneObject(`[${item.repeat(Math.floor((8 * MiB) / item.length))}]`))).toBe('units');
  });
});

describe('overlapping and lying object streams', () => {
  it.each([1, 64])('OVL%i: object streams stored inside one another are each counted, and within', async (depth) => {
    const file = overlapping(depth);
    expect(await kindOf(file)).toBe('within');
    // qpdf reads the innermost object.
    expect((await qpdfOn(file, [`--show-object=${11 + 2 * (depth - 1)}`])).out.trim()).toBe('null');
  });

  it('LEN: an object stream whose /Length lies, unpacking to 128 MiB, is charged to the end of the file in doubt: over', async () => {
    const stream = objstm(10, [[11, 'null']], 128 * MiB, 0);
    const file = fromLatin1(latin1(buildPdf({ streams: [stream] })).replace(`/Length ${stream.packed.length} >>`, `/Length ${stream.packed.length + 1000} >>`));
    expect(await kindOf(file)).toBe('over');
  });

  it('D2: 20,000 objects placed at one offset (offsets not increasing) are in doubt and charged more than counted', async () => {
    const text = `(${'a'.repeat(64 * 1024)})`;
    const header = Array.from({ length: 20_000 }, (_, i) => `${11 + i} 0`).join(' ');
    const packed = deflateSync(Buffer.from(`${header}\n${text}`, 'latin1'));
    const doubted = buildPdf({ streams: [{ num: 10, packed, n: 20_000, first: header.length + 1, members: [[11, 0]] }] });
    const answer = await count(doubted);
    const plain = await count(buildPdf({ streams: [objstm(10, [[11, text]])] }));
    expect(plain.kind).toBe('within');
    // Its bound (32 × 1,032 × 16 units a packed byte) rather than its count.
    if (answer.kind === 'within' && plain.kind === 'within') expect(answer.units).toBeGreaterThan(10 * plain.units);
    else expect(answer.kind).toBe('over');
  });

  it('D4: a /N of a million with one header pair is in doubt, charged its bound with 1,000 units an object: over (qpdf calls it damaged)', async () => {
    const stream = objstm(10, [[11, 'null']]);
    const file = buildPdf({ streams: [{ ...stream, n: 1_000_000 }], plain: [[1, '<< /Type /Catalog /Pages 2 0 R /X 11 0 R >>'], ...basePlain.slice(1)] });
    expect(await kindOf(file)).toBe('over');
    expect((await qpdfOn(file, ['--show-object=11'])).code).not.toBe(0);
  });
});

describe('/Extends', () => {
  it('C1: a chain of 10,000 small object streams is within and reads as ready', async () => {
    const streams: ObjStm[] = Array.from({ length: 10_000 }, (_, i) => objstm(10 + 2 * i, [[11 + 2 * i, 'null']], 0, 32, { dictExtra: i > 0 ? `/Extends ${8 + 2 * i} 0 R` : '' }));
    const file = buildPdf({ streams });
    expect(await kindOf(file)).toBe('within');
    expect((await readPdf(file, undefined, allTools)).outcome.kind).toBe('ready');
  }, 60_000);

  it('C2: a loop of two 64 MiB object streams is counted once each, and over', async () => {
    const file = buildPdf({
      streams: [objstm(10, [[11, 'null']], 64 * MiB, 0, { dictExtra: '/Extends 12 0 R' }), objstm(12, [[13, 'null']], 64 * MiB, 0, { dictExtra: '/Extends 10 0 R' })],
    });
    expect(await reasonOf(file)).toBe('units');
  });
});

describe('several streams and nesting (stage 2, M7: every named shape has a generator)', () => {
  // ARR10x3 and DICT10x3: three object streams of 10 MiB of `0 ` or `/a 0 ` each. On `main` ARR10x3's plain copy took
  // 5.2 s at 1.5 GB and its Rotate job 19.4 s; DICT10x3's plain copy 25 s at 3.0 GB, then failed.
  const tenThree = (unit: string, open: string, close: string) => {
    const body = unit.repeat(Math.floor((10 * MiB) / unit.length));
    return buildPdf({ streams: [0, 1, 2].map((i) => objstm(10 + 2 * i, [[11 + 2 * i, `${open}${body}${close}`]])) });
  };
  it('ARR10x3 is over by units', async () => {
    expect(await reasonOf(tenThree('0 ', '[', ']'))).toBe('units');
  }, 60_000);
  it('DICT10x3 is over by units', async () => {
    expect(await reasonOf(tenThree('/a 0 ', '<<', '>>'))).toBe('units');
  }, 60_000);
  // DEEP8: one object of 4 Mi `[` then 4 Mi `]` (8 MiB). Ready on `main`; nesting past 64 is charged as one-byte
  // tokens, so it is over (design decision 11).
  it('DEEP8 is over by units', async () => {
    const half = 4 * MiB;
    expect(await reasonOf(oneObject(`${'['.repeat(half)}${']'.repeat(half)}`))).toBe('units');
  }, 60_000);
});
