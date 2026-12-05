// What PDF.js keeps for a document after a step that passed a bound (add-thumbnail-cap, stage 2 review): PDF.js turns
// many errors into a stand-in (an empty font, a missing picture, no layers) and keeps that stand-in for the document's
// life. A stand-in made from a refused step must never be used by a later drawing, which would then draw or measure a
// page with part of it missing, charged nothing and never refused (Crop PDF cropping off text, a wrong thumbnail).
// Each case: a later page drawn or measured in the same document as a refused one is the same as in a fresh document.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openDocument, type OpenDocument } from '../../src/engines/thumbnail';
import type { EngineTools } from '../../src/engines/types';
import { toolsWith } from './guarded-pdfjs';
import * as bombs from './pdfjs-bombs';
import { box } from './thumbnail-helpers';

const ttf = new Uint8Array(readFileSync(require.resolve('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')));
const mediaBox = '/MediaBox [0 0 600 800]';

async function withDocument<T>(file: Uint8Array, given: EngineTools, step: (doc: OpenDocument) => Promise<T>): Promise<T> {
  const doc = await openDocument(file.slice(), undefined, given);
  try {
    return await step(doc);
  } finally {
    await doc.close();
  }
}

const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

/** Pages sharing one embedded TrueType font dictionary, each drawing a large "H" after `padding[i]` packed spaces. */
async function sharedTrueType(padding: readonly number[]): Promise<Uint8Array> {
  const shared = { font: 0 };
  return bombs.pages(
    padding.map((spaces) => async (pdf: bombs.PdfWriter) => {
      if (!shared.font) {
        const file = pdf.add(bombs.stream('', ttf));
        const descriptor = pdf.add(`<< /Type /FontDescriptor /FontName /X /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 ${file} 0 R >>`);
        shared.font = pdf.add(`<< /Type /Font /Subtype /TrueType /BaseFont /X /FirstChar 72 /LastChar 72 /Widths [722] /FontDescriptor ${descriptor} 0 R >>`);
      }
      const drawing = await bombs.flateStream('', [[bombs.latin1(' '), spaces], [bombs.latin1('BT /F 600 Tf 20 100 Td (H) Tj ET'), 1]]);
      return { page: `${mediaBox} /Contents ${pdf.add(drawing)} 0 R /Resources << /Font << /F ${shared.font} 0 R >> >>` };
    }),
  );
}

/** Pages sharing one Type 3 font whose glyph fills a square after 10,000 `0 0 m`; page i first draws `moves[i]` of them. */
async function sharedType3(moves: readonly number[]): Promise<Uint8Array> {
  const shared = { font: 0 };
  return bombs.pages(
    moves.map((count) => async (pdf: bombs.PdfWriter) => {
      if (!shared.font) {
        const glyph = pdf.add(await bombs.flateStream('', [[bombs.latin1('1000 0 0 0 1000 1000 d1\n'), 1], ...bombs.repeatCount('0 0 m\n', 10000), [bombs.latin1('0 0 1000 1000 re f\n'), 1]]));
        shared.font = pdf.add(`<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /a ${glyph} 0 R >> /Encoding << /Differences [97 /a] >> /FirstChar 97 /LastChar 97 /Widths [1000] >>`);
      }
      const drawing = await bombs.flateStream('', [...bombs.repeatCount('0 0 m\n', count), [bombs.latin1('BT /T 400 Tf 50 100 Td (a) Tj ET'), 1]]);
      return { page: `${mediaBox} /Contents ${pdf.add(drawing)} 0 R /Resources << /Font << /T ${shared.font} 0 R >> >>` };
    }),
  );
}

/** Pages sharing one 600 by 600 black picture whose data unpacks to 360,000 bytes; page i first unpacks `padding[i]` spaces. */
async function sharedPicture(padding: readonly number[]): Promise<Uint8Array> {
  const shared = { image: 0 };
  return bombs.pages(
    padding.map((spaces) => async (pdf: bombs.PdfWriter) => {
      if (!shared.image) shared.image = pdf.add(await bombs.flateStream('/Type /XObject /Subtype /Image /Width 600 /Height 600 /ColorSpace /DeviceGray /BitsPerComponent 8', bombs.repeatTo('\x00', 360000)));
      const drawing = await bombs.flateStream('', [[bombs.latin1(' '), spaces], [bombs.latin1('q 400 0 0 400 100 200 cm /I Do Q'), 1]]);
      return { page: `${mediaBox} /Contents ${pdf.add(drawing)} 0 R /Resources << /XObject << /I ${shared.image} 0 R >> >>` };
    }),
  );
}

/** A page with `k` squares, each a 20 by 20 box drawn in black, one object each. */
function squares(k: number): bombs.PageShape {
  return async (pdf) => {
    const look = pdf.add(bombs.stream('/Type /XObject /Subtype /Form /BBox [0 0 20 20]', '0 g 0 0 20 20 re f'));
    const refs = Array.from({ length: k }, (_, i) => {
      const x = 20 + (i % 25) * 22;
      const y = 20 + Math.floor(i / 25) * 22;
      return `${pdf.add(`<< /Type /Annot /Subtype /Square /Rect [${x} ${y} ${x + 20} ${y + 20}] /AP << /N ${look} 0 R >> >>`)} 0 R`;
    });
    return { page: `${mediaBox} /Annots [${refs.join(' ')}]` };
  };
}

