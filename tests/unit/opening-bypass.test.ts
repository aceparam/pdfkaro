// The opening count's stage 2 fixes (bound-object-streams, Build decisions 28 to 32): each way the reviewers found
// to make the count read less than qpdf does, shown failing first against the code before them, with qpdf's own
// reading pinned where the fix follows it. Shapes are built in memory (opening-helpers.ts).

import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { countOpening } from '../../src/engines/inspect';
import { maxObjectNumber, ObjectStreamCounter, readingOpenings, unpackCounted } from '../../src/engines/opening';
import { allTools } from './engine-loads-helpers';
import { basePlain, buildPdf, count, doubledLength, indirectLength, MiB, objstm, openingTools, padding, rawPdf, unitsOf } from './opening-helpers';
import { damagedCopy } from './repair-helpers';
import { makeQpdf } from './stamp-helpers';

const latin1 = (text: string) => Buffer.from(text, 'latin1');

/** qpdf run once on `file` with `args` and /in.pdf: its standard output. */
async function qpdfSays(file: Uint8Array, args: string[]): Promise<{ code: number; out: string }> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  const { code, out } = qpdf.call([...args, '/in.pdf']);
  return { code, out };
}

/** The pure count's answer, and the reading's count with its one key call, on `file`. */
async function inspected(file: Uint8Array, password?: string) {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  const counted = await countOpening(qpdf, file, password === undefined ? [] : [`--password=${password}`], allTools, { budgets: readingOpenings });
  return counted.kind === 'over' ? 'over' : counted.kind;
}

describe('a key given twice keeps its last value, as qpdf does (M1)', () => {
  it('qpdf keeps the last /Length and the last /Filter of a stream dictionary', async () => {
    const data = 'ABCDEFGHIJ';
    const hex = Buffer.from('hello there').toString('hex') + '>';
    const deflated = deflateSync(latin1('hello there'));
    const file = rawPdf([
      [1, latin1('<< /Type /Catalog /Pages 2 0 R >>')],
      [2, latin1('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')],
      [3, latin1('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>')],
      // A short length first, then the real one: qpdf keeps all ten bytes.
      [5, latin1(`<< /Length 3 /Length ${data.length} >>\nstream\n${data}\nendstream`)],
      // Flate first, then ASCIIHex: qpdf decodes the hex.
      [6, latin1(`<< /Filter /FlateDecode /Filter /ASCIIHexDecode /Length ${hex.length} >>\nstream\n${hex}\nendstream`)],
      // ASCIIHex first, then Flate: qpdf inflates.
      [7, Buffer.concat([latin1(`<< /Filter /ASCIIHexDecode /Filter /FlateDecode /Length ${deflated.length} >>\nstream\n`), deflated, latin1('\nendstream')])],
    ]);
    expect((await qpdfSays(file, ['--show-object=5', '--raw-stream-data'])).out.replace(/\n$/, '')).toBe(data);
    expect((await qpdfSays(file, ['--show-object=6', '--filtered-stream-data'])).out.replace(/\n$/, '')).toBe('hello there');
    expect((await qpdfSays(file, ['--show-object=7', '--filtered-stream-data'])).out.replace(/\n$/, '')).toBe('hello there');
  });

  it('D1: an object stream whose short /Length comes first is counted at its real length', async () => {
    // Positive control: the same stream with its one real length is over.
    expect(await count(doubledLength(1_000_000, 'real-only'))).toMatchObject({ kind: 'over' });
    expect(await count(doubledLength(1_000_000))).toMatchObject({ kind: 'over' });
    // qpdf reads the long one: its page count needs the whole stream.
    expect((await qpdfSays(doubledLength(1_000), ['--show-npages'])).out.trim()).toBe('1');
  }, 60_000);
});

describe('an indirect /Length is resolved as qpdf resolves it (M2)', () => {
  it('H1d: counted at the length its object holds, not cut at an endstream inside the data', async () => {
    // 600 KB of padding: the few bytes before the `endstream` inside the data, charged in doubt, fit its budget.
    expect(await count(indirectLength(1_000_000, 600_000))).toMatchObject({ kind: 'over' });
    expect((await qpdfSays(indirectLength(1_000), ['--show-npages'])).out.trim()).toBe('1');
    // An ordinary indirect length: counted, and within.
    expect(await count(indirectLength(10))).toMatchObject({ kind: 'within' });
  }, 60_000);

  it('in the scan of a chain it cannot read, a length that is not direct runs to the file\'s end', async () => {
    expect(await unitsOf(damagedCopy(indirectLength(1_000_000, 600_000)))).toBe('over');
  }, 60_000);
});

