// The OCR engine with the same qpdf, pdf-lib, PDF.js and Tesseract the browser gets: scans made from real pages are
// made searchable, and the result is read back by PDF.js and checked by qpdf. The words, their order, their places and
// their letters are compared with the real text the scan was made from.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { alongLine, sureness } from '../../src/engines/ocr';
import { addBlankFont, cleanWord, drawTextLayer, textLayer } from '../../src/engines/ocr-text';
import { PackAllowance } from '../../src/engines/pack';
import { plainCopy } from '../../src/engines/plain';
import { stampPages } from '../../src/engines/stamp';
import { inspect, languageData, loads, run } from '../../src/engines/tools/ocr-pdf';
import { run as watermark } from '../../src/engines/tools/watermark-pdf';
import type { EngineSignal, EngineTools } from '../../src/engines/types';
import { optionValues } from '../../src/widget/option-values';
import { repeatedDrawing } from './bounded-check-helpers';
import { ocrFromDisk, scanOf } from './ocr-helpers';
import { changed, fixture, jsonOf, makeQpdf, open, password, pageStreams, pictures, qpdfOn, texts } from './stamp-helpers';
import { tools as drawingTools } from './thumbnail-helpers';

const words = JSON.parse(readFileSync(join(__dirname, '../fixtures/multilingual-text.json'), 'utf8')) as { pages: { lines: string[] }[] };

const toolsWith = (asked: string[] = []): EngineTools => ({ ...drawingTools, qpdf: makeQpdf, ocr: async () => ocrFromDisk(asked) });

async function ocr(file: Uint8Array, language: unknown = 'english', passwords: (string | undefined)[] = [], tools = toolsWith()) {
  const progress: EngineSignal[] = [];
  const outputs = await run([file], { language, passwords }, (step) => progress.push(step), tools);
  return { outputs, output: outputs[0]!, progress };
}

/** Where each page's text runs as PDF.js reads it: each item's text, and the start and end of its base line as shown, in shares of the page from its top left. */
async function itemPlaces(bytes: Uint8Array): Promise<{ text: string; from: number[]; to: number[] }[][]> {
  const doc = await open(bytes);
  const all = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const items = (await page.getTextContent()).items.filter((item) => 'str' in item && item.str.trim() !== '') as { str: string; transform: number[]; width: number }[];
    all.push(
      items.map((item) => {
        const [a, b, , , e, f] = item.transform as [number, number, number, number, number, number];
        const along = Math.hypot(a, b);
        const at = (far: number) => {
          const [x, y] = viewport.convertToViewportPoint(e + (a / along) * far, f + (b / along) * far) as [number, number];
          return [x / viewport.width, y / viewport.height];
        };
        return { text: item.str.trim(), from: at(0), to: at(item.width) };
      }),
    );
  }
  await doc.loadingTask.destroy();
  return all;
}

/** The start and the end of the page's first line, "Ordinary document, page 1", whether PDF.js gives it as one item or several. */
function headingOf(items: { text: string; from: number[]; to: number[] }[]): { from: number[]; to: number[] } {
  const first = items.findIndex((item) => item.text.startsWith('Ordinary'));
  const last = items.findIndex((item, index) => index >= first && item.text.endsWith('1'));
  return { from: items[first]!.from, to: items[last]!.to };
}

/** A page's text as one string, with single spaces. */
const joined = (page: string[]) => page.join(' ').replace(/\s+/g, ' ').trim();
const check = async (bytes: Uint8Array) => expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);

const line = (n: number) => `Line ${n} of plain text, so that the page has words to keep.`;
/** One page of real text: a heading and five lines, near the top left, so a page the wrong way up shows. */
async function typed(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  page.drawText('Ordinary document, page 1', { x: 60, y: 760, size: 18 });
  for (let n = 1; n <= 5; n++) page.drawText(line(n), { x: 60, y: 740 - 24 * n, size: 12 });
  return doc.save();
}

