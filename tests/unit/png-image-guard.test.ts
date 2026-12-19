// The guards of bound-png-embedding (design decision 9, tasks 3.1 and 3.2): a scanner over the engine code, each rule
// with a positive control; a capture test over the three picture engines watching pdf-lib for the whole job; pdf-lib's
// private field shape the decode path reads; and the two private copies held to their originals.

import { readdirSync, readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { deflateSync } from 'node:zlib';
import * as PdfLib from '@cantoo/pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inflateFrom as inspectInflateFrom } from '../../src/engines/inspect';
import { unpack as estimateUnpack } from '../../src/engines/listing-estimate';
import { pngForPdf, pngHeader, readPicture } from '../../src/engines/picture';
import { inflateFrom as pictureInflateFrom, unpack as pictureUnpack } from '../../src/engines/png-image';
import { run as imagesRun } from '../../src/engines/tools/images-to-pdf';
import { run as signRun } from '../../src/engines/tools/sign-pdf';
import { run as webpTiffRun } from '../../src/engines/tools/webp-tiff-to-pdf';
import type { EngineTools } from '../../src/engines/types';
import { engineCode, withoutComments } from './engine-code';
import { allTools } from './engine-loads-helpers';
import { fflate, iccpOf, join, nodeStart, palette, png, rows } from './png-image-helpers';

const root = joinPath(__dirname, '../..');
const source = (path: string) => readFileSync(joinPath(root, path), 'utf8');
const marker = '// pdf-lib packs within its budget: the one embedIntoContext call (the packing guard looks for this comment).';

// ---------------------------------------------------------------------------
// The scanner.

type Rule = { name: string; problems: (files: Map<string, string>, raw: Map<string, string>) => string[] };

const rules: Rule[] = [
  {
    name: 'embedPng in an engine or worker file',
    problems: (files) => [...files].filter(([, code]) => /\bembedPng\b/.test(code)).map(([path]) => path),
  },
  {
    name: 'PngEmbedder outside png-image.ts',
    problems: (files) => [...files].filter(([path, code]) => path !== 'src/engines/png-image.ts' && /\bPngEmbedder\b/.test(code)).map(([path]) => path),
  },
  {
    name: 'embedIntoContext in png-image.ts outside the one marked call',
    problems: (files, raw) => {
      const code = files.get('src/engines/png-image.ts') ?? '';
      const calls = code.match(/\bembedIntoContext\b/g)?.length ?? 0;
      const text = raw.get('src/engines/png-image.ts') ?? '';
      const lines = text.split('\n');
      const at = lines.findIndex((line) => /\bembedIntoContext\(/.test(line) && !line.trim().startsWith('//') && !line.trim().startsWith('*'));
      const marked = at > 0 && lines[at - 1]!.trim() === marker;
      return calls === 1 && marked ? [] : [`png-image.ts: ${calls} calls, marked ${marked}`];
    },
  },
  {
    name: 'flateStream( in picture-pages.ts or png-image.ts',
    problems: (files) => ['src/engines/picture-pages.ts', 'src/engines/png-image.ts'].filter((path) => /flateStream\(/.test(files.get(path) ?? '')),
  },
  {
    name: 'a value import of @cantoo/pdf-lib in png-image.ts',
    problems: (files) => {
      const code = files.get('src/engines/png-image.ts') ?? '';
      const imports = code.match(/import\s+[^;]*?from\s+['"]@cantoo\/pdf-lib['"]/g) ?? [];
      const dynamic = /import\(\s*['"]@cantoo\/pdf-lib['"]\s*\)/.test(code);
      return imports.some((line) => !/^import\s+type\b/.test(line)) || dynamic ? ['png-image.ts'] : [];
    },
  },
];

const rawCode = () => {
  const raw = new Map<string, string>();
  for (const path of engineCode().keys()) raw.set(path, source(path));
  return raw;
};

describe('the scanner (decision 9)', () => {
  const files = engineCode();
  const raw = rawCode();

  for (const rule of rules) {
    it(`finds no ${rule.name}`, () => {
      expect(rule.problems(files, raw)).toEqual([]);
    });
  }

  it('finds each one when it is there (positive controls)', () => {
    const planted = (path: string, add: string) => {
      const copy = new Map(files);
      copy.set(path, `${copy.get(path) ?? ''}\n${add}\n`);
      const copyRaw = new Map(raw);
      copyRaw.set(path, `${copyRaw.get(path) ?? ''}\n${add}\n`);
      return { copy, copyRaw };
    };
    const cases: [number, string, string][] = [
      [0, 'src/engines/tools/images-to-pdf.ts', 'doc.embedPng(bytes);'],
      [0, 'src/workers/worker-core.ts', 'x.embedPng(y);'],
      [1, 'src/engines/picture-pages.ts', 'lib.PngEmbedder.for(bytes);'],
      [2, 'src/engines/png-image.ts', 'await embedder.embedIntoContext(context);'],
      [3, 'src/engines/picture-pages.ts', 'doc.context.flateStream(bytes);'],
      [3, 'src/engines/png-image.ts', 'context.flateStream(bytes);'],
      [4, 'src/engines/png-image.ts', "import { PDFName } from '@cantoo/pdf-lib';"],
      [4, 'src/engines/png-image.ts', "const lib = await import('@cantoo/pdf-lib');"],
    ];
    for (const [index, path, add] of cases) {
      const { copy, copyRaw } = planted(path, add);
      expect(rules[index]!.problems(copy, copyRaw).length, `${rules[index]!.name}: ${add}`).toBeGreaterThan(0);
    }
    // The marked call with its marker moved away is found too.
    const unmarked = new Map(raw);
    unmarked.set('src/engines/png-image.ts', raw.get('src/engines/png-image.ts')!.replace(marker, '// moved'));
    expect(rules[2]!.problems(files, unmarked).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// The capture test.

type Captured = { forGiven: Uint8Array[]; embedded: number; flated: number; flatedOutside: number };

/** Watches pdf-lib's decoder, embedder and packer for one job. */
function capture(): Captured {
  const seen: Captured = { forGiven: [], embedded: 0, flated: 0, flatedOutside: 0 };
  let inside = 0;
  const realFor = PdfLib.PngEmbedder.for.bind(PdfLib.PngEmbedder);
  vi.spyOn(PdfLib.PngEmbedder, 'for').mockImplementation(async (png: Uint8Array) => {
    seen.forGiven.push(png);
    return realFor(png);
  });
  const realEmbed = PdfLib.PngEmbedder.prototype.embedIntoContext;
  vi.spyOn(PdfLib.PngEmbedder.prototype, 'embedIntoContext').mockImplementation(async function (this: PdfLib.PngEmbedder, context, ref) {
    const image = (this as unknown as { image: { rgbChannel: Uint8Array; alphaChannel?: Uint8Array } }).image;
    seen.embedded += image.rgbChannel.length + (image.alphaChannel?.length ?? 0);
    inside += 1;
    try {
      return await realEmbed.call(this, context, ref);
    } finally {
      inside -= 1;
    }
  });
  const realFlate = PdfLib.PDFContext.prototype.flateStream;
  vi.spyOn(PdfLib.PDFContext.prototype, 'flateStream').mockImplementation(function (this: PdfLib.PDFContext, contents, dict) {
    const length = typeof contents === 'string' ? contents.length : contents.length;
    if (inside > 0) seen.flated += length;
    else seen.flatedOutside += length;
    return realFlate.call(this, contents, dict);
  });
  return seen;
}

afterEach(() => vi.restoreAllMocks());

const sixteen = 16 * 1024 * 1024;
const picturesDir = joinPath(root, 'tests/fixtures/pictures');
const webpTiffDir = joinPath(root, 'tests/fixtures/webp-tiff');
const read = (dir: string, name: string) => new Uint8Array(readFileSync(joinPath(dir, name)));
const pictureFiles = readdirSync(picturesDir).filter((name) => /\.(png|jpg)$/.test(name) && readPicture(read(picturesDir, name)).kind === 'ok');
const webpTiffFiles = readdirSync(webpTiffDir).filter((name) => /\.(webp|tif)$/.test(name));

const crafted: [string, Uint8Array][] = [
  ['plain RGB', png({ width: 400, height: 300, colourType: 2 })],
  ['palette with ( ) \\ CR LF', png({ width: 8, height: 8, colourType: 3, depth: 8, palette: new Uint8Array([0x28, 0x29, 0x5c, 0x0d, 0x0a, 0]), raw: rows(8, 8, 3, 8, (x) => x & 1) })],
  ['RGB with a profile', png({ width: 64, height: 64, colourType: 2, iccp: iccpOf(new Uint8Array(readFileSync(joinPath(picturesDir, 'p3.icc')))) })],
  ['RGB with junk after its stream', png({ width: 64, height: 64, colourType: 2, junk: new Uint8Array(3) })],
  ['RGBA', png({ width: 300, height: 200, colourType: 6 })],
  ['1-bit palette with tRNS', png({ width: 64, height: 64, colourType: 3, depth: 1, palette: palette(2), trns: new Uint8Array([0]), raw: rows(64, 64, 3, 1, (x, y) => (x ^ y) & 1) })],
  ['grey 1-bit', png({ width: 100, height: 100, colourType: 0, depth: 1 })],
];

/** The PNGs given whose header path is a candidate and whose data passes our checks: none must reach `for`. */
function passedThroughGiven(files: Uint8Array[], seen: Captured): string[] {
  const given = new Set(seen.forGiven.map((bytes) => Buffer.from(bytes).toString('base64')));
  const wrong: string[] = [];
  files.forEach((file, index) => {
    const header = pngHeader(file);
    if (!header || header.path !== 'candidate') return;
    const rebuilt = pngForPdf(file);
    if (rebuilt && given.has(Buffer.from(rebuilt).toString('base64')) && !isJunky(file)) wrong.push(`file ${index + 1}`);
  });
  return wrong;
}
/** A crafted PNG made with junk after its stream, which falls back to decoding on purpose. */
const isJunky = (file: Uint8Array) => Buffer.from(file).equals(Buffer.from(crafted[3]![1]));

function judge(what: string, files: Uint8Array[], seen: Captured) {
  expect(passedThroughGiven(files, seen), what).toEqual([]);
  expect(seen.embedded, what).toBeLessThanOrEqual(sixteen);
  expect(seen.flated, what).toBeLessThanOrEqual(sixteen);
  expect(seen.flatedOutside, what).toBe(0);
}

describe('the capture test (decision 9)', () => {
  it('Image to PDF: every picture fixture alone and together, and every crafted shape', async () => {
    for (const name of pictureFiles) {
      const file = read(picturesDir, name);
      const seen = capture();
      await imagesRun([file], {}, () => {}, allTools).catch(() => undefined);
      judge(name, [file], seen);
      vi.restoreAllMocks();
    }
    // data-bomb.png is damaged in its data, found when the job starts, so it is left out of the set.
    const all = pictureFiles.filter((name) => name !== 'data-bomb.png').map((name) => read(picturesDir, name));
    const seen = capture();
    await imagesRun([...all, ...crafted.map(([, bytes]) => bytes)], {}, () => {}, allTools);
    judge('all together', [...all, ...crafted.map(([, bytes]) => bytes)], seen);
    // The junky one was decoded; the plain ones were not.
    expect(seen.forGiven.length).toBeGreaterThan(0);
  }, 120_000);

  it('Image to PDF: never more than 16 MiB packed by pdf-lib, however many decoded pictures', async () => {
    const big = png({ width: 1500, height: 1500, colourType: 6 });
    const seen = capture();
    await imagesRun([big, big, big, big], {}, () => {}, allTools);
    judge('four 9 MB RGBA pictures', [big, big, big, big], seen);
    expect(seen.embedded).toBe(9_000_000);
  }, 60_000);

  it('Sign PDF: text.pdf signed with every PNG fixture and crafted shape', async () => {
    const pdf = new Uint8Array(readFileSync(joinPath(root, 'tests/fixtures/text.pdf')));
    const signatures: [string, Uint8Array][] = [...pictureFiles.filter((name) => name.endsWith('.png')).map((name) => [name, read(picturesDir, name)] as [string, Uint8Array]), ...crafted];
    for (const [name, picture] of signatures) {
      const seen = capture();
      await signRun([pdf], { source: 'picture', picture, page: 'last', position: 'bottom-right', passwords: [] }, () => {}, allTools).catch(() => undefined);
      judge(`signature ${name}`, [picture], seen);
      vi.restoreAllMocks();
    }
  }, 240_000);

  it('WebP and TIFF to PDF: every fixture of its own and every picture fixture', async () => {
    const files = [...webpTiffFiles.map((name) => read(webpTiffDir, name)), ...pictureFiles.map((name) => read(picturesDir, name)), ...crafted.map(([, bytes]) => bytes)];
    for (const file of files) {
      const seen = capture();
      await webpTiffRun([file], {}, () => {}, allTools as EngineTools).catch(() => undefined);
      judge('one file', [file], seen);
      vi.restoreAllMocks();
    }
  }, 240_000);
});

// ---------------------------------------------------------------------------
// pdf-lib's private field shape, and the private copies.

describe('pdf-lib’s decoded picture, as the decode path reads it (decision 1)', () => {
  for (const name of readdirSync(picturesDir).filter((each) => each.endsWith('.png'))) {
    it(`gives ${name}'s RGB and alpha as image.rgbChannel and image.alphaChannel`, async () => {
      const rebuilt = pngForPdf(read(picturesDir, name));
      if (!rebuilt || !pngHeader(read(picturesDir, name))) return;
      const embedder = await PdfLib.PngEmbedder.for(rebuilt).catch(() => undefined);
      if (!embedder) return;
      const image = (embedder as unknown as { image: { rgbChannel: unknown; alphaChannel?: unknown } }).image;
      expect(image.rgbChannel).toBeInstanceOf(Uint8Array);
      expect((image.rgbChannel as Uint8Array).length).toBe(embedder.width * embedder.height * 3);
      if (image.alphaChannel !== undefined) {
        expect(image.alphaChannel).toBeInstanceOf(Uint8Array);
        expect((image.alphaChannel as Uint8Array).length).toBe(embedder.width * embedder.height);
      }
      // huge.png is decoded in full by pdf-lib: about 2 s alone, past Vitest's 5 s default under CI's parallel load.
    }, 30_000);
  }
});

/** A function's whole text from its `export async function name` line to the closing brace at column 0, comments left out. */
function body(path: string, name: string): string {
  const text = withoutComments(source(path));
  const start = text.indexOf(`export async function ${name}(`);
  expect(start, `${name} in ${path}`).toBeGreaterThanOrEqual(0);
  const end = text.indexOf('\n}\n', start);
  return text.slice(start, end + 2).replace(/[ \t]+$/gm, '');
}

describe('the private copies (decision 2)', () => {
  it('copies unpack and inflateFrom with their bodies unchanged', () => {
    expect(body('src/engines/png-image.ts', 'unpack')).toBe(body('src/engines/listing-estimate.ts', 'unpack'));
    expect(body('src/engines/png-image.ts', 'inflateFrom')).toBe(body('src/engines/inspect.ts', 'inflateFrom'));
    expect(withoutComments(source('src/engines/png-image.ts'))).toMatch(/const piece = 4096;/);
    expect(withoutComments(source('src/engines/listing-estimate.ts'))).toMatch(/const piece = 4096;/);
  });

  it('runs both unpacks alike: whole, cut short, with junk after, damaged, and past 128 KiB', async () => {
    const big = deflateSync(rows(600, 400, 2, 8, (x, y, c) => (x * y + c) % 256));
    const small = deflateSync(new Uint8Array(1000).fill(3));
    const damaged = new Uint8Array(small);
    damaged[5]! ^= 0xff;
    const inputs: [string, Uint8Array][] = [
      ['whole', small],
      ['past 128 KiB', big],
      ['cut short', big.subarray(0, big.length >> 1)],
      ['junk after', join(small, new Uint8Array([1, 2, 3]))],
      ['damaged', damaged],
    ];
    const outcome = async (unpack: typeof pictureUnpack, data: Uint8Array) => {
      let count = 0;
      try {
        const ended = await unpack(nodeStart, data, (chunk) => ((count += chunk.length), true));
        return { ended, count };
      } catch (error) {
        return { failed: (error as Error).name, count };
      }
    };
    for (const [name, data] of inputs) expect(await outcome(pictureUnpack, data), name).toEqual(await outcome(estimateUnpack, data));
    expect((await outcome(pictureUnpack, big)).count).toBeGreaterThan(128 * 1024);
  });

  it('gives the same decompressor from the same tools', async () => {
    const start = () => new DecompressionStream('deflate');
    const tools = { inflateStream: async () => ({ start }) };
    expect(await pictureInflateFrom(tools)).toBe(await inspectInflateFrom(tools));
    expect(await pictureInflateFrom({})).toBeUndefined();
    expect(await pictureInflateFrom({ inflateStream: async () => ({}) })).toBeUndefined();
  });
});

// fflate as given to the engines, so this file names it.
void fflate;
