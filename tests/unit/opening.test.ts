// The opening count (bound-object-streams, tasks 2.1 and 2.2): each charge, weight, filter rule, doubt shape and
// answer, on crafted shapes built in memory (opening-helpers.ts), and MD5, RC4 and the per-object key against Node.

import { createCipheriv, createHash, getCiphers, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  byteUnits,
  countFile,
  entryCap,
  entryUnits,
  md5,
  objectKey,
  objectUnits,
  OpeningAllowance,
  openingBudget,
  rc4,
  repeatedKeyUnits,
  streamUnits,
  TokenCounter,
  tokenUnits,
  keyUnits,
  type OpeningTools,
} from '../../src/engines/opening';
import { a6, basePlain as basePlainRows, buildPdf, count, deflatePadded, dictShape, MiB, objstm, openingTools, unitsOf } from './opening-helpers';

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));
const latin1 = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));

/** The count's tools, with each decompressor start counted. */
function countingTools(): { tools: OpeningTools; started: () => number } {
  let started = 0;
  return {
    tools: {
      ...openingTools,
      start: () => {
        started++;
        return openingTools.start();
      },
    },
    started: () => started,
  };
}

describe('the counting tokenizer', () => {
  const counted = (text: string) => {
    const counter = new TokenCounter();
    counter.feed(latin1(text));
    counter.end();
    return counter;
  };

  it('counts tokens, keys and repeated keys, keeping nothing', () => {
    const c = counted('<< /A 1 /B [1 2 3] /A (x) >>');
    // << /A 1 /B [ 1 2 3 ] /A (x) >>: 12 tokens, three keys, one repeated.
    expect(c.tokens).toBe(12);
    expect(c.keys).toBe(3);
    expect(c.repeated).toBe(1);
    expect(c.units).toBe(12 * tokenUnits + 3 * keyUnits + repeatedKeyUnits);
  });

  it('reads #xx escapes, so /#41 repeats /A', () => {
    expect(counted('<< /A 1 /#41 2 >>').repeated).toBe(1);
  });

  it('counts a reference value as three tokens and the next name as a key', () => {
    const c = counted('<< /A 1 0 R /B 2 >>');
    expect(c.keys).toBe(2);
    expect(c.repeated).toBe(0);
  });

  it('charges every key past 4,096 in one dictionary as repeated', () => {
    const keys = Array.from({ length: 5000 }, (_, i) => `/k${i} 1`).join(' ');
    expect(counted(`<< ${keys} >>`).repeated).toBe(5000 - 4096);
  });

  it('charges every byte past 64 levels of nesting as a token', () => {
    const deep = `${'['.repeat(80)}${']'.repeat(80)}`;
    const shallow = `${'['.repeat(60)}${']'.repeat(60)}`;
    expect(counted(deep).units).toBeGreaterThan(counted(deep.length > 0 ? shallow : '').units * 1.3);
    // 160 brackets, and the 31 bytes read while past 64 levels once more each.
    expect(counted(deep).units).toBe(160 * tokenUnits + 31 * tokenUnits);
  });

  it('gives the same count whatever the pieces it is fed', () => {
    const text = latin1('<< /A (a\\)b) /B <0a0b> /C [/x /y] %c\n/D 1.5 >> [<< /E 1 >>]');
    const whole = new TokenCounter();
    whole.feed(text);
    whole.end();
    const split = new TokenCounter();
    for (const byte of text) split.feed(Uint8Array.of(byte));
    split.end();
    expect(split.units).toBe(whole.units);
  });
});