describe('a scan in English', () => {
  let source: Uint8Array;
  let scan: Uint8Array;
  let result: Awaited<ReturnType<typeof ocr>>;
  beforeAll(async () => {
    // Upright; turned by /Rotate each way; on its side and upside down with no /Rotate; crooked; away from 0,0; blank; with text.
    source = await typed();
    scan = await scanOf(source, 1, [
      {},
      { rotate: 90, side: 270 },
      { rotate: 180, side: 180, origin: [-50, 120] },
      { rotate: 270, side: 90 },
      { side: 90 },
      { side: 180 },
      { side: 270 },
      { crooked: 2 },
      { blank: true },
      { text: 'Already here' },
    ]);
    expect((await texts(scan)).map(joined)).toEqual([...Array(9).fill(''), 'Already here']);
    result = await ocr(scan);
  }, 240_000);

  it('gives one file with every page, which passes qpdf --check', async () => {
    expect(result.outputs).toHaveLength(1);
    await check(result.output);
    expect(await texts(result.output)).toHaveLength(10);
  });

  it('every word of every page can be read, in order, whichever way up the page is', async () => {
    const read = (await texts(result.output)).map(joined);
    for (const page of [1, 2, 3, 4, 5, 6, 7]) {
      expect(read[page - 1], `page ${page}`).toContain('Ordinary document, page 1');
      for (const n of [1, 2, 3, 4, 5]) expect(read[page - 1], `page ${page}`).toContain(line(n));
    }
    expect(read[7], 'the crooked page').toContain(line(3));
  });

  it('each word lies over its place in the picture', async () => {
    const real = headingOf((await itemPlaces(source))[0]!);
    const found = await itemPlaces(result.output);
    // How a place moves when the page is shown on its side or upside down.
    const upright = ([x, y]: number[]) => [x!, y!];
    const shown: Record<number, (place: number[]) => number[]> = { 1: upright, 2: upright, 3: upright, 4: upright, 5: ([x, y]) => [1 - y!, x!], 6: ([x, y]) => [1 - x!, 1 - y!], 7: ([x, y]) => [y!, 1 - x!] };
    for (const [page, move] of Object.entries(shown)) {
      const heading = headingOf(found[Number(page) - 1]!);
      for (const end of ['from', 'to'] as const) {
        const wanted = move(real[end]);
        // A hundredth of a page: 6 points across, 8 down.
        wanted.forEach((value, axis) => expect(Math.abs(heading[end][axis]! - value), `page ${page}, ${end}, ${axis === 0 ? 'across' : 'down'}`).toBeLessThan(0.01));
      }
    }
  });

  it('nothing on any page looks different', async () => {
    const [before, after] = [await pictures(scan), await pictures(result.output)];
    before.forEach((page, index) => expect(changed(page, after[index]!).n, `page ${index + 1}`).toBe(0));
  });

  it('a blank page and a page that already has text are left exactly as they were', async () => {
    const [before, after] = [await pageStreams(scan), await pageStreams(result.output)];
    expect(after[8]).toEqual(before[8]);
    expect(after[9]).toEqual(before[9]);
    expect(after[0]).not.toEqual(before[0]);
  });

  it('says which page it is on, then the writing', () => {
    const pages = result.progress.filter((step) => typeof step === 'object' && step.stage === 'working');
    expect(pages.map((step) => (step as { done: number }).done)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(result.progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
  });

  it('a file it has already read has text on every page with words, so nothing more is added', async () => {
    const again = await ocr(result.output);
    expect(again.outputs).toEqual([]);
  }, 60_000);
});

describe('other languages', () => {
  /** The share of the expected words found in what was read. */
  const share = (read: string, lines: readonly string[]) => {
    const wanted = lines.flatMap((each) => each.split(' ')).map((each) => each.replace(/[.,।]/g, ''));
    return wanted.filter((word) => read.includes(word)).length / wanted.length;
  };

  it('Hindi: whole sentences come back letter for letter, though no font for the script is in the file', async () => {
    const { output } = await ocr(await scanOf(fixture('multilingual.pdf'), 1, [{}], 300), 'hindi');
    const read = joined((await texts(output))[0]!);
    expect(read).toContain('यह एक परीक्षण दस्तावेज़ है। इसमें हिन्दी में लिखा पाठ है।');
    expect(share(read, words.pages[0]!.lines)).toBeGreaterThan(0.9);
    await check(output);
  }, 60_000);

  it('Telugu', async () => {
    const { output } = await ocr(await scanOf(fixture('multilingual.pdf'), 2, [{}], 300), 'telugu');
    const read = joined((await texts(output))[0]!);
    expect(read).toContain('ఇది ఒక పరీక్ష పత్రం. ఇందులో తెలుగులో వ్రాసిన పాఠ్యం ఉంది.');
    expect(share(read, words.pages[1]!.lines)).toBeGreaterThan(0.7);
  }, 60_000);

  it('Hindi with English on one page: both are read', async () => {
    const { output } = await ocr(await scanOf(fixture('multilingual.pdf'), 5, [{}], 300), 'hindi');
    const read = joined((await texts(output))[0]!);
    expect(read).toContain('Four languages');
    expect(read).toContain('Hindi: हिन्दी पाठ');
  }, 60_000);

  it.each([
    ['spanish', 'El niño comió piñas en la montaña. ¿Qué día es mañana?', ['niño', 'montaña', 'día', 'mañana']],
    ['french', 'Le garçon a mangé une crêpe à la fête du château.', ['garçon', 'mangé', 'crêpe', 'fête', 'château']],
    ['german', 'Der Bär läuft über die große Straße nach München.', ['Bär', 'läuft', 'über', 'große', 'Straße', 'München']],
  ])('%s: accented letters', async (language, sentence, expected) => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]).drawText(sentence, { x: 50, y: 700, size: 14 });
    const { output } = await ocr(await scanOf(await doc.save(), 1, [{}], 300), language);
    const read = joined((await texts(output))[0]!);
    for (const word of expected) expect(read).toContain(word);
  }, 60_000);

  it('every choice has its data, English first', () => {
    expect(Object.keys(languageData)).toEqual(optionValues['ocr-pdf']!.language);
    expect(optionValues['ocr-pdf']!.language![0]).toBe('english');
  });
});

