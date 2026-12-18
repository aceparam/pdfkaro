// Files for the re-pack count's browser tests (bound-stream-unpacking, tasks 5.1 to 5.3), built here with no test
// runner's imports: a one-page file whose drawing is a Flate array over 256 MiB of zeros (about 260 KB, turned away at
// reading as too many parts), and the small file of task 1.7 whose costly predictor stream Compress PDF keeps as it is.

import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { writePdf, type Objects } from '../unit/page-tree-helpers';

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const stream = (dict: string, data: Uint8Array) => `<< ${dict} /Length ${data.length} >>\nstream\n${latin1(data)}\nendstream`;

/** One page whose drawing is `/Filter [/FlateDecode]` over 256 MiB of zeros. */
export function flateArrayFile(): Uint8Array {
  const zeros = deflateSync(Buffer.alloc(256 * 1024 * 1024), { level: 9 });
  return writePdf(
    new Map([
      [1, '<< /Type /Catalog /Pages 2 0 R >>'],
      [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
      [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>'],
      [4, stream('/Filter [/FlateDecode]', zeros)],
    ]),
  );
}

/**
 * One page drawing three forms: a 1-bit, 8-column TIFF predictor stream over 72 MiB of zeros (about 70 KB), 60 KB of
 * random bytes stored as they are, and 64 KB of repeated drawing stored unpacked, which qpdf compresses, so Compress PDF
 * gives a smaller file with the kept note.
 */
export function predictorFile(): Uint8Array {
  const zeros = deflateSync(Buffer.alloc(72 * 1024 * 1024), { level: 9 });
  const objects: Objects = new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /XObject << /A 5 0 R /B 6 0 R /C 7 0 R >> >> >>'],
    [4, stream('', Buffer.from('/A Do /B Do /C Do\n'))],
    [5, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Filter /FlateDecode /DecodeParms << /Predictor 2 /Colors 1 /BitsPerComponent 1 /Columns 8 >>', zeros)],
    [6, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', randomBytes(60 * 1024))],
    [7, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', Buffer.from('0 0 m 1 1 l S\n'.repeat(4681)))],
  ]);
  return writePdf(objects);
}
