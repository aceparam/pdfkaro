// Every PDF tool's reading with the page-tree check (fix-page-tree-counts, tasks 4.1 and 4.4): no qpdf instance is
// added, the listing goes into a capped file, a tree that fails is damaged, too many repeated listings and a listing
// past the cap are too many parts to check, and the walk's page ids go beside a sound outcome only.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectPdf, readPdf } from '../../src/engines/inspect';
import { maxDictionaryJson } from '../../src/engines/qpdf-dicts';
import type { Qpdf } from '../../src/engines/qpdf';
import type { EngineModule, Inspector } from '../../src/engines/types';
import { splitWalked } from '../../src/workers/worker-core';
import { craftedTrees, objectStreamBomb, protectedCopy, qpdfPages } from './page-tree-helpers';
import { recordingTools } from './stamp-helpers';
import { tools as drawingTools } from './thumbnail-helpers';

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));

describe('readPdf', { timeout: 120_000 }, () => {
  it('makes one qpdf instance for a ready, a lying, a damaged and a protected file, and lists into a capped file', async () => {
    for (const name of ['text.pdf', 'page-tree-lies.pdf', 'damaged-cut.pdf', 'password.pdf']) {
      const recorded = recordingTools();
      await readPdf(fixture(name), undefined, recorded.tools);
      expect(recorded.made(), name).toBe(1);
    }
    const recorded = recordingTools();
    await readPdf(fixture('text.pdf'), undefined, recorded.tools);
    expect(recorded.caps).toEqual([{ path: '/dicts.json', limit: maxDictionaryJson }]);
    const listing = recorded.calls[0]!.find((args) => args.includes('--json=2'))!;
    // The listing is written to the capped file, never to standard output.
    expect(listing.at(-1)).toBe('/dicts.json');
    expect(listing).toEqual(['--json=2', '--json-key=qpdf', '--json-stream-data=none', '/in.pdf', '/dicts.json']);
    // With a password, still one instance, the password only inside --password=.
    const locked = recordingTools();
    const read = await readPdf(fixture('password.pdf'), 'open-sesame', locked.tools);
    expect(locked.made()).toBe(1);
    expect(read.outcome.kind).toBe('ready');
    expect(locked.calls[0]!.flat().filter((arg) => arg.includes('open-sesame'))).toEqual(['--password=open-sesame', '--password=open-sesame']);
  });

  it('gives a sound file its walked page ids, as qpdf lists them, and the tree state', async () => {
    const read = await readPdf(fixture('text.pdf'), undefined, recordingTools().tools);
    expect(read.tree).toBe('sound');
    expect(read.pageIds).toEqual(await qpdfPages(fixture('text.pdf')));
    expect(read.outcome).toEqual({ kind: 'ready', pages: 3, walkedPages: read.pageIds });
  });

  it('calls page-tree-lies.pdf damaged, with no ids and no text of the file in its outcome', async () => {
    const read = await readPdf(fixture('page-tree-lies.pdf'), undefined, recordingTools().tools);
    expect(read).toMatchObject({ outcome: { kind: 'damaged' }, tree: 'fails', pageIds: undefined });
    expect(Object.keys(read.outcome)).toEqual(['kind']);
  });

  it('turns away a listing past the cap and too many repeated listings, and calls a listing qpdf could not write damaged', async () => {
    const bomb = await readPdf(fixture('compress-json-bomb.pdf'), undefined, recordingTools().tools);
    expect(bomb).toMatchObject({ outcome: { kind: 'unsupported', reason: 'too-many-parts' }, tree: 'over' });
    const repeats = await readPdf(craftedTrees.tooManyParts['1,002 listings'](), undefined, recordingTools().tools);
    expect(repeats).toMatchObject({ outcome: { kind: 'unsupported', reason: 'too-many-parts' }, tree: 'repeats' });
    // A qpdf that counts the pages and then fails to write its listing: damaged.
    const failing = recordingTools();
    const make = failing.tools.qpdf!;
    failing.tools.qpdf = async () => {
      const qpdf = (await make()) as Qpdf;
      const call = qpdf.call.bind(qpdf);
      qpdf.call = (args, options) => (args.includes('--show-npages') ? call(args, options) : { code: 2, out: '', printed: '' });
      return qpdf;
    };
    expect(await readPdf(fixture('text.pdf'), undefined, failing.tools)).toMatchObject({ outcome: { kind: 'damaged' }, tree: 'unlisted' });
  });

  it('turns away a tree deeper than 64 levels as too many parts (Repair PDF could not fix it)', async () => {
    const deep = await readPdf(craftedTrees.tooManyParts['a page 66 levels below the root'](), undefined, recordingTools().tools);
    expect(deep).toMatchObject({ outcome: { kind: 'unsupported', reason: 'too-many-parts' }, tree: 'deep' });
  });

  it('turns away an object stream that would grow qpdf past its bound while listing (security S1), on the same one qpdf', async () => {
    const recording = recordingTools();
    const read = await readPdf(await objectStreamBomb(480), undefined, recording.tools);
    expect(read).toMatchObject({ outcome: { kind: 'unsupported', reason: 'too-many-parts' }, tree: 'over' });
    expect(recording.made()).toBe(1);
  }, 60_000);

  it('turns away a page tree stored in such a stream while counting the pages, before any listing (stage 2 round 2)', async () => {
    // A control: the same shape with no padding reads as ready.
    expect((await readPdf(await objectStreamBomb(0, { inStream: true }), undefined, recordingTools().tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    for (const padding of [480, 1024]) {
      const recording = recordingTools();
      const read = await readPdf(await objectStreamBomb(padding, { inStream: true }), undefined, recording.tools);
      expect(read, `${padding} MiB`).toMatchObject({ outcome: { kind: 'unsupported', reason: 'too-many-parts' }, tree: 'over' });
      // Turned away at the page count: no listing was made.
      expect(recording.calls[0]!.some((args) => args.includes('--json=2')), `${padding} MiB`).toBe(false);
      expect(recording.made()).toBe(1);
    }
  }, 120_000);

  it('lets running out of memory while listing through, for the worker to say so', async () => {
    const failing = recordingTools();
    const make = failing.tools.qpdf!;
    failing.tools.qpdf = async () => {
      const qpdf = (await make()) as Qpdf;
      const call = qpdf.call.bind(qpdf);
      qpdf.call = (args, options) => {
        if (args.includes('--show-npages')) return call(args, options);
        throw new RangeError('Array buffer allocation failed');
      };
      return qpdf;
    };
    await expect(readPdf(fixture('text.pdf'), undefined, failing.tools)).rejects.toThrow('Array buffer allocation failed');
  });
});

describe('every PDF tool\'s reading', { timeout: 600_000 }, () => {
  it('calls the lying trees damaged, turns away too many parts, and reads the linearized decoy as qpdf does', async () => {
    const ids = readdirSync(join(__dirname, '../../src/engines/tools')).map((name) => name.replace(/\.ts$/, ''));
    const engines: [string, EngineModule][] = [];
    for (const id of ids) {
      const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
      // Every engine that reads PDFs with qpdf, but Repair PDF, which reads such files the repair way (its own tests).
      if (engine.inspect && engine.thumbnails === undefined && !engine.drawThumbnail && engine.loads.read.includes('qpdf') && id !== 'repair-pdf') engines.push([id, engine]);
    }
    expect(engines.length).toBeGreaterThan(18);
    // Engines that share one reading are tried once with it.
    const byReader = new Map<Inspector, string[]>();
    for (const [id, engine] of engines) byReader.set(engine.inspect!, [...(byReader.get(engine.inspect!) ?? []), id]);
    const tools = { ...drawingTools, ...recordingTools().tools };
    const files: [string, Uint8Array, string][] = [
      ['page-tree-lies.pdf', fixture('page-tree-lies.pdf'), 'damaged'],
      ...Object.entries(craftedTrees.damaged).map(([what, make]) => [what, make(), 'damaged'] as [string, Uint8Array, string]),
      ...Object.entries(craftedTrees.tooManyParts).map(([what, make]) => [what, make(), 'too-many-parts'] as [string, Uint8Array, string]),
      ['compress-json-bomb.pdf', fixture('compress-json-bomb.pdf'), 'too-many-parts'],
      ['linearized decoy', craftedTrees.ready['linearized decoy'](), 'ready 4'],
    ];
    const tally: Record<string, number> = {};
    for (const [reader, group] of byReader) {
      for (const [what, bytes, expected] of files) {
        const { outcome } = splitWalked(await reader(bytes.slice(), undefined, tools));
        const got = outcome as { kind: string; reason?: string; pages?: number };
        const said = got.kind === 'unsupported' && got.reason === 'too-many-parts' ? 'too-many-parts' : got.kind === 'ready' ? `ready ${got.pages}` : got.kind;
        expect(said, `${group.join(', ')}: ${what}`).toBe(expected);
        tally[expected] = (tally[expected] ?? 0) + 1;
      }
    }
    expect(tally).toEqual({ damaged: 5 * byReader.size, 'too-many-parts': 4 * byReader.size, 'ready 4': byReader.size });
  });

  it('asks a protected lying file for its password, then calls it damaged', async () => {
    const locked = await protectedCopy(fixture('page-tree-lies.pdf'), 'lies');
    expect(await inspectPdf(locked, undefined, recordingTools().tools)).toEqual({ kind: 'needs-password' });
    expect(await inspectPdf(locked, 'lies', recordingTools().tools)).toEqual({ kind: 'damaged' });
  });
});
