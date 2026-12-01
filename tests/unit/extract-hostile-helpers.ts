// Shared by Extract images' hostile-file tests and the measurements by hand (add-extract-images, task 3.3): PDFs written
// byte by byte with chosen pictures and forms, each small to write however much work it describes.

import { deflateSync } from 'node:zlib';
import { rawPdf, streamObject } from './target-helpers';

/** A picture: its dictionary's entries besides /Type, /Subtype and /Length, and its data. */
export type Picture = { entries: string; data: Uint8Array | Buffer };

/**
 * A one-page PDF drawing each picture once, in order, by its own name (`/I0 Do`, `/I1 Do`, …). Objects: 1 catalog,
 * 2 pages, 3 page, 4 contents, then the pictures. `count` pictures come from `make(index)`, so a file of 65,536
 * pictures is written without holding 65,536 descriptions first.
 */
export function drawingPdf(count: number, make: (index: number) => Picture): Uint8Array {
  const names: string[] = [];
  const draws: string[] = [];
  const pictures: Buffer[] = [];
  for (let index = 0; index < count; index++) {
    const picture = make(index);
    names.push(`/I${index} ${5 + index} 0 R`);
    draws.push(`/I${index} Do`);
    pictures.push(streamObject(`/Type /XObject /Subtype /Image ${picture.entries}`, picture.data));
  }
  return rawPdf([
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /XObject << ${names.join(' ')} >> >> /Contents 4 0 R >>`),
    streamObject('', Buffer.from(`q 100 0 0 100 0 0 cm\n${draws.join('\n')}\nQ`, 'latin1')),
    ...pictures,
  ]);
}

/** A fax picture 1 wide and 65,535 tall with no data: every row white, decoded and packed. */
export const tallFax: Picture = { entries: '/Width 1 /Height 65535 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 1 >>', data: new Uint8Array(0) };

/** A grey picture 1 wide and 65,535 tall, Flate with no predictor: every row unpacked and packed again. */
export const tallRows: Picture = { entries: '/Width 1 /Height 65535 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', data: deflateSync(Buffer.alloc(65_535)) };

/** A grey 8-bit Flate picture of these rows, no predictor. */
export const greyRows = (width: number, height: number, rows: Uint8Array | Buffer, level = 6): Picture => ({
  entries: `/Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,
  data: deflateSync(rows, { level }),
});

/** A picture whose dictionary describes far more than its data holds: RGB, 16 bits, Flate, 65,535 by 1,525. */
export const describedLarge: Picture = { entries: '/Width 65535 /Height 1525 /ColorSpace /DeviceRGB /BitsPerComponent 16 /Filter /FlateDecode', data: deflateSync(Buffer.alloc(16)) };

/**
 * `pages` pages, each with its own resources dictionary whose /XObject is one shared dictionary of `forms` forms and
 * `pictures` pictures; every page draws every name from one shared content stream, and each form draws one picture.
 * With `listed: false` the pictures are named only in the forms' own resources, not in the shared dictionary (qpdf's
 * page listing names every picture a page's /XObject holds, once a page).
 */
export function sharedXObjectPdf(pages: number, forms: number, pictures: number, { listed = true } = {}): Uint8Array {
  // 1 catalog, 2 pages, 3 contents, 4 the shared /XObject dictionary, then pictures, forms and pages.
  const objects: Buffer[] = [];
  const firstPicture = 5;
  const firstForm = firstPicture + pictures;
  const firstPage = firstForm + forms;
  const entries: string[] = [];
  const draws: string[] = [];
  for (let index = 0; index < pictures && listed; index++) {
    entries.push(`/P${index} ${firstPicture + index} 0 R`);
    draws.push(`/P${index} Do`);
  }
  for (let index = 0; index < forms; index++) {
    entries.push(`/F${index} ${firstForm + index} 0 R`);
    draws.push(`/F${index} Do`);
  }
  objects.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'));
  objects.push(Buffer.from(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, index) => `${firstPage + index} 0 R`).join(' ')}] /Count ${pages} >>`));
  objects.push(streamObject('', Buffer.from(draws.join('\n'), 'latin1')));
  objects.push(Buffer.from(`<< ${entries.join(' ')} >>`));
  for (let index = 0; index < pictures; index++) objects.push(streamObject('/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', Buffer.of(index & 0xff)));
  for (let index = 0; index < forms; index++) {
    objects.push(streamObject(`/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /P ${firstPicture + (index % Math.max(1, pictures))} 0 R >> >>`, Buffer.from('/P Do', 'latin1')));
  }
  for (let index = 0; index < pages; index++) objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources << /XObject 4 0 R >> /Contents 3 0 R >>`));
  return rawPdf(objects);
}

