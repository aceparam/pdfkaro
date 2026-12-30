// Page count and file info on a file made to take long. Timed, so run with no other file beside it (vitest.config.ts).

import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/engines/tools/pdf-info';
import { readReport } from '../../src/widget/report';
import { decode } from './text-helpers';
import { tools } from './thumbnail-helpers';

async function info(bytes: Uint8Array, password?: string) {
  const outputs = await run([bytes], { passwords: [password] }, () => {}, tools);
  expect(outputs).toHaveLength(1);
  const text = decode(outputs[0]!);
  const values: Record<string, string[]> = {};
  for (const row of readReport(outputs[0]!).rows) if (row.kind === 'entry') values[row.label] = row.values;
  return { text, values };
}

describe('Page count and file info', () => {
  it('ends quickly on bookmarks and attachment trees that loop, are shared or are deep', async () => {
    const doc = await PDFDocument.create();
    const { context } = doc;
    const refs = Array.from({ length: 20_000 }, () => context.nextRef());
    refs.forEach((ref, at) => context.assign(ref, context.obj({ Title: PDFString.of('t'), First: refs[(at + 1) % refs.length]!, Next: refs[(at * 7) % refs.length]! })));
    // Every node lists the same large array of kids.
    const kids = context.nextRef();
    const nodes = Array.from({ length: 5_000 }, () => context.register(context.obj({ Kids: kids, Names: [PDFString.of('a'), PDFString.of('b')] })));
    context.assign(kids, context.obj(nodes));
    const shared = context.register(context.obj(Array.from({ length: 5_000 }, () => context.obj({ Subtype: 'Text' }))));
    for (let page = 0; page < 1_000; page++) doc.addPage([10, 10 + page * 5]).node.set(PDFName.of('Annots'), shared);
    doc.catalog.set(PDFName.of('Outlines'), context.obj({ First: refs[0]! }));
    doc.catalog.set(PDFName.of('Names'), context.obj({ EmbeddedFiles: { Kids: kids } }));
    const bytes = await doc.save({ useObjectStreams: false });
    const from = performance.now();
    const { values } = await info(bytes);
    expect(performance.now() - from).toBeLessThan(10_000);
    expect(values.Bookmarks).toEqual(['20,000']);
    expect(values['Attached files']).toEqual(['5,000']);
    expect(values['Page size']).toHaveLength(21);
    expect(values['Page size']!.at(-1)).toMatch(/^980 more sizes: 980 pages$/);
  }, 60_000);
});
