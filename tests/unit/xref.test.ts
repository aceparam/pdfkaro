// The chain walk's precedence (bound-object-streams, task 0.1): every fixture's newest-entry table as qpdf reads it
// (`--show-xref`), and DUPb's and DUPs' repeated entries resolved as qpdf resolves them.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chainTable } from '../../src/engines/opening';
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