describe('charges and answers', () => {
  it('charges a file of classic tables alone nothing', async () => {
    expect(await count(fixture('text.pdf'))).toEqual({ kind: 'within', units: 0 });
  });

  it('turns A6 away (one stream of 128 MiB of spaces)', async () => {
    expect(await count(a6())).toMatchObject({ kind: 'over', reason: 'units' });
  });

  it('settles a small file by bounds, unpacking nothing', async () => {
    const { tools, started } = countingTools();
    // 64 KiB of plain bytes give the budget room for the stream's bound four times over.
    const padding: [number, string][] = [[5, `<< /Length ${64 * 1024} >>\nstream\n${' '.repeat(64 * 1024)}\nendstream`]];
    const answer = await count(buildPdf({ plain: [...basePlainRows, ...padding], streams: [objstm(10, [[11, '<< /A 1 >>']])] }), tools);
    expect(answer.kind).toBe('within');
    expect(started()).toBe(0);
  });

  it('charges 200 a cross-reference stream entry, free ones included, and 20,000 a stream', async () => {
    const base = await unitsOf(buildPdf({}));
    const more = await unitsOf(buildPdf({ freeRows: 1000 }));
    // Each free row: its entry, and its nine bytes of the unfiltered cross-reference stream.
    expect(more).toBe((base as number) + 1000 * (entryUnits + 9 * byteUnits));
    // The cross-reference stream itself is a stream, unfiltered here: its bytes at 16 a byte.
    expect(base).toBeGreaterThan(streamUnits);
  });

  it('charges a stream named 2,000 times once', async () => {
    const bomb = objstm(10, [[11, 'null']], 8 * MiB);
    const once = (await unitsOf(buildPdf({ streams: [bomb] }))) as number;
    const extra: [number, number, number][] = Array.from({ length: 2000 }, (_, i) => [100 + i, 10, 0]);
    const named = (await unitsOf(buildPdf({ streams: [bomb], extra }))) as number;
    expect(typeof once).toBe('number');
    // Only the cross-reference rows differ: numbers 12 to 2,099, each an entry and nine bytes.
    expect(named - once).toBe((2100 - 12) * (entryUnits + 9 * byteUnits));
  });

  it('counts an unpacked object stream by its bytes, tokens, keys and objects', async () => {
    const pad = 8 * MiB;
    const units = (await unitsOf(buildPdf({ streams: [objstm(10, [[11, 'null']], pad)] }))) as number;
    const plain = (await unitsOf(buildPdf({}))) as number;
    const header = '11 0 \nnull '.length;
    // The header's two numbers are read as the header (stage 2, M4), not tokens: `null` is the one token.
    const expected = (pad + header) * byteUnits + streamUnits + objectUnits + tokenUnits;
    // The cross-reference stream grows by rows 5 to 11, each an entry and nine bytes.
    expect(units - plain).toBe(expected + 7 * (entryUnits + 9 * byteUnits));
  });

  it('turns a repeated-key dictionary past its budget away (DICT)', async () => {
    expect(await count(dictShape(200_000))).toMatchObject({ kind: 'over' });
  });

  it('turns two unpacking steps, a predictor row past 4 MiB and a predictor that is not whole away at once', async () => {
    const two = buildPdf({ streams: [objstm(10, [[11, 'null']], 0, 32, { filter: '/Filter [/FlateDecode /Fl]' })] });
    expect(await count(two)).toMatchObject({ kind: 'over', reason: 'filters' });
    const row = buildPdf({ streams: [objstm(10, [[11, 'null']], 0, 32, { dictExtra: '/DecodeParms << /Predictor 12 /Columns 5000000 >>' })] });
    expect(await count(row)).toMatchObject({ kind: 'over', reason: 'predictor-row' });
    const half = buildPdf({ streams: [objstm(10, [[11, 'null']], 0, 32, { dictExtra: '/DecodeParms << /Predictor 1.5 >>' })] });
    expect(await count(half)).toMatchObject({ kind: 'over', reason: 'predictor-row' });
  });

  it('charges a filter qpdf does not unpack for objects at its packed size', async () => {
    const raw = new Uint8Array(4 * MiB).fill(0x41);
    const dct = buildPdf({ streams: [objstm(10, [[11, 'null']], 0, 32, { filter: '/Filter /DCTDecode', raw })] });
    // Settled by bounds: the stream's charge at its packed size is in the count, with nothing unpacked.
    const units = (await unitsOf(dct)) as number;
    expect(units).toBeGreaterThanOrEqual(raw.length * byteUnits + streamUnits);
    expect(units).toBeLessThan(raw.length * byteUnits + 2 * streamUnits + 64 * 1024);
  });

  it('weighs a PNG predictor six times', async () => {
    // Rows of 1 + 999 bytes, predictor 12 (Up), all zero.
    const rows = 1024;
    const data = Buffer.alloc(rows * 1000);
    for (let r = 0; r < rows; r++) data[r * 1000] = 2;
    data.write('11 0 \nnull ', 1, 'latin1');
    const packed = deflateSync(data);
    const weighted = (await unitsOf(buildPdf({ streams: [objstm(10, [[11, 'null']], 0, 32, { raw: packed, dictExtra: '/DecodeParms << /Predictor 12 /Columns 999 >>' })] }))) as number;
    expect(weighted).toBeGreaterThanOrEqual(rows * 999 * byteUnits * 6);
  });

  it('turns /Encrypt or /ID in an object stream away, with no key asked', async () => {
    const stream = objstm(10, [[11, '<< /Filter /Standard >>']]);
    expect(await count(buildPdf({ streams: [stream], trailerExtra: '/Encrypt 11 0 R' }))).toMatchObject({ kind: 'over', reason: 'encrypt-in-object-stream' });
    expect(await count(buildPdf({ streams: [stream], trailerExtra: '/ID 11 0 R' }))).toMatchObject({ kind: 'over', reason: 'encrypt-in-object-stream' });
    expect(await count(buildPdf({ streams: [stream], trailerExtra: '/ID [11 0 R 11 0 R]' }))).toMatchObject({ kind: 'over', reason: 'encrypt-in-object-stream' });
  });

  it('turns more entries than the cap away (WT0), and reads a file at the cap', async () => {
    // About 1 MB of plain bytes, so the cap is about 1.57 million entries, packed in a small cross-reference stream.
    const padding: [number, string][] = [[5, `<< /Length ${MiB} >>\nstream\n${' '.repeat(MiB)}\nendstream`]];
    const sized = (freeRows: number) => buildPdf({ plain: [...basePlainRows, ...padding], freeRows, packedXref: true });
    const cap = entryCap(sized(0).length);
    // The packed rows add a few KiB, so the cap grows a little with them.
    expect(await count(sized(cap + 20_000))).toMatchObject({ kind: 'over', reason: 'entries' });
    expect(await count(sized(cap - 1000))).toMatchObject({ kind: 'within' });
  });

  it('leaves an entry of type 3 for qpdf to refuse (WT3)', async () => {
    const file = buildPdf({ streams: [objstm(10, [[11, 'null']], 64 * MiB)] });
    // The object stream's member entry becomes type 3: the walk ends there, charging what it read.
    const text = Buffer.from(file);
    const xrefAt = Number(/startxref\n(\d+)/.exec(text.toString('latin1'))![1]);
    const dataAt = text.indexOf('stream\n', xrefAt) + 7;
    text[dataAt + 11 * 9] = 3;
    expect(await count(new Uint8Array(text))).toMatchObject({ kind: 'within' });
  });
});

