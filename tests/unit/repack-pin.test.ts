// Pins what the re-pack count (bound-stream-unpacking) relies on in qpdf 12.2:
// - task 0.1: a second and later raw read (`--json-stream-data=file`, `--decode-level=none`) on the qpdf instance that
//   counted the pages and listed the dictionaries gives the same raw bytes as a fresh instance, plain and protected,
//   for 64 calls in a row (design decision 4: counting on the reading's own qpdf, no instance added);
// - task 1.1: which stream shapes qpdf's default write (`plainCopy`'s arguments) writes unpacked, which is exactly the
//   counted set (design decision 2). A qpdf upgrade that changes either fails here.

import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { finished } from '../../src/engines/qpdf';
import { callWithPassword, listDictionaries, maxListingGrowth } from '../../src/engines/qpdf-dicts';
import { countedStreams, listingSource } from '../../src/engines/repack';
import { makeQpdf, protectedCopy, writePdf, type Objects } from './page-tree-helpers';
import { flate, isDrawing, isMetadata, latin1, password, shapeFile, shapes, storedStreams, withCryptStream } from './repack-helpers';

/** A file of one page and `streams` streams (objects 4 on), each holding its own Flate data. */
function manyStreams(streams: number): { bytes: Uint8Array; data: Buffer[] } {
  const objects: Objects = new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents [${Array.from({ length: streams }, (_, index) => `${4 + index} 0 R`).join(' ')}] >>`],
  ]);
  const data: Buffer[] = [];
  for (let index = 0; index < streams; index += 1) {
    const flate = deflateSync(Buffer.from(`${index} 0 0 m ${index} 9 l S\n`.repeat(20 + index)));
    data.push(flate);
    objects.set(4 + index, `<< /Filter [/FlateDecode] /Length ${flate.length} >>\nstream\n${latin1(flate)}\nendstream`);
  }
  return { bytes: writePdf(objects), data };
}

/** The raw data of object `id` read on `qpdf` with the raw reader's arguments, or undefined. */
function rawOn(qpdf: Awaited<ReturnType<typeof makeQpdf>>, passwordArgs: string[], number: number, call: number): Uint8Array | undefined {
  const folder = `/pin${call}`;
  qpdf.mkdir(folder);
  const args = ['--json=2', '--json-key=qpdf', '--decode-level=none', '--json-stream-data=file', `--json-stream-prefix=${folder}/s`, `--json-object=${number},0`, '/in.pdf', `${folder}.json`];
  const { code } = callWithPassword(qpdf, passwordArgs, args, { growth: maxListingGrowth });
  if (!finished(code)) return undefined;
  const parsed = JSON.parse(new TextDecoder().decode(qpdf.read(`${folder}.json`))) as { qpdf: [unknown, Record<string, { stream?: { datafile?: string } }>] };
  const path = parsed.qpdf[1][`obj:${number} 0 R`]?.stream?.datafile;
  return typeof path === 'string' ? qpdf.read(path) : undefined;
}

describe('task 0.1: raw reads on the listing\'s own qpdf', () => {
  test.each([['plain', false], ['protected', true]] as const)('%s: 64 reads in a row match a fresh instance', async (_name, locked) => {
    const made = manyStreams(64);
    const bytes = locked ? await protectedCopy(made.bytes, password) : made.bytes;
    const passwordArgs = locked ? [`--password=${password}`] : [];
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', bytes);
    // The reading's own calls first: the page count, then the listing, both under the instance's one growth budget.
    expect(finished(qpdf.call([...passwordArgs, '--show-npages', '/in.pdf'], { growth: maxListingGrowth }).code)).toBe(true);
    const listing = listDictionaries(qpdf, passwordArgs, undefined, false, maxListingGrowth);
    if (typeof listing === 'string') throw new Error('The file could not be listed.');
    // The drawings, by their numbers in this file (qpdf renumbers objects when it protects one).
    const ids = [...listing.objects].filter(([, entry]) => 'stream' in entry).map(([id]) => Number(id.split(' ')[0]));
    expect(ids).toHaveLength(64);
    const expected = new Set(made.data.map((data) => inflateSync(data).toString('latin1')));
    for (const [index, number] of ids.entries()) {
      const same = rawOn(qpdf, passwordArgs, number, index);
      const one = await makeQpdf();
      one.write('/in.pdf', bytes);
      const fresh = rawOn(one, passwordArgs, number, 0);
      expect(same).toBeDefined();
      expect(Buffer.compare(Buffer.from(same!), Buffer.from(fresh!))).toBe(0);
      // Decrypted, never the stored bytes of a protected file: it inflates to what was written.
      expect(expected.has(inflateSync(Buffer.from(same!)).toString('latin1'))).toBe(true);
    }
  }, 120_000);
});

/**
 * Whether `plainCopy`'s write (src/engines/plain.ts) unpacks the stream `pick` finds: its filter or its raw data
 * changed. Inputs are packed at level 1, so qpdf's own packing gives other bytes.
 */
async function unpackedByPlainCopy(bytes: Uint8Array, passwordArgs: string[], pick: (dict: Record<string, unknown>) => boolean): Promise<boolean> {
  const before = (await storedStreams(bytes, passwordArgs)).find((stream) => pick(stream.dict));
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  expect(finished(qpdf.call([...passwordArgs, '--decrypt', '/in.pdf', '--object-streams=disable', '/plain.pdf']).code)).toBe(true);
  const after = (await storedStreams(qpdf.read('/plain.pdf'), [])).find((stream) => pick(stream.dict));
  if (!before || !after) throw new Error('The stream was not found.');
  return JSON.stringify(before.dict['/Filter']) !== JSON.stringify(after.dict['/Filter']) || !before.raw.equals(after.raw);
}

/** Whether the re-pack count counts object `id` of a file, as the reading lists it. */
async function countedIn(bytes: Uint8Array, passwordArgs: string[], id: string): Promise<boolean> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const listing = listDictionaries(qpdf, passwordArgs);
  if (typeof listing === 'string') throw new Error('The file could not be listed.');
  const counted = countedStreams(listingSource(listing));
  if (counted === 'packed') throw new Error('Too deep.');
  return counted.some((stream) => stream.id === id);
}

describe('task 1.1: the counted set is what qpdf writes unpacked', () => {
  test.each(shapes.map((shape) => [shape.name, shape] as const))('%s', async (_name, shape) => {
    const bytes = shapeFile(shape.dict, shape.data);
    expect(await unpackedByPlainCopy(bytes, [], isDrawing)).toBe(shape.counted);
    expect(await countedIn(bytes, [], '4 0 R')).toBe(shape.counted);
  }, 30_000);

  test('[/Crypt /FlateDecode] in a protected file is counted', async () => {
    const bytes = await withCryptStream(flate);
    const passwordArgs = [`--password=${password}`];
    const stored = (await storedStreams(bytes, passwordArgs)).find((stream) => isDrawing(stream.dict));
    expect(JSON.stringify(stored?.dict['/Filter'])).toContain('/Crypt');
    expect(await unpackedByPlainCopy(bytes, passwordArgs, isDrawing)).toBe(true);
    expect(await countedIn(bytes, passwordArgs, stored!.id)).toBe(true);
  }, 30_000);

  test.each([['plain', false], ['AES-encrypted', true]] as const)("the catalog's /Metadata as /FlateDecode in a %s file is written unpacked, and counted", async (_name, locked) => {
    const plain = shapeFile('/Filter /FlateDecode', flate, '<x:xmpmeta>'.padEnd(4000, ' ') + '</x:xmpmeta>');
    const bytes = locked ? await protectedCopy(plain, password) : plain;
    const passwordArgs = locked ? [`--password=${password}`] : [];
    const after = await makeQpdf();
    after.write('/in.pdf', bytes);
    expect(finished(after.call([...passwordArgs, '--decrypt', '/in.pdf', '--object-streams=disable', '/plain.pdf']).code)).toBe(true);
    const written = (await storedStreams(after.read('/plain.pdf'), [])).find((stream) => isMetadata(stream.dict));
    expect(written?.dict['/Filter']).toBeUndefined();
    const listed = await makeQpdf();
    listed.write('/in.pdf', bytes);
    const listing = listDictionaries(listed, passwordArgs);
    if (typeof listing === 'string') throw new Error('The file could not be listed.');
    const counted = countedStreams(listingSource(listing));
    expect(counted !== 'packed' && counted.some((stream) => stream.metadata)).toBe(true);
  }, 30_000);
});
