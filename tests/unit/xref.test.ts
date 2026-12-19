// The chain walk's precedence (bound-object-streams, task 0.1): every fixture's newest-entry table as qpdf reads it
// (`--show-xref`), Repair PDF's damaged kinds and qpdf-packed copies read the same way, a `/Prev` loop and 65 sections
// left to tiered doubt, and DUPb's and DUPs' repeated entries resolved as qpdf resolves them.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chainTable } from '../../src/engines/opening';
import { damagedKinds } from './repair-helpers';
import { makeQpdf } from './stamp-helpers';

const dir = join(__dirname, '../fixtures');
const start = () => new DecompressionStream('deflate') as never;
const latin1 = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));

/** qpdf's own table, from `--show-xref` (with no password, then the fixtures' one), and whether qpdf warned. */
async function qpdfTable(file: Uint8Array): Promise<{ table: Map<number, [number, number]>; warned: boolean } | undefined> {
  for (const args of [[], ['--password=open-sesame']]) {
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', file);
    const { code, out } = qpdf.call([...args, '--show-xref', '/in.pdf']);
    if (code !== 0 && code !== 3) continue;
    const table = new Map<number, [number, number]>();
    for (const line of out.split('\n')) {
      const plain = /^(\d+)\/\d+: uncompressed; offset = (\d+)/.exec(line);
      if (plain) table.set(Number(plain[1]), [1, Number(plain[2])]);
      const packed = /^(\d+)\/\d+: compressed; stream = (\d+)/.exec(line);
      if (packed) table.set(Number(packed[1]), [2, Number(packed[2])]);
    }
    return { table, warned: code === 3 };
  }
  return undefined;
}

/** The walk's table against qpdf's: equal, or (a chain the walk leaves to tiered doubt) qpdf fails or warns too. */
async function sameAsQpdf(file: Uint8Array, name: string): Promise<void> {
  const ours = await chainTable(file, start);
  const theirs = await qpdfTable(file);
  if (ours === undefined) {
    expect(theirs === undefined || theirs.warned, name).toBe(true);
    return;
  }
  expect(theirs, name).toBeDefined();
  expect([...ours.entries()].sort((a, b) => a[0] - b[0]), name).toEqual([...theirs!.table.entries()].sort((a, b) => a[0] - b[0]));
}

describe('the chain walk reads what qpdf reads', () => {
  for (const name of readdirSync(dir).filter((each) => each.endsWith('.pdf')).sort()) {
    it(name, async () => {
      const file = new Uint8Array(readFileSync(join(dir, name)));
      const ours = await chainTable(file, start);
      const theirs = await qpdfTable(file);
      // A file our walk does not read (an entry that does not point at its object, a damaged chain) goes to tiered
      // doubt; qpdf reads such a file only with a warning, or not at all.
      if (ours === undefined) {
        expect(theirs === undefined || theirs.warned).toBe(true);
        return;
      }
      expect(theirs).toBeDefined();
      expect([...ours.entries()].sort((a, b) => a[0] - b[0])).toEqual([...theirs!.table.entries()].sort((a, b) => a[0] - b[0]));
    });
  }
});

/** A file of two classic sections; `newer` and `older` are each section's rows for objects 1 and 2. */
function twoSections(newerFirst: boolean): Uint8Array {
  const head = '%PDF-1.4\n';
  const one = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  const two = '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n';
  const oneAgain = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Again true >>\nendobj\n';
  const at1 = head.length;
  const at2 = at1 + one.length;
  const at1b = at2 + two.length;
  const row = (offset: number) => `${String(offset).padStart(10, '0')} 00000 n \n`;
  const olderAt = at1b + oneAgain.length;
  const older = `xref\n0 3\n0000000000 65535 f \n${row(at1)}${row(at2)}trailer\n<< /Size 3 /Root 1 0 R >>\n`;
  const newerAt = olderAt + older.length;
  // DUPb: the newer section lists object 1 twice in one section; qpdf takes the first of them.
  const dup = newerFirst ? `${row(at1b)}` : `${row(at1)}`;
  const newer = `xref\n1 1\n${dup}1 1\n${newerFirst ? row(at1) : row(at1b)}trailer\n<< /Size 3 /Root 1 0 R /Prev ${olderAt} >>\n`;
  return latin1(`${head}${one}${two}${oneAgain}${older}${newer}startxref\n${newerAt}\n%%EOF\n`);
}

