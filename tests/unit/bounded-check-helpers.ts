// Shared by the bounded-check tests (bound-final-check): small crafted files whose pages' drawings are large once
// unpacked and named many times, which made qpdf's `--check` and its page selection (`--remove-unreferenced-resources`
// left at `auto`) read every page's drawing with no bound of their own.

import { deflateSync } from 'node:zlib';
import { writePdf, type Objects } from './page-tree-helpers';

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

/** A Flate stream object holding `text` repeated to `bytes` bytes once unpacked. */
export function flateStream(text: string, bytes: number, dict = ''): string {
  const data = deflateSync(Buffer.from(text.repeat(Math.ceil(bytes / text.length)).slice(0, bytes), 'latin1'), { level: 9 });
  return `<< /Filter /FlateDecode /Length ${data.length}${dict} >>\nstream\n${latin1(data)}\nendstream`;
}

export type RepeatedShape = {
  /** Pages in the file. */
  pages?: number;
  /** References to the one drawing in each page's /Contents. */
  refs?: number;
  /** The drawing's size once unpacked, in MiB. */
  mib?: number;
  /** Where the pages' resources are: one indirect dictionary shared by every page, each page's own, or on the root. */
  resources?: 'shared' | 'own' | 'root';
  /** The drawing is a form named from the root's /Resources, drawn by `/X Do`, with pages holding no resources. */
  rootForm?: true;
  /** Adds one empty text field on page 1, so Fill a form has a field to fill. */
  form?: true;
};

/**
 * A file whose every page names one large drawing `refs` times (object 5), or, with `rootForm`, draws one large form
 * named only from the root /Pages node's resources. Each page also writes one word in Helvetica, so readers find text.
 */
export function repeatedDrawing({ pages = 4, refs = 10, mib = 4, resources = 'shared', rootForm, form }: RepeatedShape = {}): Uint8Array {
  const objects: Objects = new Map();
  const font = '/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>';
  const kids = Array.from({ length: pages }, (_, index) => `${10 + index} 0 R`).join(' ');
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const word = 'BT /F1 24 Tf 72 700 Td (word) Tj ET';
  objects.set(4, `<< /Length ${word.length} >>\nstream\n${word}\nendstream`);
  if (rootForm) {
    objects.set(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages} /Resources << ${font} /XObject << /X 5 0 R >> >> >>`);
    objects.set(5, flateStream('0 0 m ', mib * 1024 * 1024, ' /Type /XObject /Subtype /Form /BBox [0 0 200 200]'));
    const draw = '/X Do';
    objects.set(6, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    for (let index = 0; index < pages; index++) {
      objects.set(10 + index, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents [4 0 R ${Array(refs).fill('6 0 R').join(' ')}] >>`);
    }
    return writePdf(objects);
  }
  if (form) {
    objects.set(1, '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [7 0 R] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 8 0 R >> >> >> >>');
    objects.set(7, '<< /FT /Tx /T (Name) /Type /Annot /Subtype /Widget /Rect [72 600 272 620] /P 10 0 R /F 4 /DA (/Helv 12 Tf 0 g) >>');
    objects.set(8, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  }
  objects.set(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages}${resources === 'root' ? ' /Resources << >>' : ''} >>`);
  objects.set(3, `<< ${font} >>`);
  objects.set(5, flateStream('0 0 m ', mib * 1024 * 1024));
  for (let index = 0; index < pages; index++) {
    const own = resources === 'shared' ? '/Resources 3 0 R' : `/Resources << ${font} >>`;
    const annots = form && index === 0 ? ' /Annots [7 0 R]' : '';
    objects.set(10 + index, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ${own}${annots} /Contents [4 0 R ${Array(refs).fill('5 0 R').join(' ')}] >>`);
  }
  return writePdf(objects);
}

/** Times one call in milliseconds. */
export async function timed<T>(call: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const start = performance.now();
  const value = await call();
  return { value, ms: performance.now() - start };
}
