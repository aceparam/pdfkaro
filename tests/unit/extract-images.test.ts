// Extract images' plain steps (add-extract-images, task 3.1): what each picture becomes from its dictionary alone
// (design decision 4), the work each is charged before its data is read (decision 5), and the drawing scan on crafted
// pages (decision 3), with no qpdf: the objects are written by hand and the raw data handed over by a fake reader.

import { Inflate } from 'fflate';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { ObjectEntry } from '../../src/engines/qpdf-json';
import { eventCost, findDrawn, kindOf, maxEvents, maxSide, pairCost, planCharge, rowCost, stringBytes, WorkCount, type Planned, type ScanPage } from '../../src/engines/tools/extract-images';
import { packWeight, workBudget } from '../../src/widget/budget';
import { OutputTooLarge } from '../../src/widget/zip-limits';

type Dict = Record<string, unknown>;
const none = new Map<string, ObjectEntry>();
const picture = (extra: Dict = {}): Dict => ({ '/Subtype': '/Image', '/Width': 10, '/Height': 4, '/BitsPerComponent': 8, '/ColorSpace': '/DeviceRGB', '/Filter': '/FlateDecode', '/Length': 100, ...extra });
const kind = (dict: Dict, objects: ReadonlyMap<string, ObjectEntry> = none) => kindOf('9 0 R', dict, objects);
const leftAs = (dict: Dict, objects?: ReadonlyMap<string, ObjectEntry>) => {
  const found = kind(dict, objects);
  return 'left' in found ? found.left : found.kind;
};