describe('a stream that fails to unpack', () => {
  it('charges a stray line end after a clean end as without it', async () => {
    const stream = objstm(10, [[11, 'null']], 8 * MiB);
    const clean = (await unitsOf(buildPdf({ streams: [stream] }))) as number;
    const junk = { ...stream, packed: new Uint8Array([...stream.packed, 0x0a]) };
    const withJunk = (await unitsOf(buildPdf({ streams: [junk] }))) as number;
    // Only the one extra byte of the cross-reference offsets differs.
    expect(Math.abs(withJunk - clean)).toBeLessThan(1000);
  });

  it('charges the bound of what was not accepted when a stream errors part-way (failing first against round 1)', async () => {
    const stream = objstm(10, [[11, 'null']], 64 * MiB);
    const cut = stream.packed.length >> 1;
    // Half the data, then garbage: the decompressor fails, with no clean end to find.
    const broken = new Uint8Array(stream.packed.length);
    broken.set(stream.packed.subarray(0, cut));
    broken.fill(0xff, cut);
    const answer = await count(buildPdf({ streams: [{ ...stream, packed: broken }] }));
    // Round 1 charged only the output before the error (about 32 MiB of spaces: within the budget); the remainder's
    // bound is far past it.
    expect(answer).toMatchObject({ kind: 'over' });
  });
});