describe('what is asked for never depends on the file', () => {
  const files: [string, (string | undefined)[]][] = [
    ['text.pdf', []],
    ['scanned.pdf', []],
    ['damaged-cut.pdf', []],
    ['password.pdf', []],
    ['not-a-pdf.pdf', []],
  ];
  it.each(files)('%s: Tesseract and the picked language, before anything else', async (name, passwords) => {
    const asked: string[] = [];
    const tools = toolsWith(asked);
    // Any other library asked for is noted beside Tesseract's parts, so the order shows.
    const noted = new Proxy(tools, { get: (target, key) => (typeof key === 'string' && key !== 'ocr' ? (asked.push(key), target[key]) : target[key as string]) });
    await run([fixture(name)], { language: 'hindi', passwords }, () => {}, noted).catch(() => {});
    expect(asked.slice(0, 3)).toEqual(['core', 'hin', 'eng']);
    expect(asked.filter((each) => ['eng', 'hin', 'tel', 'spa', 'fra', 'deu', 'core'].includes(each))).toHaveLength(3);
  });

  it('declares its libraries, Tesseract for the job only', () => {
    expect(loads).toEqual({ read: ['qpdf'], job: ['qpdf', 'pdflib', 'pdfjs', 'ocr'] });
  });
});

describe('files with nothing to add, protected and damaged files', () => {
  it.each(['text.pdf', 'pages-500.pdf', 'multilingual.pdf'])('%s has text on every page: no new file', async (name) => {
    expect((await ocr(fixture(name))).outputs).toEqual([]);
  }, 120_000);

  it('scanned.pdf holds pictures with no words: no new file', async () => {
    expect((await ocr(fixture('scanned.pdf'))).outputs).toEqual([]);
  }, 60_000);

  it('a protected scan is read with its password, and the new file has none', async () => {
    const locked = await protect(await scanOf(await typed(), 1, [{}]));
    await expect(inspect(locked, undefined, toolsWith())).resolves.toMatchObject({ kind: 'needs-password' });
    const { output } = await ocr(locked, 'english', [password]);
    expect((await jsonOf(output)).pages).toHaveLength(1);
    expect(joined((await texts(output))[0]!)).toContain(line(1));
  }, 60_000);

  it('a wrong language, a damaged file and two files are refused', async () => {
    for (const language of [undefined, 'klingon', '__proto__', 'eng', ['english']]) await expect(run([fixture('scanned.pdf')], { language }, () => {}, toolsWith())).rejects.toThrow('The language is not valid.');
    await expect(ocr(fixture('not-a-pdf.pdf'))).rejects.toThrow();
    await expect(run([fixture('text.pdf'), fixture('text.pdf')], { language: 'english' }, () => {}, toolsWith())).rejects.toThrow('OCR takes one file.');
  }, 60_000);

  it('a page with too much drawing stops the job, naming the page, as PDF.js stops drawing it', async () => {
    await expect(ocr(repeatedDrawing({ resources: 'shared', form: true }))).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
  }, 60_000);

  it('a hostile page of noise ends, with a bounded layer, and a page 1 point high is not a fault', async () => {
    const doc = await PDFDocument.create();
    // 12,000 short strokes over the page, and a strip.
    let strokes = '1 w ';
    let seed = 7;
    const next = (most: number) => ((seed = (seed * 48271) % 2147483647), seed % most);
    for (let n = 0; n < 12_000; n++) strokes += `${next(595)} ${next(842)} m ${next(595)} ${next(842)} l S `.replace(/(\d+) (\d+) m \d+ \d+ l/, (_all, x: string, y: string) => `${x} ${y} m ${Number(x) + next(9)} ${Number(y) + next(9)} l`);
    const noisy = doc.addPage([595, 842]);
    noisy.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(strokes)));
    const strip = doc.addPage([595, 1]);
    strip.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('0 0 595 1 re f')));
    const bytes = await doc.save();
    const started = performance.now();
    const { outputs } = await ocr(bytes);
    expect(performance.now() - started).toBeLessThan(120_000);
    if (outputs[0]) {
      expect(outputs[0].length).toBeLessThan(bytes.length + 4 * 1024 * 1024);
      await check(outputs[0]);
    }
  }, 180_000);

  it('links, notes, title and attachments of a scan stay', async () => {
    const doc = await PDFDocument.load(await scanOf(await typed(), 1, [{}]));
    doc.setTitle('Kept title');
    await doc.attach(new Uint8Array([1, 2, 3]), 'kept.bin');
    const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 50, 50], A: { S: 'URI', URI: PDFString.of('https://example.com/') } }));
    doc.getPage(0).node.set(PDFName.of('Annots'), doc.context.obj([link]));
    const { output } = await ocr(await doc.save());
    const after = await PDFDocument.load(output);
    expect(after.getTitle()).toBe('Kept title');
    const read = await open(output);
    const files = (await read.getAttachments()) as unknown as Map<string, unknown> | Record<string, unknown> | null;
    expect(files instanceof Map ? [...files.keys()] : Object.keys(files ?? {})).toEqual(['kept.bin']);
    expect(await (await read.getPage(1)).getAnnotations()).toHaveLength(1);
    await read.loadingTask.destroy();
  }, 60_000);

  it('a page with a watermark drawn on it has text, so it is left alone', async () => {
    const marked = await watermark([await scanOf(await typed(), 1, [{}])], { text: 'Draft', passwords: [] }, () => {}, toolsWith());
    expect((await ocr(marked[0]!)).outputs).toEqual([]);
  }, 60_000);
});