describe('what each picture becomes (design decision 4)', () => {
  it('takes JPGs in grey, RGB and CMYK at 8 bits, with no /DecodeParms, and inverted only for CMYK', () => {
    expect(leftAs(picture({ '/Filter': '/DCTDecode' }))).toBe('jpeg');
    expect(leftAs(picture({ '/Filter': ['/DCTDecode'], '/ColorSpace': '/DeviceGray' }))).toBe('jpeg');
    expect(kind(picture({ '/Filter': '/DCTDecode', '/ColorSpace': '/DeviceCMYK', '/Decode': [1, 0, 1, 0, 1, 0, 1, 0] }))).toMatchObject({ kind: 'jpeg', colours: 4, inverted: true });
    expect(leftAs(picture({ '/Filter': '/DCTDecode', '/Decode': [1, 0, 1, 0, 1, 0] }))).toBe('kind');
    expect(leftAs(picture({ '/Filter': '/DCTDecode', '/DecodeParms': { '/ColorTransform': 0 } }))).toBe('kind');
    expect(leftAs(picture({ '/Filter': '/DCTDecode', '/BitsPerComponent': 12 }))).toBe('kind');
    expect(leftAs(picture({ '/Filter': '/DCTDecode', '/ImageMask': true, '/BitsPerComponent': 1 }))).toBe('kind');
  });

  it('leaves out every other filter and every chain', () => {
    for (const filter of ['/JPXDecode', '/JBIG2Decode', '/RunLengthDecode', '/LZWDecode', '/ASCII85Decode', '/ASCIIHexDecode', ['/FlateDecode', '/DCTDecode'], ['/ASCII85Decode', '/FlateDecode'], []]) {
      expect(leftAs(picture({ '/Filter': filter })), JSON.stringify(filter)).toBe('kind');
    }
    const unfiltered = picture();
    delete unfiltered['/Filter'];
    expect(leftAs(unfiltered)).toBe('kind');
  });

  it('reads colour spaces: device, calibrated and ICC by /N, and palettes of grey or RGB', () => {
    const objects = new Map<string, ObjectEntry>([
      ['1 0 R', { stream: { dict: { '/N': 1 } } }],
      ['2 0 R', { stream: { dict: { '/N': 3 } } }],
      ['3 0 R', { stream: { dict: { '/N': 4 } } }],
      ['4 0 R', { stream: { dict: { '/Length': 12 } } }],
      ['5 0 R', { value: ['/ICCBased', '2 0 R'] }],
    ]);
    expect(kind(picture({ '/ColorSpace': ['/CalGray', { '/WhitePoint': [1, 1, 1] }] }), objects)).toMatchObject({ shape: { colour: 'grey' } });
    expect(kind(picture({ '/ColorSpace': ['/CalRGB', { '/WhitePoint': [1, 1, 1] }] }), objects)).toMatchObject({ shape: { colour: 'rgb' } });
    expect(kind(picture({ '/ColorSpace': ['/ICCBased', '1 0 R'] }), objects)).toMatchObject({ shape: { colour: 'grey' } });
    expect(kind(picture({ '/ColorSpace': '5 0 R' }), objects)).toMatchObject({ shape: { colour: 'rgb' } });
    // CMYK stored without loss is left out; a CMYK JPG is not.
    expect(leftAs(picture({ '/ColorSpace': ['/ICCBased', '3 0 R'] }), objects)).toBe('kind');
    expect(leftAs(picture({ '/ColorSpace': '/DeviceCMYK' }), objects)).toBe('kind');
    expect(leftAs(picture({ '/ColorSpace': ['/ICCBased', '3 0 R'], '/Filter': '/DCTDecode' }), objects)).toBe('jpeg');
    expect(kind(picture({ '/ColorSpace': ['/Indexed', '/DeviceRGB', 3, 'b:ff000000ff000000ff000000'] }), objects)).toMatchObject({ shape: { colour: 'palette' }, palette: { hival: 3, base: 3 } });
    expect(kind(picture({ '/ColorSpace': ['/Indexed', ['/ICCBased', '1 0 R'], 1, '4 0 R'], '/BitsPerComponent': 1 }), objects)).toMatchObject({ palette: { hival: 1, base: 1, lookup: { stream: '4 0 R' } } });
    // A lookup qpdf wrote as text, such as <FEFF004100420043> (FE FF 00, read as "u:ABC", would give 41 42 43): left out.
    expect(leftAs(picture({ '/ColorSpace': ['/Indexed', '/DeviceRGB', 0, 'u:ABC'] }))).toBe('kind');
    expect(leftAs(picture({ '/ColorSpace': ['/Indexed', '/DeviceGray', 1, 'u:\u0000\u00ff'] }))).toBe('kind');
    for (const space of [
      ['/Separation', '/Spot', '/DeviceCMYK', {}],
      ['/DeviceN', ['/A', '/B'], '/DeviceCMYK', {}],
      ['/Lab', { '/WhitePoint': [1, 1, 1] }],
      '/Pattern',
      ['/Indexed', '/DeviceCMYK', 1, 'b:0000000000000000'],
      ['/Indexed', '/DeviceRGB', 256, 'b:00'],
      ['/Indexed', '/DeviceRGB', 1.5, 'b:00'],
      ['/Indexed', ['/Indexed', '/DeviceRGB', 1, 'b:000000ffffff'], 1, 'b:0001'],
      ['/ICCBased', '4 0 R'],
    ]) {
      expect(leftAs(picture({ '/ColorSpace': space }), objects), JSON.stringify(space)).toBe('kind');
    }
  });

  it('takes the bit depths PNG can hold for each kind, and no other', () => {
    for (const bits of [1, 2, 4, 8, 16]) expect(leftAs(picture({ '/ColorSpace': '/DeviceGray', '/BitsPerComponent': bits }))).toBe('png-rows');
    for (const bits of [8, 16]) expect(leftAs(picture({ '/BitsPerComponent': bits }))).toBe('png-rows');
    for (const bits of [1, 2, 4]) expect(leftAs(picture({ '/BitsPerComponent': bits }))).toBe('kind');
    const palette = ['/Indexed', '/DeviceGray', 1, 'b:00ff'];
    for (const bits of [1, 2, 4, 8]) expect(leftAs(picture({ '/ColorSpace': palette, '/BitsPerComponent': bits }))).toBe('png-rows');
    expect(leftAs(picture({ '/ColorSpace': palette, '/BitsPerComponent': 16 }))).toBe('kind');
    expect(leftAs(picture({ '/BitsPerComponent': 3 }))).toBe('kind');
  });

  it('applies an inverting /Decode, leaves out any other, and never inverts a palette', () => {
    expect(kind(picture({ '/Decode': [1, 0, 1, 0, 1, 0] }))).toMatchObject({ kind: 'png-rows', invert: true });
    expect(kind(picture({ '/Decode': [0, 1, 0, 1, 0, 1] }))).toMatchObject({ kind: 'png-rows', invert: false });
    expect(leftAs(picture({ '/Decode': [1, 0, 0, 1, 1, 0] }))).toBe('kind');
    expect(leftAs(picture({ '/Decode': [0, 0.5, 0, 1, 0, 1] }))).toBe('kind');
    expect(leftAs(picture({ '/Decode': [1, 0] }))).toBe('kind');
    const palette = ['/Indexed', '/DeviceGray', 1, 'b:00ff'];
    expect(leftAs(picture({ '/ColorSpace': palette, '/BitsPerComponent': 4, '/Decode': [0, 15] }))).toBe('png-rows');
    expect(leftAs(picture({ '/ColorSpace': palette, '/BitsPerComponent': 4, '/Decode': [15, 0] }))).toBe('kind');
    expect(leftAs(picture({ '/ColorSpace': palette, '/BitsPerComponent': 4, '/Decode': [0, 1] }))).toBe('kind');
  });

  it('stores PNG-style rows as they are only with a matching PNG predictor and no inversion', () => {
    const parms = { '/Predictor': 15, '/Colors': 3, '/Columns': 10 };
    expect(leftAs(picture({ '/DecodeParms': parms }))).toBe('png-stored');
    expect(leftAs(picture({ '/DecodeParms': [{ ...parms, '/Predictor': 10, '/BitsPerComponent': 8 }] }))).toBe('png-stored');
    expect(kind(picture({ '/DecodeParms': parms, '/Decode': [1, 0, 1, 0, 1, 0] }))).toMatchObject({ kind: 'png-rows', predicted: true, invert: true });
    expect(kind(picture({ '/DecodeParms': { '/Predictor': 1 } }))).toMatchObject({ kind: 'png-rows', predicted: false });
    expect(leftAs(picture({ '/DecodeParms': { ...parms, '/Columns': 9 } }))).toBe('kind');
    expect(leftAs(picture({ '/DecodeParms': { ...parms, '/Colors': 1 } }))).toBe('kind');
    expect(leftAs(picture({ '/DecodeParms': { ...parms, '/BitsPerComponent': 16 } }))).toBe('kind');
    expect(leftAs(picture({ '/DecodeParms': { '/Predictor': 2, '/Colors': 3, '/Columns': 10 } }))).toBe('kind');
    expect(leftAs(picture({ '/DecodeParms': { ...parms, '/EarlyChange': 0 } }))).toBe('kind');
    expect(leftAs(picture({ '/DecodeParms': [parms, parms] }))).toBe('kind');
  });

  it('reads fax parameters: /K for the coding, /Columns equal to the width, /Rows absent or the height, never byte-aligned', () => {
    const fax = (parms: Dict, extra: Dict = {}) => picture({ '/Filter': '/CCITTFaxDecode', '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 1, '/DecodeParms': { '/Columns': 10, ...parms }, ...extra });
    expect(kind(fax({ '/K': -1 }))).toMatchObject({ kind: 'fax', mode: { kind: 't6' }, blackIs1: false, endOfBlock: true });
    expect(kind(fax({}))).toMatchObject({ kind: 'fax', mode: { kind: 't4' } });
    expect(kind(fax({ '/K': 4, '/BlackIs1': true, '/EndOfBlock': false, '/Rows': 4 }))).toMatchObject({ mode: { kind: 't4', twoD: true }, blackIs1: true, endOfBlock: false });
    expect(kind(fax({ '/K': -1 }, { '/Decode': [1, 0] }))).toMatchObject({ kind: 'fax', invert: true });
    expect(kind(fax({ '/K': -1 }, { '/ImageMask': true, '/ColorSpace': undefined }))).toMatchObject({ kind: 'fax' });
    expect(leftAs(fax({ '/Columns': 9 }))).toBe('kind');
    expect(leftAs(fax({ '/Rows': 5 }))).toBe('kind');
    expect(leftAs(fax({ '/EncodedByteAlign': true }))).toBe('kind');
    expect(leftAs(fax({ '/Unknown': 1 }))).toBe('kind');
    expect(leftAs(fax({ '/K': 0.5 }))).toBe('kind');
    expect(leftAs(fax({}, { '/BitsPerComponent': 8 }))).toBe('kind');
    expect(leftAs(fax({}, { '/ColorSpace': '/DeviceRGB' }))).toBe('kind');
    // The default /Columns is 1728.
    const wide = picture({ '/Filter': '/CCITTFaxDecode', '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 1, '/Width': 1728 });
    expect(leftAs(wide)).toBe('fax');
  });

  it('takes image masks as one-bit grey, inverted for /Decode [1 0]', () => {
    const mask = { '/Subtype': '/Image', '/Width': 8, '/Height': 8, '/ImageMask': true, '/Filter': '/FlateDecode', '/Length': 10 };
    expect(kind(mask)).toMatchObject({ kind: 'png-rows', shape: { colour: 'grey', depth: 1 }, invert: false });
    expect(kind({ ...mask, '/BitsPerComponent': 1, '/Decode': [1, 0] })).toMatchObject({ invert: true });
    expect(leftAs({ ...mask, '/BitsPerComponent': 8 })).toBe('kind');
  });

  it('leaves out pictures over 65,535 pixels a side or 100 million pixels as very large, before anything else', () => {
    expect(maxSide).toBe(65_535);
    expect(leftAs(picture({ '/Width': 65_535, '/Height': 1 }))).toBe('png-rows');
    expect(leftAs(picture({ '/Width': 65_536, '/Height': 1 }))).toBe('large');
    expect(leftAs(picture({ '/Width': 1, '/Height': 65_536, '/Filter': '/JPXDecode' }))).toBe('large');
    expect(leftAs(picture({ '/Width': 10_000, '/Height': 10_000 }))).toBe('png-rows');
    expect(leftAs(picture({ '/Width': 10_000, '/Height': 10_001 }))).toBe('large');
    expect(leftAs(picture({ '/Width': 12_000, '/Height': 9_000 }))).toBe('large');
    // 100,000,000 and 100,000,001 pixels.
    expect(leftAs(picture({ '/Width': 40_000, '/Height': 2_500, '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 1 }))).toBe('png-rows');
    expect(leftAs(picture({ '/Width': 1, '/Height': 100_000_001 }))).toBe('large');
    expect(leftAs(picture({ '/Width': 0 }))).toBe('kind');
    expect(leftAs(picture({ '/Width': 2.5 }))).toBe('kind');
  });
});

describe('qpdf JSON strings as bytes', () => {
  it('reads b: hex exactly and never takes u: text as bytes', () => {
    expect([...stringBytes('b:00ff7f')!]).toEqual([0, 255, 127]);
    // qpdf writes <FEFF004100420043> and (ABC) both as "u:ABC": the text is not the bytes.
    expect(stringBytes('u:ABC')).toBeUndefined();
    expect(stringBytes('u:AB\u0001')).toBeUndefined();
    expect(stringBytes('u:é')).toBeUndefined();
    expect(stringBytes('b:0')).toBeUndefined();
    expect(stringBytes(5)).toBeUndefined();
  });
});

describe('the work charged before any picture data (design decision 5)', () => {
  const planned = (dict: Dict) => kind(dict) as Planned;
  it('charges a stored picture as if it fell back: unpacked twice and packed once, plus a cost for every row', () => {
    // With what the PNG writer packs at packWeight a byte (bound-fflate-packing).
    const stored = planned(picture({ '/DecodeParms': { '/Predictor': 15, '/Colors': 3, '/Columns': 10 } }));
    expect(planCharge(stored)).toBe((3 + packWeight) * 31 * 4 + rowCost * 4);
    const rows = planned(picture());
    expect(planCharge(rows)).toBe((2 + packWeight) * 31 * 4 + rowCost * 4);
    const grey1 = planned(picture({ '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 1, '/Width': 9 }));
    expect(planCharge(grey1)).toBe((2 + packWeight) * 3 * 4 + rowCost * 4);
  });

  it('charges a fax picture its rows decoded and packed and its stated length, and a JPG its stated length', () => {
    const fax = planned(picture({ '/Filter': '/CCITTFaxDecode', '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 1, '/Width': 1, '/Height': 65_535, '/DecodeParms': { '/Columns': 1, '/K': -1 }, '/Length': 0 }));
    expect(planCharge(fax)).toBe((2 + packWeight) * 2 * 65_535 + rowCost * 65_535);
    expect(planCharge(planned(picture({ '/Filter': '/DCTDecode', '/Length': 1234 })))).toBe(1234);
  });

  it('counts work once and never gives it back, stopping with OutputTooLarge with no limit past the budget', () => {
    const work = new WorkCount(10);
    work.spend(10);
    expect(() => work.spend(1)).toThrow(OutputTooLarge);
    try {
      new WorkCount(0).spend(1);
    } catch (error) {
      expect((error as OutputTooLarge).limit).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------
// The drawing scan on crafted pages.

/** A file of hand-written objects: drawing streams by their text, pictures and forms by their dictionaries. */
function crafted() {
  const objects = new Map<string, ObjectEntry>();
  const raws = new Map<string, Uint8Array>();
  let next = 1;
  const add = (entry: ObjectEntry, raw?: Uint8Array) => {
    const id = `${next++} 0 R`;
    objects.set(id, entry);
    if (raw) raws.set(id, raw);
    return id;
  };
  const drawing = (text: string, dict: Dict = {}) => {
    const raw = new Uint8Array(deflateSync(Buffer.from(text, 'latin1')));
    return add({ stream: { dict: { '/Filter': '/FlateDecode', '/Length': raw.length, ...dict } } }, raw);
  };
  const image = (extra: Dict = {}) => add({ stream: { dict: picture(extra) } }, new Uint8Array(4));
  const form = (text: string, xobjects?: Dict) => drawing(text, { '/Subtype': '/Form', '/BBox': [0, 0, 1, 1], ...(xobjects ? { '/Resources': { '/XObject': xobjects } } : {}) });
  const asked: string[][] = [];
  async function* readRaw(batches: string[][]) {
    for (const batch of batches) {
      asked.push(batch);
      yield new Map(batch.filter((id) => raws.has(id)).map((id) => [id, raws.get(id)!]));
    }
  }
  return { objects, raws, add, drawing, image, form, readRaw, asked };
}

const scan = async (file: ReturnType<typeof crafted>, pages: ScanPage[], work = new WorkCount(2 ** 40), limits = { maxPairs: 1_000_000, maxRounds: 32, batchIds: 2000 }) =>
  findDrawn(pages, file.objects, file.readRaw, Inflate, work, limits);

describe('the drawing scan (design decision 3)', () => {
  it('gives pictures in the order first drawn, each once, and leaves out one a page lists but never draws', async () => {
    const file = crafted();
    const a = file.image();
    const b = file.image();
    const never = file.image();
    const xobjects = { '/A': a, '/B': b, '/Never': never };
    const content = file.drawing('q /B Do Q q /A Do Q /B Do');
    const { pictures, stats } = await scan(file, [{ contents: [content], xobjects }]);
    expect(pictures).toEqual([b, a]);
    expect(stats.unresolved).toBe(0);
    expect(Object.values(stats.fallbacks).every((count) => count === 0)).toBe(true);
  });

  it('gives a picture inside a form at its drawer’s place, in page order, once over many pages', async () => {
    const file = crafted();
    const [p1, p2, p3] = [file.image(), file.image(), file.image()];
    const form = file.form('/Inner Do', { '/Inner': p2 });
    const xobjects = { '/P1': p1, '/F': form, '/P3': p3 };
    const first = file.drawing('/P1 Do /F Do /P3 Do');
    const later = file.drawing('/P3 Do /F Do');
    const pages = [{ contents: [first], xobjects }, ...Array.from({ length: 50 }, () => ({ contents: [later], xobjects }))];
    const { pictures, stats } = await scan(file, pages);
    expect(pictures).toEqual([p1, p2, p3]);
    // Two page streams and one form, each with the same /XObject dictionary or the form's own: three pairs.
    expect(stats.pairs).toBe(3);
  });

  it('reads a form without resources with its drawer’s, each pair once, and ends a form loop', async () => {
    const file = crafted();
    const [left, right] = [file.image(), file.image()];
    const formA = file.drawing('', { '/Subtype': '/Form' });
    const formB = file.drawing('/Pic Do /A Do', { '/Subtype': '/Form' });
    file.raws.set(formA, new Uint8Array(deflateSync(Buffer.from('/B Do'))));
    (file.objects.get(formA) as { stream: { dict: Dict } }).stream.dict['/Length'] = file.raws.get(formA)!.length;
    const page1 = { '/A': formA, '/B': formB, '/Pic': left };
    const page2 = { '/A': formA, '/B': formB, '/Pic': right };
    const { pictures, stats } = await scan(file, [
      { contents: [file.drawing('/A Do')], xobjects: page1 },
      { contents: [file.drawing('/A Do')], xobjects: page2 },
    ]);
    expect(pictures).toEqual([left, right]);
    // Each page stream, and each form with each page's /XObject dictionary.
    expect(stats.pairs).toBe(6);
    expect(stats.rounds).toBe(3);
  });

  it('charges every pair its stream’s decoded bytes and the fixed cost, even where one decode serves several pairs', async () => {
    const file = crafted();
    const text = '/X Do '.repeat(100);
    const shared = file.drawing(text);
    const work = new WorkCount(2 ** 40);
    const pages = [1, 2, 3].map(() => ({ contents: [shared], xobjects: { '/X': file.image() } }));
    const { pictures } = await scan(file, pages, work);
    expect(pictures).toHaveLength(3);
    // Each pair also pays for the one name it resolves.
    expect(work.used).toBe(3 * text.length + 3 * pairCost + 3 * eventCost);
    // One stream read once, in one batch.
    expect(file.asked).toEqual([[shared]]);
  });

  it('stops with OutputTooLarge once the drawing passes the work count', async () => {
    const file = crafted();
    const shared = file.drawing('/X Do '.repeat(1000));
    const pages = Array.from({ length: 10 }, () => ({ contents: [shared], xobjects: { '/X': file.image() } }));
    await expect(scan(file, pages, new WorkCount(5 * (6000 + pairCost)))).rejects.toThrow(OutputTooLarge);
  });

  it('falls back to the resource list, in name order, for a stream in doubt, one it cannot decode and an unknown name', async () => {
    for (const [content, reason] of [
      ['/B Do 1 0 0 1 0 0 foo', 'doubt'],
      ['/B Do /Missing Do', 'unknown-name'],
      ['/B Do (unclosed', 'doubt'],
    ] as const) {
      const file = crafted();
      const [a, b] = [file.image(), file.image()];
      const { pictures, stats } = await scan(file, [{ contents: [file.drawing(content)], xobjects: { '/B': b, '/A': a } }]);
      expect(pictures, content).toEqual([a, b]);
      expect(stats.fallbacks[reason], content).toBe(1);
    }
    const file = crafted();
    const [a, b] = [file.image(), file.image()];
    const lzw = file.add({ stream: { dict: { '/Filter': '/LZWDecode', '/Length': 3 } } }, new Uint8Array([0x80, 0x0b, 0x60]));
    const { pictures, stats } = await scan(file, [{ contents: [lzw], xobjects: { '/B': b, '/A': a } }]);
    expect(pictures).toEqual([a, b]);
    expect(stats.fallbacks['not-decoded']).toBe(1);
  });

  it('charges a stream whose raw data arrives but cannot be decoded its raw bytes, once however many pairs read it (stage 2)', async () => {
    const file = crafted();
    const raw = new Uint8Array(5000);
    const lzw = file.add({ stream: { dict: { '/Filter': '/LZWDecode', '/Length': raw.length } } }, raw);
    const pages = [1, 2, 3].map(() => ({ contents: [lzw], xobjects: { '/A': file.image() } }));
    const work = new WorkCount(2 ** 40);
    const { stats } = await scan(file, pages, work);
    expect(stats.fallbacks['not-decoded']).toBe(3);
    expect(work.used).toBe(3 * pairCost + raw.length);
  });

  it('counts a Do name the resources do not hold as unresolved, and falls back for that drawing only', async () => {
    const file = crafted();
    const [a, b, c] = [file.image(), file.image(), file.image()];
    const { pictures, stats } = await scan(file, [
      { contents: [file.drawing('/Im Do /Fm Do')], xobjects: { '/Im-1': a } },
      { contents: [file.drawing('/C Do')], xobjects: { '/C': c, '/Unused': b } },
    ]);
    expect(stats.unresolved).toBe(2);
    expect(stats.fallbacks['unknown-name']).toBe(1);
    expect(pictures).toEqual([a, c]);
  });

  it('follows forms 32 deep by drawing, and finds deeper ones from their resource lists', async () => {
    const file = crafted();
    const deepest = file.image();
    const spare = file.image();
    let inner = file.form('/P Do', { '/P': deepest, '/S': spare });
    for (let level = 0; level < 33; level++) inner = file.form('/F Do', { '/F': inner });
    const { pictures, stats } = await scan(file, [{ contents: [file.drawing('/F Do')], xobjects: { '/F': inner } }]);
    expect(stats.fallbacks['too-deep']).toBe(1);
    // Found from the deepest form's list: both pictures it lists.
    expect(pictures).toEqual([deepest, spare]);
    const shallow = crafted();
    const only = shallow.image();
    let form = shallow.form('/P Do', { '/P': only, '/S': shallow.image() });
    for (let level = 0; level < 31; level++) form = shallow.form('/F Do', { '/F': form });
    const found = await scan(shallow, [{ contents: [shallow.drawing('/F Do')], xobjects: { '/F': form } }]);
    expect(found.stats.fallbacks['too-deep']).toBe(0);
    expect(found.pictures).toEqual([only]);
  });

  it('reads at most maxPairs pairs and finds the rest from their resource lists', async () => {
    const file = crafted();
    const shared = file.drawing('/X Do');
    const pages = [1, 2, 3].map(() => ({ contents: [shared], xobjects: { '/X': file.image(), '/Y': file.image() } }));
    const { pictures, stats } = await scan(file, pages, undefined, { maxPairs: 1, maxRounds: 32, batchIds: 2000 });
    expect(stats.pairs).toBe(1);
    expect(stats.fallbacks['too-many']).toBe(2);
    expect(pictures).toHaveLength(1 + 2 * 2);
  });

  it('charges every name a pair resolves, and finds a pair from its resource list once the names stored would pass the limit', async () => {
    const file = crafted();
    const names = Array.from({ length: 10 }, (_, index) => `/N${index}`);
    const shared = file.drawing(names.map((name) => `${name} Do`).join(' '));
    const pages = [1, 2, 3].map(() => ({ contents: [shared], xobjects: Object.fromEntries(names.map((name) => [name, file.image()])) }));
    const work = new WorkCount(2 ** 40);
    const { pictures, stats } = await findDrawn(pages, file.objects, file.readRaw, Inflate, work, { maxPairs: 1_000_000, maxRounds: 32, batchIds: 2000, maxEvents: 25 });
    // Two pairs store their ten names each; the third would pass 25 and is found from its resource list.
    expect(stats.events).toBe(20);
    expect(stats.fallbacks['too-many']).toBe(1);
    expect(pictures).toHaveLength(30);
    const decoded = names.map((name) => `${name} Do`).join(' ').length;
    expect(work.used).toBe(3 * decoded + 3 * pairCost + 20 * eventCost);
  });

  it('stops holding a stream’s names once they would pass the room left, and finds its pairs from their resource lists (round 2 stage 2)', async () => {
    const file = crafted();
    const names = Array.from({ length: 100 }, (_, index) => `/N${index}`);
    const big = file.drawing(names.map((name) => `${name} Do`).join(' '));
    const small = file.drawing('/N0 Do /N1 Do /N2 Do /N3 Do /N4 Do');
    const xobjects = () => Object.fromEntries(names.map((name) => [name, file.image()]));
    const pages = [
      { contents: [small], xobjects: xobjects() },
      { contents: [big], xobjects: xobjects() },
    ];
    const { pictures, stats } = await findDrawn(pages, file.objects, file.readRaw, Inflate, new WorkCount(2 ** 40), { maxPairs: 1_000_000, maxRounds: 32, batchIds: 2000, maxEvents: 25 });
    // The small stream stores its five names; the large one stops on its 21st new name, holding the 20 left.
    expect(stats.events).toBe(5);
    expect(stats.heldNames).toBe(20);
    expect(stats.fallbacks['too-many']).toBe(1);
    expect(stats.fallbacks.doubt).toBe(0);
    // The first page draws five; the second is found from its resource list, all 100.
    expect(pictures).toHaveLength(5 + 100);
  });

  it('keeps names × pairs bounded: 40 streams of 20,000 names with 100 /XObject dictionaries fall back quickly (stage 2)', async () => {
    // The reviewer's crafted case: 4,000 pairs of 20,000 names each would store 80 million names (1.31 GB, 36 s).
    const file = crafted();
    const count = 20_000;
    const listed: Dict = {};
    for (let index = 0; index < count; index++) listed[`/n${index}`] = file.add({ stream: { dict: { '/Subtype': '/Image' } } });
    const text = Array.from({ length: count }, (_, index) => `/n${index} Do`).join('\n') + '\n';
    const streams = Array.from({ length: 40 }, () => file.drawing(text));
    const pages = Array.from({ length: 100 }, () => ({ contents: streams, xobjects: { ...listed } }));
    const work = new WorkCount(workBudget);
    const started = performance.now();
    const { pictures, stats } = await findDrawn(pages, file.objects, file.readRaw, Inflate, work);
    expect(performance.now() - started).toBeLessThan(15_000);
    expect(stats.pairs).toBe(4000);
    expect(stats.events).toBeLessThanOrEqual(maxEvents);
    expect(stats.fallbacks['too-many']).toBe(4000 - maxEvents / count);
    expect(pictures).toHaveLength(count);
    expect(work.used).toBeLessThan(workBudget);
  }, 60_000);

  it('walks a resource list once per /XObject dictionary, forms listed there by their own resources, in linear time', async () => {
    const file = crafted();
    const shared: Dict = {};
    for (let index = 0; index < 1000; index++) shared[`/P${String(index).padStart(4, '0')}`] = index % 2 ? file.image() : file.form('', { '/Q': file.image() });
    // A form that lists the shared dictionary again: a loop through resources.
    shared['/Loop'] = file.form('', shared);
    const doubt = file.drawing('foo');
    const pages = Array.from({ length: 20_000 }, () => ({ contents: [doubt], xobjects: shared }));
    const started = performance.now();
    const { pictures, stats } = await scan(file, pages);
    expect(performance.now() - started).toBeLessThan(5000);
    expect(stats.pairs).toBe(1);
    expect(pictures).toHaveLength(1000);
  });

  it('does not follow masks, stored thumbnails, patterns, annotation appearances or inline pictures', async () => {
    const file = crafted();
    const mask = file.image({ '/ColorSpace': '/DeviceGray' });
    const pic = file.image({ '/SMask': mask, '/Mask': mask });
    const patterned = file.image();
    const pattern = file.drawing('/Inside Do', { '/PatternType': 1, '/Resources': { '/XObject': { '/Inside': patterned } } });
    const content = file.drawing('/Pic Do BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI /Pat scn');
    const xobjects = { '/Pic': pic };
    void pattern;
    const { pictures } = await scan(file, [{ contents: [content], xobjects }]);
    expect(pictures).toEqual([pic]);
  });

  it('reads a page’s several content streams, each at its place, and a stream qpdf gave no data for falls back', async () => {
    const file = crafted();
    const [a, b] = [file.image(), file.image()];
    const first = file.drawing('/B Do ');
    const missing = file.add({ stream: { dict: { '/Filter': '/FlateDecode', '/Length': 10 } } });
    const { pictures, stats } = await scan(file, [{ contents: [first, missing], xobjects: { '/A': a, '/B': b } }]);
    expect(stats.fallbacks['not-read']).toBe(1);
    expect(pictures).toEqual([b, a]);
  });
});
