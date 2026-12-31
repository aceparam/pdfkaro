// bound-object-streams, task 3.4 (design decision 9), readings that stay ready or ask for a password: B1 and P1 read as
// before (UDICT4 is turned away, recorded), and an encrypted copy over its count asks for its password, each within
// 1.5 × `main`'s path timed in the same run + the count's reference (the count alone, and the key call), under 10 s,
// each the shortest of three rounds (fifteen for the encrypted copy) run back to back.

import { describe, expect, it } from 'vitest';
import { makeQpdf } from './stamp-helpers';
import { b1, basePlain, buildPdf, MiB, objstm, p1, udictShape } from './opening-helpers';
import { best, countAlone, mainPath, reading, record, share } from './opening-timed-helpers';

/** An AES-256 copy of a shape over its count (a million numbers in an object stream the catalog names). */
async function lockedOver(): Promise<Uint8Array> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', buildPdf({ plain: [[1, '<< /Type /Catalog /Pages 2 0 R /X 11 0 R >>'], ...basePlain.slice(1)], streams: [objstm(10, [[11, `[${'0 '.repeat(MiB)}]`], [12, '<< /A 1 >>']])] }));
  expect(qpdf.call(['--object-streams=preserve', '--encrypt', '--user-password=u', '--owner-password=o', '--bits=256', '--', '/in.pdf', '/out.pdf']).code).toBe(0);
  return qpdf.read('/out.pdf');
}

/** The key call on a warm instance, with no password (it fails), best of two. */
async function keyCall(file: Uint8Array): Promise<number> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  return (await best(async () => qpdf.call(['--json=2', '--json-key=encrypt', '--show-encryption-key', '/in.pdf']))).ms;
}

const shapes: [string, () => Uint8Array | Promise<Uint8Array>, string][] = [
  ['B1', () => b1(100_000), 'ready'],
  ['P1', () => p1(1_000_000), 'ready'],
  // Recorded, not a stop (design decision 9): past 4,096 keys every key counts as repeated, so one dictionary of
  // 470,000 unique keys is turned away (Build decision 13).
  ['UDICT4', () => udictShape(470_000), 'unsupported'],
  ['encrypted, no password', lockedOver, 'needs-password'],
];

describe('readings that stay ready or ask for a password', { timeout: 600_000 }, () => {
  it.each(shapes)('%s: as before, within the same-run bound', async (name, make, kind) => {
    const file = await make();
    // `main`'s path, the count's reference (the count alone, and for an encrypted file the key call qpdf answers) and
    // the reading, timed back to back in rounds, the shortest of each kept. Three rounds, and fifteen for the encrypted
    // copy: it reads in about 20 ms, where one slow run is the whole margin (CI, 31 Dec 2026: 31.9 ms against 29.1).
    // The bound is the same, and a reading that is really slower is slower in every round.
    const rounds = kind === 'needs-password' ? 15 : 3;
    let before = { ms: Number.POSITIVE_INFINITY, kind: '' };
    let reference = Number.POSITIVE_INFINITY;
    let ms = Number.POSITIVE_INFINITY;
    let result: Awaited<ReturnType<typeof reading>>['result'] | undefined;
    for (let round = 0; round < rounds; round++) {
      const main = await mainPath(file);
      if (main.ms < before.ms) before = main;
      reference = Math.min(reference, (await countAlone(file)) + (kind === 'needs-password' ? await keyCall(file) : 0));
      const read = await reading(file);
      ms = Math.min(ms, read.ms);
      result = read.result;
    }
    const counted = await share(file);
    record(`ready ${name}`, { bytes: file.length, read: ms, main: before.ms, count: reference, share: (counted.share * 1000) / 10 });
    expect(before.kind).toBe(kind === 'unsupported' ? 'ready' : kind);
    expect(result!.outcome.kind).toBe(kind);
    expect(ms).toBeLessThan(1.5 * before.ms + reference);
    expect(ms).toBeLessThan(10_000);
  });
});