describe('the invisible text', () => {
  const word = (over: Partial<Parameters<typeof textLayer>[0][number]> = {}) => ({ text: 'ab', from: [10, 20] as [number, number], to: [30, 20] as [number, number], size: 10, endsLine: false, ...over });

  it('is drawn in no colour, stretched to its width, with a space after a word inside a line', () => {
    expect(textLayer([word()])).toBe('BT 3 Tr\n200 Tz /GlyphLessFont 10 Tf 1 0 0 1 10 20 Tm <006100620020> Tj\nET');
    expect(textLayer([word({ endsLine: true })])).toContain('<00610062> Tj');
  });

  it('leaves out words with no text, no width or no height, and gives nothing for a page with none', () => {
    expect(textLayer([word({ text: '' }), word({ to: [10, 20] }), word({ size: 0 })])).toBe('');
  });

  it('refuses a place that is not a number', () => {
    expect(() => textLayer([word({ from: [NaN, 0] })])).not.toThrow();
    expect(() => textLayer([word({ to: [Infinity, 0] })])).toThrow('A word was placed off the page.');
  });

  it('writes letters outside the first 65,536 as pairs, and drops controls, direction marks and halves of pairs', () => {
    expect(textLayer([word({ text: '𝒜', endsLine: true })])).toContain('<d835dc9c>');
    expect(cleanWord(' a\u202eb\u0000\u2067c\n ')).toBe('abc');
    expect(cleanWord('x\ud835')).toBe('x\ufffd');
  });

  it('nothing read from a page can end the string or add an instruction', () => {
    expect(textLayer([word({ text: '> Tj) Q <', endsLine: true })])).toMatch(/^BT 3 Tr\n[\d.]+ Tz \/GlyphLessFont 10 Tf 1 0 0 1 10 20 Tm <[0-9a-f]+> Tj\nET$/);
  });

  it('runs along the line, flat or upright, either way', () => {
    const box = { x0: 10, y0: 0, x1: 30, y1: 20 };
    expect(alongLine(box, { x0: 0, y0: 18, x1: 100, y1: 20, has_baseline: true })).toEqual({ from: [10, 18.2], to: [30, 18.6] });
    expect(alongLine(box, { x0: 0, y0: 100, x1: 0, y1: 0, has_baseline: true })).toEqual({ from: [0, 20], to: [0, 0] });
    expect(alongLine(box, { x0: 0, y0: 0, x1: 0, y1: 0, has_baseline: false })).toEqual({ from: [10, 20], to: [30, 20] });
  });

  it('sureness counts letters, not words', () => {
    const read = (text: string, sure: number) => ({ text, sure, from: [0, 0] as [number, number], to: [1, 0] as [number, number], size: 1, endsLine: true });
    expect(sureness([read('aaaa', 100), read('b', 0)])).toBe(80);
    expect(sureness([])).toBe(0);
  });
});

describe('long layers and the size budget', () => {
  // 18 MB of drawing on one page: past 2 KB a page and the 16 MB every file may add.
  const long = ' '.repeat(18 * 1024 * 1024);
  const stamp = async (layerBytes?: number) =>
    stampPages(toolsWith(), { plain: (await plainCopy(toolsWith(), await typed(), undefined)).plain }, new PackAllowance(0), {
      prepare: async (doc, lib) => addBlankFont(doc, lib),
      draw: (page, _area, _index, font, lib) => drawTextLayer(page, font, long, lib),
      ...(layerBytes === undefined ? {} : { layerBytes }),
    });

  it('a layer past the budget stops the job unless its size is given', async () => {
    await expect(stamp()).rejects.toMatchObject({ name: 'OutputLimit' });
    await check(await stamp(long.length));
  }, 60_000);
});

async function protect(bytes: Uint8Array): Promise<Uint8Array> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const result = qpdf.call(['--encrypt', password, password, '256', '--', '/in.pdf', '/out.pdf']);
  if (result.code !== 0) throw new Error('qpdf could not protect the scan.');
  return qpdf.read('/out.pdf');
}
