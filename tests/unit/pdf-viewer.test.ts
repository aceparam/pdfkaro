// View PDF's engine (add-picture-tools, design decision 5): the words beside each page, through the real PDF.js in the
// worker's own helpers, checked against pdftotext where it is installed and against the words the files were made from.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createQpdf } from '../../src/engines/qpdf';
import { openDocument, type TextPiece } from '../../src/engines/thumbnail';
import { inspect, loads, pageWords, run } from '../../src/engines/tools/pdf-viewer';
import { tools as registry } from '../../src/tools/registry';
import { isFromWorker, maxPageWords, type FromWorker, type ToWorker } from '../../src/workers/messages';
import { createHandler } from '../../src/workers/worker-core';
import { chinese, craft, lines } from './text-helpers';
import { fixture, tools } from './thumbnail-helpers';

const require = createRequire(import.meta.url);
const qpdfTools = { ...tools, qpdf: () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm')) };

/** Every page's words, or those of `pages`, read as the worker reads them. */
async function read(bytes: Uint8Array, password?: string, limit = maxPageWords) {
  const doc = await openDocument(bytes.slice(), password, tools);
  try {
    const all = [];
    for (let page = 1; page <= doc.pages; page++) all.push(await pageWords(doc, page, limit));
    return all;
  } finally {
    await doc.close();
  }
}
/** A document made of pieces alone, for the plain rules. */
const pieces = (...chunks: TextPiece[][]) => ({
  text: async (_page: number, take: (pieces: TextPiece[]) => void) => {
    for (const chunk of chunks) take(chunk);
    return { refused: false };
  },
});
const piece = (str: string, eol = false, x = 0): TextPiece => ({ str, eol, x });
const squeezed = (text: string) => text.replace(/\s+/g, '');

describe('the words of real files', () => {
  it('match pdftotext, page by page, on ordinary, protected and scanned files', async () => {
    const poppler = spawnSync('pdftotext', ['-v']).error === undefined;
    for (const [name, password] of [['text.pdf', undefined], ['password.pdf', 'open-sesame'], ['scanned.pdf', undefined]] as const) {
      const words = await read(fixture(name), password);
      if (name === 'scanned.pdf') {
        expect(words.every((page) => page.text === '' && !page.cut && !page.unsure)).toBe(true);
        continue;
      }
      expect(words).toHaveLength(3);
      for (const [index, page] of words.entries()) {
        expect(page.text.length).toBeGreaterThan(20);
        if (!poppler) continue;
        const at = String(index + 1);
        const said = spawnSync('pdftotext', ['-f', at, '-l', at, ...(password ? ['-upw', password] : []), join(__dirname, '../fixtures', name), '-'], { encoding: 'utf8' });
        expect(said.status).toBe(0);
        expect(squeezed(page.text)).toBe(squeezed(said.stdout.replace(/\f/g, '')));
      }
    }
  });

  it('keep the Chinese and English of the multilingual file, and start the Arabic heading from its first letters', async () => {
    const made = JSON.parse(readFileSync(join(__dirname, '../fixtures/multilingual-text.json'), 'utf8')) as { pages: { heading: string; lines: unknown[] }[] };
    const words = await read(fixture('multilingual.pdf'));
    expect(words).toHaveLength(5);
    expect(words[3]!.text).toContain(made.pages[3]!.heading);
    for (const line of made.pages[3]!.lines as string[]) expect(squeezed(words[3]!.text)).toContain(squeezed(line));
    expect(words[4]!.text).toContain('Four languages');
    // Its joined letters are marked, as PDF to text marks them (30 Nov 2026).
    expect(words[2]!.text.startsWith(made.pages[2]!.heading.slice(0, 4))).toBe(true);
    // No control or direction character reaches the page, on any page.
    // eslint-disable-next-line no-control-regex -- control characters are what must not be there
    for (const page of words) expect(page.text).not.toMatch(/[\u0000-\u0008\u200E\u202A-\u202E\u2066-\u2069]/);
  });

  it('says when words may be missing because a font needs data that is not shipped', async () => {
    const [page] = await read(await craft([chinese]));
    expect(page).toMatchObject({ unsure: true, cut: false });
  });

  it('gives up on a page past the limit, says so, and never gives more than the limit', async () => {
    const [page] = await read(await craft([lines(...Array.from({ length: 30 }, (_, line) => `${line} `.padEnd(40, 'x')))]), undefined, 500);
    expect(page!.cut).toBe(true);
    expect(page!.text.length).toBeLessThanOrEqual(500);
    expect(page!.text).toContain('5 xxxx');
  });
});

describe('the plain rules', () => {
  it('breaks lines where a piece ends one, drops empty lines at the ends and marks what cannot be shown', async () => {
    const page = await pageWords(pieces([piece('', true), piece('One '), piece('line', true)], [piece('T\u0000wo\u202E', true), piece('  ', true)]), 1, 1000);
    expect(page.text).toBe('One line\nT\uFFFDwo\uFFFD');
  });
  it('puts a right-to-left line in order from the right, with plain letters', async () => {
    const page = await pageWords(pieces([piece('\u0628', false, 10), piece('\uFEFB', false, 50)]), 1, 1000);
    expect(page.text).toBe('\u0644\u0627\u0628');
  });
  it('never gives more than the limit though a letter grows when made plain, and stops at endless empty pieces', async () => {
    const grown = await pageWords(pieces([piece('\uFDFA'.repeat(90), true)]), 1, 100);
    expect(grown.text.length).toBeLessThanOrEqual(100);
    const empty = Array.from({ length: 50_000 }, () => piece(''));
    const page = await pageWords(pieces(...Array.from({ length: 100 }, () => empty)), 1, maxPageWords);
    expect(page).toMatchObject({ text: '', cut: true });
  });
});

describe('the engine', () => {
  it('reads files as the other tools do, has no job, and loads nothing for one', async () => {
    expect(await inspect(fixture('text.pdf'), undefined, qpdfTools)).toMatchObject({ kind: 'ready', pages: 3 });
    expect((await inspect(fixture('password.pdf'), undefined, qpdfTools)).kind).toBe('needs-password');
    expect((await inspect(fixture('damaged-xref.pdf'), undefined, qpdfTools)).kind).toBe('damaged');
    expect(loads.job).toEqual([]);
    await expect(run([], {}, () => {}, tools)).rejects.toThrow('This tool makes no file.');
  });
  it('is the only engine that reads words, matching the registry', async () => {
    const modules = import.meta.glob<{ pageWords?: unknown }>('../../src/engines/tools/*.ts');
    const reading: string[] = [];
    for (const [path, load] of Object.entries(modules)) if ((await load()).pageWords) reading.push(path.replace(/^.*\/(.*)\.ts$/, '$1'));
    const viewers = registry.filter((tool) => tool.widget?.viewer);
    expect(reading).toEqual(viewers.map((tool) => tool.id));
    for (const tool of viewers) {
      expect(tool.widget).toMatchObject({ multiple: false, items: 'files', itemControls: false });
      expect(tool.widget!.options).toBeUndefined();
      expect(tool.nextSteps).toEqual([]);
      expect(tool.held).toBe(true);
    }
  });
});

describe('the worker', () => {
  const file = new Blob([new Uint8Array([1])]);
  const ask: ToWorker = { type: 'preview', requestId: 1, toolId: 'pdf-viewer', file, page: 2, box: { width: 300, height: 300 }, documentKey: 'f1' };
  async function answer(options: { reads: boolean; drawing?: () => Promise<Uint8Array>; words?: () => Promise<{ text: string; cut: boolean; unsure: boolean }> }) {
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async () => ({ loads: { read: [], job: [] }, run: async () => [], ...(options.reads ? { pageWords: options.words ?? (async (_doc, page) => ({ text: `Page ${page}`, cut: false, unsure: false })) } : {}) }),
      libraries: {},
      tools: {},
      post: (message) => posted.push(message),
      openDocument: async () => ({
        render: async () => new Uint8Array([1]),
        size: async () => ({ width: 600, height: 800 }),
        preview: options.drawing ?? (async () => new Uint8Array([7])),
        text: async () => ({ refused: false }),
        close: async () => {},
      }),
    });
    await handle(ask);
    return posted.find((message) => message.type === 'preview');
  }
  it('sends the words beside the picture only for an engine that reads them', async () => {
    expect(await answer({ reads: true })).toEqual({ type: 'preview', requestId: 1, image: new Uint8Array([7]), points: { width: 600, height: 800 }, words: { text: 'Page 2', cut: false, unsure: false } });
    expect(await answer({ reads: false })).toEqual({ type: 'preview', requestId: 1, image: new Uint8Array([7]), points: { width: 600, height: 800 } });
  });
  it('keeps the picture when the words fail, and the words when the picture fails', async () => {
    const fail = async () => {
      throw new Error('no');
    };
    expect(await answer({ reads: true, words: fail })).toMatchObject({ image: new Uint8Array([7]) });
    expect(await answer({ reads: true, drawing: fail })).toMatchObject({ image: null, words: { text: 'Page 2' } });
  });
  it('has its words checked by the page: their exact shape and length', () => {
    const reply = (words: unknown) => isFromWorker({ type: 'preview', requestId: 1, image: null, points: null, words });
    expect(reply({ text: 'x'.repeat(maxPageWords), cut: true, unsure: false })).toBe(true);
    for (const wrong of [null, 'text', { text: 'x' }, { text: 1, cut: true, unsure: false }, { text: 'x', cut: true, unsure: false, more: 1 }, { text: 'x'.repeat(maxPageWords + 1), cut: true, unsure: false }]) expect(reply(wrong)).toBe(false);
  });
});