describe('/Encrypt that is not a dictionary is no encryption (M3)', () => {
  const big = (trailerExtra: string) => buildPdf({ streams: Array.from({ length: 12 }, (_, i) => objstm(10 + 2 * i, [[11 + 2 * i, 'null']], 128 * MiB, 0)), trailerExtra });

  it.each(['/Encrypt null', '/Encrypt 99 0 R', '/Encrypt [1 2]'])('%s: the object streams are counted as plain data', async (extra) => {
    const file = big(extra);
    // Positive control: with no /Encrypt the file is over.
    expect(await count(big(''))).toMatchObject({ kind: 'over' });
    expect(await count(file)).toMatchObject({ kind: 'over' });
    expect(await inspected(file)).toBe('over');
  }, 120_000);

  it('a stray Encrypt name under tiered doubt: qpdf says the file is not encrypted, so its streams are counted as plain data', async () => {
    // 250 bytes before %PDF: qpdf reads the file all the same (it allows for them), the walk does not.
    const junk = (named: string) => new Uint8Array(Buffer.concat([Buffer.alloc(250, 120), latin1('\n'), Buffer.from(buildPdf({ plain: [...basePlain, [6, `<< /X /${named} >>`]], streams: [objstm(10, [[11, 'null']], 256 * MiB, 0)] }))]));
    // Positive control: with no such name, over.
    expect(await count(junk('Other'))).toMatchObject({ kind: 'over' });
    const file = junk('Encrypt');
    const pure = await count(file);
    expect(pure.kind).toBe('needs-key');
    expect(await inspected(file)).toBe('over');
  }, 120_000);

  it('streams that need no key are counted before the key is asked for, and stay counted when no key comes', async () => {
    // A direct /Encrypt dictionary qpdf cannot open without a password; a large keyed object stream; and an object
    // stream whose wrong /Length puts it in doubt (charged its bound, which needs no key).
    const keyed = objstm(10, [[11, 'null']], 8 * MiB, 0);
    const doubtful = objstm(12, [[13, 'null']]);
    const file = buildPdf({ streams: [keyed, doubtful], trailerExtra: '/Encrypt << /Filter /Standard /V 2 /R 3 /Length 128 /O <00> /U <00> /P -4 >> /ID [<00> <00>]' });
    const broken = new Uint8Array(Buffer.from(Buffer.from(file).toString('latin1').replace(`/Length ${doubtful.packed.length} >>`, `/Length ${doubtful.packed.length + 3} >>`), 'latin1'));
    const answer = await count(broken);
    expect(answer).toMatchObject({ kind: 'over' });
  }, 60_000);
});

describe('each object of an object stream is counted from its own offset (M4)', () => {
  // Object 11 at offset 0 is a lead that would hide object 12, a dense dictionary at the lead's end, from a tokenizer
  // reading the stream as one run.
  const hidden = (lead: string, keys = 400_000) => {
    const header = `11 0 12 ${lead.length} `;
    const packed = deflateSync(latin1(`${header}\n${lead}<<${'/a 0'.repeat(keys)}>>`), { level: 9 });
    return buildPdf({
      plain: [[1, '<< /Type /Catalog /Pages 2 0 R /X 12 0 R >>'], ...basePlain.slice(1)],
      streams: [{ num: 10, packed, n: 2, first: header.length + 1, members: [[11, 0], [12, 1]] }],
    });
  };

  it.each([['a comment', '% '], ['a literal string', '( '], ['a hex string', '<0 ']])('%s as the first object does not hide the second', async (_, lead) => {
    // Positive control: a lead that hides nothing.
    expect(await count(hidden('null '))).toMatchObject({ kind: 'over' });
    expect(await count(hidden(lead))).toMatchObject({ kind: 'over' });
  }, 60_000);

  it('qpdf parses object 12 from its own offset', async () => {
    const out = (await qpdfSays(hidden('% ', 3), ['--show-object=12'])).out.trim();
    expect(out).toBe('<< /a 0 >>');
  });

  const reader = (n: number, first: number, text: string) => {
    const each = new ObjectStreamCounter(n, first);
    each.feed(latin1(text));
    return each.end() ? each.counter : 'doubt';
  };

  it('reads ordinary headers, and counts each object', () => {
    const counted = reader(2, 8, '1 0 2 8\n<</A 1>><</B [1 2]>>');
    expect(counted).not.toBe('doubt');
    expect(counted !== 'doubt' && counted.keys).toBe(2);
    // One byte at a time, the same.
    const one = new ObjectStreamCounter(2, 8);
    for (const byte of latin1('1 0 2 8\n<</A 1>><</B [1 2]>>')) one.feed(new Uint8Array([byte]));
    expect(one.end()).toBe(true);
    expect(one.counter.units).toBe(counted !== 'doubt' ? counted.units : -1);
  });

  it.each([
    ['offsets not increasing', 2, 8, '1 4 2 4\n    1 2'],
    ['the same offset twice', 2, 8, '1 0 2 0\n<</A 1>>'],
    ['an offset past the data', 2, 9, '1 0 2 99\n1 2'],
    ['too few pairs', 2, 6, '1 0 2\n1 2'],
    ['a comment in the header', 1, 7, '1 %\n0 \n1'],
    ['a number running past First', 1, 3, '1 012 3'],
    ['an object left open', 2, 8, '1 0 2 3\n[1 2 3]'],
    ['a string running into the next object', 2, 8, '1 0 2 2\n(ab)c'],
    ['an object with no token before the next', 2, 8, '1 0 2 2\n  1'],
    ['a number running into the next object', 2, 8, '1 0 2 1\n12'],
  ] as const)('%s is doubt', (_, n, first, text) => {
    expect(reader(n, first, text)).toBe('doubt');
  });
});