describe('a font refused while it was translated', () => {
  it('is translated again for a later page, which draws with its text (TrueType, render and measure)', async () => {
    // Page 1's drawing unpacks into a 512 KiB buffer before its font, so translating the font (charged about 0.5 MB)
    // passes 1,000,000; page 2 holds only the font. Each alone draws in a fresh document (measured).
    const file = await sharedTrueType([300_000, 0]);
    const given = await toolsWith({ unpacked: 1_000_000 });
    const fresh = await withDocument(file, given, (doc) => doc.render(2, box));
    const freshMeasure = await withDocument(file, given, (doc) => doc.measure(2));
    const blank = await withDocument(await bombs.onePage(bombs.plainPage('1 1 1')), given, (doc) => doc.render(1, box));
    expect(same(fresh, blank)).toBe(false);
    expect(freshMeasure.kind).toBe('box');
    await withDocument(file, given, async (doc) => {
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      expect(same(await doc.render(2, box), fresh)).toBe(true);
    });
    await withDocument(file, given, async (doc) => {
      expect(await doc.measure(1)).toEqual({ kind: 'unsafe' });
      expect(await doc.measure(2)).toEqual(freshMeasure);
    });
  }, 60000);

  it('is refused again for a later page when the font alone passes the bound (TrueType, render and measure)', async () => {
    const file = await sharedTrueType([0, 0]);
    const given = await toolsWith({ unpacked: 200_000 });
    await withDocument(file, given, async (doc) => {
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      await expect(doc.render(2, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 2 });
    });
    await withDocument(file, given, async (doc) => {
      expect(await doc.measure(1)).toEqual({ kind: 'unsafe' });
      expect(await doc.measure(2)).toEqual({ kind: 'unsafe' });
    });
  }, 60000);

  it('is loaded again for a later page, which draws with its glyph (Type 3, render and measure)', async () => {
    // Page 1 reads about 30,000 units before the glyph's 30,000; page 2 only the glyph's.
    const file = await sharedType3([10000, 0]);
    const given = await toolsWith({ readingUnits: 50_000 });
    const fresh = await withDocument(file, given, (doc) => doc.render(2, box));
    const freshMeasure = await withDocument(file, given, (doc) => doc.measure(2));
    expect(freshMeasure.kind).toBe('box');
    await withDocument(file, given, async (doc) => {
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      expect(same(await doc.render(2, box), fresh)).toBe(true);
    });
    await withDocument(file, given, async (doc) => {
      expect(await doc.measure(1)).toEqual({ kind: 'unsafe' });
      expect(await doc.measure(2)).toEqual(freshMeasure);
    });
  }, 60000);

  it('is refused again for a later page when its glyph alone passes the bound (Type 3)', async () => {
    const file = await sharedType3([0, 0]);
    const given = await toolsWith({ readingUnits: 20_000 });
    await withDocument(file, given, async (doc) => {
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      await expect(doc.render(2, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 2 });
      expect(await doc.measure(2)).toEqual({ kind: 'unsafe' });
    });
  }, 60000);
});

describe('a picture whose decoding was refused', () => {
  it('is decoded again on a later page, not kept as missing (PDF.js caches pictures used on two pages or more)', async () => {
    // Page 2 unpacks 800,000 bytes before the picture's 720,000; pages 1 and 3 only the picture.
    const file = await sharedPicture([0, 400_000, 0]);
    const given = await toolsWith({ unpacked: 1_000_000 });
    const fresh = await withDocument(file, given, (doc) => doc.render(3, box));
    const freshMeasure = await withDocument(file, given, (doc) => doc.measure(3));
    expect(freshMeasure.kind).toBe('box');
    await withDocument(file, given, async (doc) => {
      expect(same(await doc.render(1, box), fresh)).toBe(true);
      await expect(doc.render(2, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 2 });
      expect(same(await doc.render(3, box), fresh)).toBe(true);
    });
    await withDocument(file, given, async (doc) => {
      expect(await doc.measure(1)).toEqual(freshMeasure);
      expect(await doc.measure(2)).toEqual({ kind: 'unsafe' });
      expect(await doc.measure(3)).toEqual(freshMeasure);
    });
  }, 60000);
});

describe('a page refused once', () => {
  it('is refused again in the same document, never drawn from what PDF.js kept of it (its annotations)', async () => {
    const file = await bombs.pages([squares(400), bombs.plainPage()]);
    // 400 annotations at 500 units each pass 150,000 part way.
    const given = await toolsWith({ readingUnits: 150_000 });
    await withDocument(file, given, async (doc) => {
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      await expect(doc.draw(1, { scale: 0.2, maxPixels: 1_000_000, format: 'png' })).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
      expect(await doc.measure(1)).toEqual({ kind: 'unsafe' });
      await doc.render(2, box);
    });
    await withDocument(file, given, async (doc) => {
      expect(await doc.measure(1)).toEqual({ kind: 'unsafe' });
      expect(await doc.measure(1)).toEqual({ kind: 'unsafe' });
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
    });
  }, 60000);
});