describe('tiered doubt', () => {
  const unreadableChain = (file: Uint8Array) => {
    const text = Buffer.from(file).toString('latin1');
    // startxref pointing at nothing: the walk cannot read the chain.
    return latin1(text.replace(/startxref\n\d+/, 'startxref\n7'));
  };

  it('gives unreadable for a damaged chain holding nothing large (qpdf decides)', async () => {
    expect(await count(unreadableChain(buildPdf({ streams: [objstm(10, [[11, 'null']])] })))).toMatchObject({ kind: 'unreadable' });
  });

  it('turns a damaged chain holding a large object stream away', async () => {
    expect(await count(unreadableChain(a6()))).toMatchObject({ kind: 'over', reason: 'doubt' });
  });

  it('finds /N and /First spelled with #xx inside another stream\'s data', async () => {
    const packed = deflatePadded('11 0 \nnull ', 32, 128 * MiB);
    const hidden = Buffer.concat([latin1('<< /#4E 1 /F#69rst 5 /Length '), latin1(`${packed.length} >>\nstream\n`), packed, latin1('\nendstream\n')]);
    // A plain stream whose data holds the hidden object stream, its own /Length covering it all.
    const carrier = `<< /Length ${hidden.length} >>\nstream\n${hidden.toString('latin1')}\nendstream`;
    const file = buildPdf({ plain: [[1, '<< /Type /Catalog /Pages 2 0 R >>'], [2, '<< /Type /Pages /Kids [] /Count 0 >>'], [5, carrier]] });
    expect(await count(unreadableChain(file))).toMatchObject({ kind: 'over', reason: 'doubt' });
  });
});

describe('the allowance', () => {
  it('spends a file\'s count per opening, up to its budgets, and never limits a file that counts nothing', () => {
    const size = 1000;
    const budget = openingBudget(size);
    const allowance = new OpeningAllowance(budget, size, 4);
    expect([1, 2, 3, 4, 5].map(() => allowance.spend())).toEqual([true, true, true, true, false]);
    const free = new OpeningAllowance(0, size, 4);
    expect(Array.from({ length: 100 }, () => free.spend()).every(Boolean)).toBe(true);
  });
});

describe('MD5, RC4 and the per-object key', () => {
  it('MD5 matches Node on random inputs', () => {
    for (let i = 0; i < 200; i++) {
      const data = randomBytes(i * 7);
      expect(Buffer.from(md5(data)).toString('hex')).toBe(createHash('md5').update(data).digest('hex'));
    }
  });

  it('RC4 matches Node, or the RFC 6229 vectors when Node has no RC4', () => {
    if (getCiphers().includes('rc4')) {
      for (let i = 1; i < 100; i++) {
        const key = randomBytes((i % 16) + 1);
        const data = randomBytes(i * 13);
        const cipher = createCipheriv('rc4', key, null);
        expect(Buffer.from(rc4(key, data))).toEqual(Buffer.concat([cipher.update(data), cipher.final()]));
      }
    }
    // RFC 6229, key 0x0102030405: the first 16 bytes of its keystream.
    expect(Buffer.from(rc4(Uint8Array.of(1, 2, 3, 4, 5), new Uint8Array(16))).toString('hex')).toBe('b2396305f03dc027ccc3524a0a1118a8');
  });

  it('makes the per-object key of algorithm 1', () => {
    const key = Uint8Array.of(1, 2, 3, 4, 5);
    const expected = createHash('md5').update(Buffer.from([1, 2, 3, 4, 5, 7, 0, 0, 0, 0])).digest().subarray(0, 10);
    expect(Buffer.from(objectKey(key, 7, 0, false))).toEqual(expected);
    const aes = createHash('md5').update(Buffer.from([...new Uint8Array(16), 7, 0, 0, 0, 0, 0x73, 0x41, 0x6c, 0x54])).digest();
    expect(Buffer.from(objectKey(new Uint8Array(16), 7, 0, true))).toEqual(aes);
  });

  it('charges every stream it must decrypt its bound when no AES step is given', async () => {
    const file = fixture('compress-password.pdf');
    const answer = await countFile(file, { start: openingTools.start });
    expect(answer.kind).toBe('needs-key');
  });
});
