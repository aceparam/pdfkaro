// bound-png-embedding, task 3.4 (design decision 10, Build decision 15): Sign PDF with a 6,000² RGBA signature PNG of
// identical two-valued rows, within `pdfLibWork`'s 512 MiB, decoded and packed at level 1 past pdf-lib's 16 MiB.
// Judged against a reference job with every sample zero, in the same test, under the ceiling of 30 s plus 0.11 s for each
// MB of PNG data past 8 MiB. Failing first: `main` packed it with pdf-lib at level 6, about 26 s.
// The PDF carries a 16 MB attachment of random bytes, so the signature's packed data (about 28 MB at level 1, 23 MB at
// pdf-lib's level 6) and the whole new file fit their size limits (Build decision 16).
import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfLibWorkOf } from '../../src/engines/picture-work';
import { pngHeader } from '../../src/engines/picture';
import { run } from '../../src/engines/tools/sign-pdf';
import { allTools } from './engine-loads-helpers';
import { random, shapePng } from './png-shapes';
import { judgedPng, tally } from './png-timed-helpers';

async function paddedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const next = random(3);
  await doc.attach(Uint8Array.from({ length: 16_000_000 }, () => (next() * 256) | 0), 'padding.bin', { mimeType: 'application/octet-stream' });
  return doc.save({ useObjectStreams: false });
}

describe('Sign PDF with an RGBA signature of two-valued rows', { timeout: 900_000 }, () => {
  it('signs within the same-run bound', async () => {
    const pdf = await paddedPdf();
    const crafted = shapePng('two-valued RGBA', 6000);
    const reference = shapePng('two-valued RGBA', 6000, 6000, true);
    expect(pdfLibWorkOf(crafted, pngHeader(crafted))).toBeLessThanOrEqual(512 * 1024 * 1024);
    const { units, charged } = tally([crafted]);
    const job = (picture: Uint8Array) => async () => {
      const [output] = await run([pdf.slice()], { source: 'picture', picture: picture.slice(), page: 'last', position: 'bottom-right', passwords: [] } as never, () => {}, allTools);
      expect(output!.length).toBeGreaterThan(0);
    };
    await judgedPng('Sign PDF, RGBA two-valued signature', job(crafted), job(reference), units, charged);
  });

  it('turns the same signature away as too large on a small PDF (Build decision 16)', async () => {
    // Past pdf-lib's 16 MiB allowance the signature packs at level 1 (about 28 MB), more than text.pdf's size budget
    // (2 × file + 2 KB × pages + 16 MiB) holds: the job stops with picture-too-large before any run is drawn.
    const pdf = new Uint8Array(readFileSync(joinPath(__dirname, '../fixtures/text.pdf')));
    const crafted = shapePng('two-valued RGBA', 6000);
    await expect(run([pdf], { source: 'picture', picture: crafted, page: 'last', position: 'bottom-right', passwords: [] } as never, () => {}, allTools)).rejects.toMatchObject({ name: 'PictureTooLarge' });
  });
});