describe('damaged and packed files', () => {
  it("reads each of Repair PDF's damaged kinds where qpdf reads it, or leaves it to tiered doubt", async () => {
    // Doubt is always safe (the count then scans every byte), so a damaged kind may go there even where qpdf reads it
    // quietly (junk before %PDF: qpdf moves every offset by the junk's length); a table the walk does read must be qpdf's.
    let read = 0;
    for (const kind of await damagedKinds()) {
      const ours = await chainTable(kind.bytes, start);
      if (ours === undefined) continue;
      read++;
      const theirs = await qpdfTable(kind.bytes);
      // A file qpdf cannot read at all (a trailer with no /Root) opens nothing, whatever the walk read.
      if (theirs === undefined) continue;
      expect([...ours.entries()].sort((a, b) => a[0] - b[0]), kind.name).toEqual([...theirs.table.entries()].sort((a, b) => a[0] - b[0]));
    }
    expect(read).toBeGreaterThan(0);
  }, 120_000);

  it('reads qpdf\'s packed copy of every fixture qpdf can write', async () => {
    for (const name of readdirSync(dir).filter((each) => each.endsWith('.pdf')).sort()) {
      const qpdf = await makeQpdf();
      qpdf.write('/in.pdf', new Uint8Array(readFileSync(join(dir, name))));
      const { code } = qpdf.call(['--password=open-sesame', '--object-streams=generate', '/in.pdf', '/out.pdf']);
      if (code !== 0 && code !== 3) continue;
      await sameAsQpdf(qpdf.read('/out.pdf'), `${name}, packed`);
    }
  }, 120_000);
});

/** A chain of `sections` classic tables, each pointing at the one before; with `loop`, the oldest points back at the newest. */
function chained(sections: number, loop: boolean): Uint8Array {
  let text = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n';
  const rows = `xref\n0 3\n0000000000 65535 f \n0000000009 00000 n \n${String(text.indexOf('2 0 obj')).padStart(10, '0')} 00000 n \n`;
  const starts: number[] = [];
  for (let k = 0; k < sections; k++) {
    starts.push(text.length);
    const prev = k > 0 ? starts[k - 1] : loop ? -1 : undefined;
    text += `${rows}trailer\n<< /Size 3 /Root 1 0 R${prev === undefined ? '' : ` /Prev ${prev === -1 ? 'LOOP' : prev}`} >>\n`;
  }
  const newest = starts[starts.length - 1]!;
  text = text.replace('LOOP', String(newest).padStart(4, ' '));
  return latin1(`${text}startxref\n${newest}\n%%EOF\n`);
}

describe('chains the walk does not read', () => {
  it('leaves a /Prev loop and 65 sections to tiered doubt, and reads 64 as qpdf does', async () => {
    expect(await chainTable(chained(3, true), start)).toBeUndefined();
    await sameAsQpdf(chained(3, true), 'loop');
    // qpdf reads 65 sections quietly (the plan expected it to fail): the walk's limit sends such a file to tiered doubt,
    // which scans every byte, so it is counted all the same.
    expect(await chainTable(chained(65, false), start)).toBeUndefined();
    expect((await qpdfTable(chained(65, false)))?.warned).toBe(false);
    await sameAsQpdf(chained(64, false), '64 sections');
  });
});

describe('precedence', () => {
  it('DUPb: within one section the first entry wins, as in qpdf', async () => {
    for (const first of [true, false]) {
      const file = twoSections(first);
      const ours = await chainTable(file, start);
      const theirs = await qpdfTable(file);
      expect(ours?.get(1)).toEqual(theirs?.table.get(1));
    }
  });

  it('DUPs: the newest section wins over an older one, as in qpdf', async () => {
    const file = twoSections(true);
    const ours = await chainTable(file, start);
    expect(ours?.get(2)).toEqual((await qpdfTable(file))?.table.get(2));
    expect(ours?.get(1)?.[1]).not.toBe(9);
  });
});

describe('a key given twice (stage 2, security M1)', () => {
  // Two older tables each give object 2 its own place; the newest trailer names both with `/Prev`, the one qpdf keeps
  // (the last) second.
  function doubledPrev(): Uint8Array {
    let text = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
    const a = text.length;
    text += '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n';
    const b = text.length;
    text += '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 /B 1 >>\nendobj\n';
    const row = (offset: number) => `${String(offset).padStart(10, '0')} 00000 n \n`;
    const t0 = text.length;
    text += `xref\n0 3\n0000000000 65535 f \n${row(9)}${row(a)}trailer\n<< /Size 3 /Root 1 0 R >>\n`;
    const t1 = text.length;
    text += `xref\n0 3\n0000000000 65535 f \n${row(9)}${row(b)}trailer\n<< /Size 3 /Root 1 0 R >>\n`;
    const t2 = text.length;
    text += `xref\n0 2\n0000000000 65535 f \n${row(9)}trailer\n<< /Size 3 /Root 1 0 R /Prev ${t0} /Prev ${t1} >>\n`;
    return latin1(`${text}startxref\n${t2}\n%%EOF\n`);
  }

  it('the walk follows the last /Prev, as qpdf does', async () => {
    const file = doubledPrev();
    await sameAsQpdf(file, 'doubled /Prev');
    expect((await chainTable(file, start))?.get(2)?.[1]).toBe(Buffer.from(file).toString('latin1').indexOf('2 0 obj\n<< /Type /Pages /Kids [] /Count 0 /B 1'));
  });
});