describe('values PDF.js works out once for the document', () => {
  // A file whose layer is hidden, and whose page 1 holds a 50,000-character string: reading page 1's text passes the
  // bound, and PDF.js is asked for the layers before any new drawing starts.
  async function hiddenLayer(): Promise<Uint8Array> {
    const shared = { group: 0 };
    return bombs.pages([
      async (pdf) => {
        shared.group = pdf.add('<< /Type /OCG /Name (Hidden) >>');
        const drawing = pdf.add(bombs.stream('', `BT /F 12 Tf 10 10 Td (${'a'.repeat(50000)}) Tj ET`));
        return { page: `${mediaBox} /Contents ${drawing} 0 R /Resources << /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>`, catalog: `/OCProperties << /OCGs [${shared.group} 0 R] /D << /OFF [${shared.group} 0 R] >> >>` };
      },
      async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(bombs.stream('', '/OC /L BDC 0 0 1 rg 100 100 400 600 re f EMC'))} 0 R /Resources << /Properties << /L ${shared.group} 0 R >> >>` }),
    ]);
  }

  it('are worked out again after a step passed a bound, not kept from it (the layers)', async () => {
    const file = await hiddenLayer();
    const given = await toolsWith({ readingUnits: 20_000 });
    const pdfjs = (await given.pdfjs!()) as {
      getDocument(options: object): { promise: Promise<PdfjsDoc>; destroy(): Promise<void> };
    };
    type PdfjsDoc = {
      getPage(n: number): Promise<{ getTextContent(): Promise<unknown> }>;
      getOptionalContentConfig(): Promise<{ getOrder(): unknown[] | null; [Symbol.iterator](): Iterator<[string, { visible: boolean }]> }>;
    };
    const task = pdfjs.getDocument({ data: file.slice(), verbosity: 0 });
    try {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      await expect(page.getTextContent()).rejects.toBeTruthy();
      // Asked while the refused step's counts still stand: refused, or the true layers, never "no layers".
      const during = await doc.getOptionalContentConfig().then(
        (config) => config.getOrder(),
        () => 'refused',
      );
      expect(during === 'refused' || (Array.isArray(during) && during.length === 1)).toBe(true);
      // A new page starts new counts: the layers are read and the hidden one is hidden.
      await doc.getPage(2);
      const after = await doc.getOptionalContentConfig();
      expect(after.getOrder()).toHaveLength(1);
      expect([...after].map(([, group]) => group.visible)).toEqual([false]);
    } finally {
      await task.destroy();
    }
  }, 60000);
});

describe('a layer list that itself passes a bound', () => {
  // The catalog's /OCGs is an indirect array of one hidden group and `nulls` nulls; page 2 fills blue inside the hidden
  // layer. PDF.js's page side asks for the layers once a document and keeps its answer, a refusal kept as "no layers".
  async function hiddenLayerList(nulls: number): Promise<Uint8Array> {
    const shared = { group: 0 };
    return bombs.pages([
      async (pdf) => {
        shared.group = pdf.add('<< /Type /OCG /Name (Hidden) >>');
        const list = pdf.add(`[${shared.group} 0 R ${'null '.repeat(nulls)}]`);
        return { page: `${mediaBox} /Contents ${pdf.add(bombs.stream('', '1 0 0 rg 0 0 50 50 re f'))} 0 R`, catalog: `/OCProperties << /OCGs ${list} 0 R /D << /OFF [${shared.group} 0 R] >> >>` };
      },
      async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(bombs.stream('', '/OC /L BDC 0 0 1 rg 0 0 600 800 re f EMC'))} 0 R /Resources << /Properties << /L ${shared.group} 0 R >> >>` }),
    ]);
  }

  it('refuses the opening, so no page is ever drawn with the hidden layer shown', async () => {
    const given = await toolsWith({ readingUnits: 20_000 });
    // Within the bounds, the hidden layer stays hidden: page 2 is blank.
    const blank = await withDocument(await bombs.onePage(bombs.plainPage('1 1 1')), given, (doc) => doc.render(1, box));
    expect(same(await withDocument(await hiddenLayerList(0), given, (doc) => doc.render(2, box)), blank)).toBe(true);
    const failed = await openDocument((await hiddenLayerList(40_000)).slice(), undefined, given).then(
      async (doc) => {
        // Page 1's drawing asks for the layers and is refused; page 2 then reuses what the page side kept.
        await doc.render(1, box).catch(() => {});
        const drawn = await doc.render(2, box).then((bytes) => (same(bytes, blank) ? 'hidden' : 'shown'), (error: unknown) => (error as Error).name);
        await doc.close();
        return drawn;
      },
      (error: unknown) => error,
    );
    expect(failed).toMatchObject({ name: 'PageTooLarge', page: undefined });
  }, 60000);
});