/**
 * `pages` pages, each with its own /XObject dictionary naming the same `forms` resource-less forms and one picture;
 * each form draws the next (the last draws the picture), so every page makes `forms` pairs of its own, `depth` rounds
 * deep at most (forms are chained in runs of `depth`).
 */
export function resourcelessFormsPdf(pages: number, forms: number, depth: number): Uint8Array {
  // 1 catalog, 2 pages, 3 picture, then forms, then for each page its /XObject dictionary, contents and page.
  const objects: Buffer[] = [];
  const firstForm = 4;
  const firstPage = firstForm + forms;
  objects.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'));
  objects.push(Buffer.from(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, index) => `${firstPage + 3 * index + 2} 0 R`).join(' ')}] /Count ${pages} >>`));
  objects.push(streamObject('/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', Buffer.of(0)));
  for (let index = 0; index < forms; index++) {
    const last = (index + 1) % depth === 0 || index === forms - 1;
    objects.push(streamObject('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', Buffer.from(last ? '/Pic Do' : `/F${index + 1} Do`, 'latin1')));
  }
  const names = Array.from({ length: forms }, (_, index) => `/F${index} ${firstForm + index} 0 R`).join(' ');
  const draws = Array.from({ length: Math.ceil(forms / depth) }, (_, run) => `/F${run * depth} Do`).join('\n');
  for (let index = 0; index < pages; index++) {
    const at = firstPage + 3 * index;
    objects.push(Buffer.from(`<< ${names} /Pic 3 0 R >>`));
    objects.push(streamObject('', Buffer.from(`${draws}\n% page ${index}`, 'latin1')));
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources << /XObject ${at} 0 R >> /Contents ${at + 1} 0 R >>`));
  }
  return rawPdf(objects);
}

/**
 * One page drawing `width` forms, each the head of its own chain `depth` forms long, each with its own resources, the
 * last drawing a picture: `width × depth` tiny streams read over `depth` rounds.
 */
export function formChainsPdf(width: number, depth: number): Uint8Array {
  // 1 catalog, 2 pages, 3 page, 4 contents, 5 picture, then the forms chain by chain.
  const objects: Buffer[] = [];
  const firstForm = 6;
  const formId = (chain: number, step: number) => firstForm + chain * depth + step;
  objects.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'));
  objects.push(Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  const names = Array.from({ length: width }, (_, chain) => `/C${chain} ${formId(chain, 0)} 0 R`).join(' ');
  objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources << /XObject << ${names} >> >> /Contents 4 0 R >>`));
  objects.push(streamObject('', Buffer.from(Array.from({ length: width }, (_, chain) => `/C${chain} Do`).join('\n'), 'latin1')));
  objects.push(streamObject('/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', Buffer.of(0)));
  for (let chain = 0; chain < width; chain++) {
    for (let step = 0; step < depth; step++) {
      const last = step === depth - 1;
      const resources = last ? '<< /XObject << /N 5 0 R >> >>' : `<< /XObject << /N ${formId(chain, step + 1)} 0 R >> >>`;
      objects.push(streamObject(`/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources ${resources}`, Buffer.from('/N Do', 'latin1')));
    }
  }
  return rawPdf(objects);
}
