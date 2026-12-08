// The dictionary reader in its own small file (src/engines/qpdf-dicts.ts, fix-page-tree-counts design decision 7):
// `listDictionaries` names why a listing gave nothing, judging "past the cap" from the capped file before qpdf's exit
// code or any parsing, and `readDictionaries` keeps giving null for both, so its callers are unchanged.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createQpdf, type Qpdf } from '../../src/engines/qpdf';
import { listDictionaries, readDictionaries } from '../../src/engines/qpdf-dicts';
import * as viaJson from '../../src/engines/qpdf-json';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));
const holding = async (bytes: Uint8Array) => {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  return qpdf;
};

/**
 * A stand-in qpdf: `call` writes `json` into /dicts.json through the cap (as qpdf would, in one piece), and finishes
 * with `code` and `printed`. `refuseAnyway` makes the capped file record a refusal whatever the size.
 */
function standIn({ json, code, printed = '', capOk = true, refuseAnyway = false }: { json: string; code: number; printed?: string; capOk?: boolean; refuseAnyway?: boolean }): Qpdf & { parsedAfter: () => boolean } {
  const files = new Map<string, Uint8Array>();
  let cap = Number.POSITIVE_INFINITY;
  let refusedWrite = false;
  let read = false;
  const qpdf: Qpdf & { parsedAfter: () => boolean } = {
    onLine: null,
    mkdir: () => {},
    write: (path, data) => void files.set(path, data),
    read: (path) => {
      if (path === '/dicts.json') read = true;
      const data = files.get(path);
      if (!data) throw new Error('No such file.');
      return data;
    },
    append: () => {},
    remove: (path) => void files.delete(path),
    size: (path) => files.get(path)?.length ?? 0,
    capFile(path, limit) {
      files.set(path, new Uint8Array(0));
      if (capOk) cap = limit;
      return capOk;
    },
    refused: (path) => path === '/dicts.json' && refusedWrite,
    call() {
      const bytes = new TextEncoder().encode(json);
      if (refuseAnyway || bytes.length > cap) {
        refusedWrite = true;
        files.set('/dicts.json', bytes.subarray(0, Math.min(bytes.length, cap)));
      } else files.set('/dicts.json', bytes);
      return { code, out: '', printed };
    },
    parsedAfter: () => read,
  };
  return qpdf;
}

const goodJson = JSON.stringify({ qpdf: [{ jsonversion: 2, maxobjectid: 3 }, { 'obj:1 0 R': { value: { '/Type': '/Catalog' } }, trailer: { value: { '/Root': '1 0 R' } } }] });

describe('listDictionaries', () => {
  it('gives the listing of a readable file, the same as readDictionaries', async () => {
    const listed = listDictionaries(await holding(fixture('text.pdf')), []);
    expect(typeof listed).toBe('object');
    const read = readDictionaries(await holding(fixture('text.pdf')), []);
    expect(listed).toEqual(read);
  });

  it('is re-exported unchanged by qpdf-json.ts', () => {
    expect(viaJson.listDictionaries).toBe(listDictionaries);
    expect(viaJson.readDictionaries).toBe(readDictionaries);
  });

  it('gives over when qpdf hits the cap in the real build, and readDictionaries null', async () => {
    expect(listDictionaries(await holding(fixture('pages-500.pdf')), [], 1024)).toBe('over');
    expect(readDictionaries(await holding(fixture('pages-500.pdf')), [], 1024)).toBeNull();
  });

  it('gives over when the capped file refused a write, even though qpdf exited 0, without reading the file', () => {
    const qpdf = standIn({ json: goodJson, code: 0, refuseAnyway: true });
    expect(listDictionaries(qpdf, [], 1 << 20)).toBe('over');
    expect(qpdf.parsedAfter()).toBe(false);
  });

  it('gives over when the file is past the limit, judged before the exit code', () => {
    // The cap could not be put on the file in this build: the size alone says it is over.
    const qpdf = standIn({ json: goodJson, code: 2, capOk: false });
    expect(listDictionaries(qpdf, [], 10)).toBe('over');
    expect(qpdf.parsedAfter()).toBe(false);
  });

  it('gives over when the file was capped and qpdf said no space was left, whatever its exit code', () => {
    const qpdf = standIn({ json: '{', code: 2, printed: 'qpdf: /dicts.json: No space left on device\n' });
    expect(listDictionaries(qpdf, [], 1 << 20)).toBe('over');
  });

  it('gives failed, not over, when the file was not capped and qpdf printed the same words but wrote under the limit', () => {
    const qpdf = standIn({ json: goodJson, code: 2, printed: 'no space left', capOk: false });
    expect(listDictionaries(qpdf, [], 1 << 20)).toBe('failed');
  });

  it('gives failed when qpdf did not finish, or wrote something other than its listing', async () => {
    expect(listDictionaries(standIn({ json: goodJson, code: 2 }), [], 1 << 20)).toBe('failed');
    expect(listDictionaries(standIn({ json: 'not json', code: 0 }), [], 1 << 20)).toBe('failed');
    expect(listDictionaries(standIn({ json: '{"qpdf": 3}', code: 0 }), [], 1 << 20)).toBe('failed');
    expect(listDictionaries(standIn({ json: '{"qpdf": [1, 2]}', code: 0 }), [], 1 << 20)).toBe('failed');
    expect(listDictionaries(await holding(fixture('damaged-cut.pdf')), [])).toBe('failed');
    expect(listDictionaries(await holding(fixture('password.pdf')), [])).toBe('failed');
  });

  it('reads a stand-in listing that fits', () => {
    const listed = listDictionaries(standIn({ json: goodJson, code: 0 }), [], 1 << 20);
    expect(listed).toEqual({ max: 3, objects: new Map([['1 0 R', { value: { '/Type': '/Catalog' } }]]), trailer: { '/Root': '1 0 R' } });
  });
});
