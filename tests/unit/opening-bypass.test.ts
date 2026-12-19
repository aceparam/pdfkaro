// The opening count's stage 2 fixes (bound-object-streams, Build decisions 28 to 32): each way the reviewers found
// to make the count read less than qpdf does, shown failing first against the code before them, with qpdf's own
// reading pinned where the fix follows it. Shapes are built in memory (opening-helpers.ts).

import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { countOpening } from '../../src/engines/inspect';
import { maxObjectNumber, ObjectStreamCounter, readingOpenings, unpackCounted } from '../../src/engines/opening';
import { allTools } from './engine-loads-helpers';
import { appendSections, basePlain, buildPdf, count, doubledLength, indirectLength, MiB, objstm, openingTools, padding, rawPdf, unitsOf } from './opening-helpers';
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

describe('an object stream whose /Type, /N or /First is given by reference (stage 2 round 2, code review)', () => {
  // qpdf resolves each of them and still parses every object from its own offset, so a lead that opens a comment or a
  // string cannot hide the objects after it from qpdf. The count resolves none of them: such a stream is charged its
  // bound in doubt (Build decision 45). On round 1's code each was counted as one run, 25.6 M units of 140 M, and read
  // as ready in 4.6 to 5.6 s.
  function hidden(keys: number, lead: string, extra: string): Uint8Array {
    const header = `11 0 12 ${lead.length} `;
    const first = header.length + 1;
    const packed = deflateSync(latin1(`${header}\n${lead}<<${'/a 0'.repeat(keys)}>>`), { level: 9 });
    const plain: [number, string][] = [[1, '<< /Type /Catalog /Pages 2 0 R /X 12 0 R >>'], ...basePlain.slice(1), [7, '2'], [8, String(first)], [9, '/ObjStm']];
    return buildPdf({ plain, streams: [{ num: 10, packed, n: 2, first, dictExtra: extra, members: [[11, 0], [12, 1]] }] });
  }
  const shapes: [string, string][] = [
    ['an indirect /N', '/N 7 0 R'],
    ['an indirect /First', '/First 8 0 R'],
    ['an indirect /Type', '/Type 9 0 R'],
  ];
  for (const [name, extra] of shapes)
    for (const lead of ['% ', '( '])
      it(`${name} after ${JSON.stringify(lead)}: over`, async () => {
        expect(await count(hidden(400_000, lead, extra))).toMatchObject({ kind: 'over' });
      }, 60_000);

  it('qpdf resolves an indirect /N and /First and reads object 12 from its own offset', async () => {
    const file = hidden(3, '% ', '/N 7 0 R /First 8 0 R');
    const { code, out } = await qpdfSays(file, ['--show-object=12']);
    expect(code).not.toBe(2);
    expect(out).toContain('/a 0');
  });

  it('the same stream with direct values and a clean first object is counted object by object, within', async () => {
    expect((await count(hidden(3, 'null ', ''))).kind).toBe('within');
  });
});

describe('older sections that place the same numbers elsewhere (stage 2 round 2, architect)', () => {
  // Two cross-reference streams list the same 8,000,000 numbers as in use, the older one at another offset. The walk
  // kept every second place in a Map, filled before any header was checked: 8.9 s and about 1 GB on round 1's code,
  // against 1.9 s and 148 MB when both give the same offset. The extra places are now capped (Build decision 46).
  const count8m = 8_000_000;
  function twoSections(older: number, newer: number): Uint8Array {
    const rowsAt = (offset: number) => {
      const rows = Buffer.alloc(count8m * 9);
      for (let i = 0; i < count8m; i++) {
        rows[i * 9] = 1;
        rows.writeUInt32BE(offset, i * 9 + 1);
      }
      return rows;
    };
    const base = buildPdf({ plain: [...basePlain, padding(34 * MiB)] });
    const once = appendSections(base, 1, { first: 100, count: count8m, rows: rowsAt(older) });
    return appendSections(once, 1, { first: 100, count: count8m, rows: rowsAt(newer) });
  }
  const timed = async (file: Uint8Array) => {
    const started = performance.now();
    const answer = await count(file);
    return { ms: performance.now() - started, kind: answer.kind };
  };

  it('takes no longer than the same shape with one place for each number', async () => {
    const same = twoSections(200, 200);
    const apart = twoSections(100, 200);
    let reference = Infinity;
    let shape = Infinity;
    for (let round = 0; round < 2; round++) {
      reference = Math.min(reference, (await timed(same)).ms);
      const result = await timed(apart);
      shape = Math.min(shape, result.ms);
      expect(['over', 'unreadable']).toContain(result.kind);
    }
    expect(shape).toBeLessThan(1.5 * reference + 500);
    expect(shape).toBeLessThan(10_000);
  }, 180_000);
});

describe('one number placed many times by older sections (stage 2 round 3, code review)', () => {
  // An object stream numbered 10, then classic sections each listing number 10 at its true offset and then `repeats`
  // more times at distinct other offsets. Repeats were dropped with `includes`, quadratic in the places of one number:
  // 64,000 places 1.1 s, 256,000 18.9 s on round 2's code. The places come back sorted, so repeats are dropped by
  // comparing neighbours (Build decision 47).
  function shape(tables: number, repeats: number): Uint8Array {
    const base = Buffer.from(buildPdf({ streams: [objstm(10, [[11, 'null']])] }));
    const text = base.toString('latin1');
    let prev = Number(/startxref\n(\d+)/.exec(text)![1]);
    const objAt = text.indexOf('10 0 obj');
    const parts: Buffer[] = [base];
    let at = base.length;
    const row = (n: number) => `${String(n).padStart(10, '0')} 00000 n\r\n`;
    let place = 1;
    for (let t = 0; t < tables; t++) {
      const lines: string[] = ['xref\n', `10 1\n${row(objAt)}`];
      for (let r = 0; r < repeats; r++) lines.push(`10 1\n${row(place++)}`);
      lines.push(`trailer\n<< /Size 13 /Root 1 0 R /Prev ${prev} >>\n`);
      const section = latin1(lines.join(''));
      parts.push(section);
      prev = at;
      at += section.length;
    }
    parts.push(latin1(`startxref\n${prev}\n%%EOF\n`));
    return new Uint8Array(Buffer.concat(parts));
  }
  const timed = async (file: Uint8Array) => {
    const started = performance.now();
    await count(file);
    return performance.now() - started;
  };

  it('takes time linear in the places given', async () => {
    const small = shape(1, 32_000);
    const large = shape(4, 32_000);
    let smallMs = Infinity;
    let largeMs = Infinity;
    for (let round = 0; round < 2; round++) {
      smallMs = Math.min(smallMs, await timed(small));
      largeMs = Math.min(largeMs, await timed(large));
    }
    // Four times the places: linear work is about 4 times; the quadratic scan was about 14 times.
    expect(largeMs).toBeLessThan(6 * smallMs + 300);
    expect(largeMs).toBeLessThan(10_000);
  }, 180_000);
});
