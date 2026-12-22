// bound-qpdf-packing, task 3.1 (design decision 6): the compress charge, on an ordinary file and on the worst case of
// escaped string text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { freshQpdf } from '../../src/engines/plain';
import { readDictionaries } from '../../src/engines/qpdf-dicts';
import { compressPackCharge, recompressProblem } from '../../src/engines/shrink';
import { run as compress } from '../../src/engines/tools/compress-pdf';
import { mib, noOptions, packingTools, stringInObjectStream, twoLetters } from './packing-helpers';
import { allTools } from './engine-loads-helpers';

describe('the compress charge', { timeout: 300_000 }, () => {
  it('a compress write on an ordinary file holds a grant: compress-text.pdf', async () => {
    const file = new Uint8Array(readFileSync(join(__dirname, '../fixtures/compress-text.pdf')));
    const watched = packingTools();
    await compress([file], noOptions, () => {}, watched.tools);
    expect(watched.writes()).toBe(1);
    expect(watched.grantedWrites()).toBe(1);
  });

  it('counts twice the listing, the bound on object text, on the worst case of `(` and `)`', async () => {
    // A 4 MiB string of random `(` and `)`: qpdf's JSON writes each as one byte, the object text escapes each.
    // Written escaped in the source, so the string's value is 4 MiB of `(` and `)` at random.
    const letters = twoLetters(4 * mib);
    const next = Buffer.alloc(2 * letters.length);
    for (let at = 0; at < letters.length; at++) {
      next[2 * at] = 92;
      next[2 * at + 1] = letters[at] === 97 ? 40 : 41;
    }
    const file = await stringInObjectStream(next);
    const qpdf = await freshQpdf(allTools, file);
    const dicts = readDictionaries(qpdf, []);
    expect(dicts?.bytes).toBeDefined();
    const plain = await freshQpdf(allTools, file);
    plain.call(['/in.pdf', '--object-streams=disable', '--compress-streams=n', '/plain.pdf']);
    const objectText = plain.size('/plain.pdf');
    expect(objectText).toBeGreaterThan(dicts!.bytes!);
    expect(objectText).toBeLessThanOrEqual(2 * dicts!.bytes!);
    const count = await recompressProblem(qpdf, [], dicts, new Set(), file.length, allTools);
    expect(compressPackCharge(count, dicts, new Map())).toBeGreaterThanOrEqual(objectText);
  });
});