describe('the cross-reference walk holds every entry (M5)', () => {
  it('an object number past 8,388,607 is over', async () => {
    expect(await count(freeThenObjects(1, maxObjectNumber, 0))).toMatchObject({ kind: 'over', reason: 'entries' });
    // Positive control: the highest number allowed is within.
    expect(await count(freeThenObjects(1, maxObjectNumber - 1, 0))).toMatchObject({ kind: 'within' });
  }, 60_000);

  it('a throw from the count\'s own code is never taken for a decompressor failure', async () => {
    const packed = deflateSync(Buffer.alloc(1 << 20));
    let calls = 0;
    const failure = await unpackCounted(openingTools.start, packed, () => {
      if (++calls === 3) throw new RangeError('Map maximum size exceeded');
      return true;
    }).then(
      (done) => done,
      (error: Error) => error,
    );
    expect(failure).toBeInstanceOf(RangeError);
  });

  it('17 million free entries, then an object stream: not read as within', async () => {
    // A packed cross-reference stream whose first subsection gives 16,800,000 free entries and whose second gives the
    // file's objects; padded past 33 MB so the entry cap allows them all.
    const file = freeThenObjects(16_800_000, 100, 512 * MiB);
    expect(file.length).toBeGreaterThan(2 * (16_800_000 - 1_048_576));
    expect(await count(file)).toMatchObject({ kind: 'over' });
  }, 300_000);
});

/**
 * A file with `free` free entries numbered from `from`, listed before its real objects (one object stream of `pad`
 * zeros), padded to twice `free` bytes so the entry cap allows them all.
 */
function freeThenObjects(free: number, from: number, pad: number): Uint8Array {
  const [, padText] = padding(2 * free);
  const plain = [...basePlain, [5, padText] as [number, string]];
  const stream = objstm(10, [[11, 'null']], pad, 0);
  const parts: Buffer[] = [latin1('%PDF-1.7\n')];
  let at = parts[0]!.length;
  const rows: Buffer[] = [];
  const index: number[] = [];
  const entry = (kind: number, a: number, b: number) => {
    const row = Buffer.alloc(9);
    row[0] = kind;
    row.writeUInt32BE(a, 1);
    row.writeUInt32BE(b, 5);
    return row;
  };
  const places = new Map<number, number>();
  for (const [num, text] of plain) {
    places.set(num, at);
    const object = latin1(`${num} 0 obj\n${text}\nendobj\n`);
    parts.push(object);
    at += object.length;
  }
  places.set(10, at);
  const head = latin1(`10 0 obj\n<< /Type /ObjStm /N 1 /First ${stream.first} /Filter /FlateDecode /Length ${stream.packed.length} >>\nstream\n`);
  parts.push(head, Buffer.from(stream.packed), latin1('\nendstream\nendobj\n'));
  at += head.length + stream.packed.length + '\nendstream\nendobj\n'.length;
  const xrefNum = 12;
  index.push(from, free);
  rows.push(Buffer.alloc(9 * free));
  index.push(0, 13);
  for (let n = 0; n < 13; n++) {
    if (n === 11) rows.push(entry(2, 10, 0));
    else if (n === xrefNum) rows.push(entry(1, at, 0));
    else if (places.has(n)) rows.push(entry(1, places.get(n)!, 0));
    else rows.push(entry(0, 0, n === 0 ? 65535 : 0));
  }
  const data = deflateSync(Buffer.concat(rows));
  parts.push(latin1(`${xrefNum} 0 obj\n<< /Type /XRef /W [1 4 4] /Index [${index.join(' ')}] /Size ${from + free} /Root 1 0 R /Filter /FlateDecode /Length ${data.length} >>\nstream\n`), data, latin1(`\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`));
  return new Uint8Array(Buffer.concat(parts));
}
