// Shared by the filter check's tests (fix-filter-chains): one-page PDFs whose drawing stream has a chosen dictionary and
// data, the crafted shapes the design measured, and listings built by hand for the rules one by one.

import { deflateSync } from 'node:zlib';
import type { Dict, Dictionaries, ObjectEntry } from '../../src/engines/qpdf-dicts';
import { writePdf, type Objects } from './page-tree-helpers';

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

/**
 * A one-page file: 1 the catalog, 2 the root, 3 the page, 4 its drawing with `dict` (its own keys, `/Length` added) and
 * `data`, then `extra` objects from 5 on.
 */
export function streamFile(dict: string, data: Uint8Array, extra: string[] = []): Uint8Array {
  const objects: Objects = new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'],
    [4, `<< ${dict} /Length ${data.length} >>\nstream\n${latin1(data)}\nendstream`],
  ]);
  extra.forEach((body, index) => objects.set(5 + index, body));
  return writePdf(objects);
}

let zerosOnce: { one: Buffer; two: Buffer } | undefined;
/** 256 MiB of zeros under one Flate layer (about 255 KB) and under two (about 500 bytes). */
export function layeredZeros(): { one: Buffer; two: Buffer } {
  if (!zerosOnce) {
    const one = deflateSync(Buffer.alloc(256 * 1024 * 1024), { level: 9 });
    zerosOnce = { one, two: deflateSync(one, { level: 9 }) };
  }
  return zerosOnce;
}

const huge = '<< /Predictor 12 /Columns 500000000 >>';
const small = new Uint8Array(deflateSync(Buffer.alloc(10)));

/** The crafted shapes of the design's measurement table that the rules turn away, each a small file. */
export function craftedShapes(): { name: string; bytes: Uint8Array }[] {
  const { two } = layeredZeros();
  const runs = Buffer.alloc(4 * 1024 * 1024);
  for (let index = 0; index < runs.length; index += 2) runs[index] = 129;
  return [
    { name: 'two Flate layers', bytes: streamFile('/Filter [/FlateDecode /FlateDecode]', two) },
    { name: 'two short Flate layers', bytes: streamFile('/Filter [/Fl /Fl]', two) },
    { name: 'Flate over RunLength', bytes: streamFile('/Filter [/FlateDecode /RunLengthDecode]', new Uint8Array(deflateSync(runs, { level: 9 }))) },
    { name: 'a huge row under a Flate name', bytes: streamFile(`/Filter /FlateDecode /DecodeParms ${huge}`, small) },
    { name: 'a huge row under a one-item array', bytes: streamFile(`/Filter [/FlateDecode] /DecodeParms [${huge}]`, small) },
    { name: 'a name with a parameters array', bytes: streamFile(`/Filter /FlateDecode /DecodeParms [${huge}]`, small) },
    { name: 'an array with a parameters dictionary', bytes: streamFile(`/Filter [/FlateDecode] /DecodeParms ${huge}`, small) },
    { name: 'a huge row after a hex step', bytes: streamFile(`/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [null ${huge}]`, new TextEncoder().encode(`${Buffer.from(small).toString('hex')}>`)) },
    { name: 'LZW with a TIFF predictor', bytes: streamFile('/Filter /LZWDecode /DecodeParms << /Predictor 2 /Columns 500000000 >>', Uint8Array.of(0x80, 0x0b, 0x60, 0x50, 0x22, 0x0c, 0x0c, 0x85, 0x01)) },
    { name: 'many colours', bytes: streamFile('/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 5000000 /Colors 100 /BitsPerComponent 16 >>', small) },
    { name: 'an indirect filter array', bytes: streamFile('/Filter 5 0 R', two, ['[/FlateDecode 6 0 R]', '/FlateDecode']) },
  ];
}

/** An ordinary file of the same shape: one Flate step over the same zeros (about 255 KB), for timing references. */
export const ordinaryShape = () => streamFile('/Filter /FlateDecode', layeredZeros().one);

/** A listing built by hand: `streams` are stream dictionaries (objects 1 on), `values` other objects by number. */
export function listingOf(streams: Dict[], values: Record<number, unknown> = {}): Dictionaries {
  const objects = new Map<string, ObjectEntry>();
  streams.forEach((dict, index) => objects.set(`${index + 1} 0 R`, { stream: { dict } }));
  for (const [number, value] of Object.entries(values)) objects.set(`${number} 0 R`, { value });
  return { max: objects.size, objects, trailer: null };
}
